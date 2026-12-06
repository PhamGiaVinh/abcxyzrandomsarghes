import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useFnbPrintJobs} from './useFnbPrintJobs';
import {readPrintJournal,readPrintObservation,printJournalKey} from '@/lib/fnbPrintJobIntent';
const h=vi.hoisted(()=>({rpc:vi.fn(),failCreate:false,failGrant:false,failEvent:false,eventCommitted:true,db:null as Record<string,unknown>|null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={actorId:id(1),clubId:id(2),orderId:id(3),point:'counter',backend:'http://127.0.0.1:5620'},draft={configRevision:1,copyNumbers:[1,2],originalJobId:null};
type Args=Record<string,unknown>;
const packet=()=>({ok:true,job:h.db,events:events});let events:Record<string,unknown>[]=[];
function event(args:Args,type:string,number=0){return{id:id(50+events.length),job_id:id(5),club_id:scope.clubId,event_request_id:args.p_event_request_id??id(49),reported_by:scope.actorId,event_type:type,copy_number:number,reason:args.p_reason??null,created_at:'2026-12-06T00:01:00Z'};}
beforeEach(()=>{localStorage.clear();h.rpc.mockReset();h.db=null;events=[];h.failCreate=false;h.failGrant=false;h.failEvent=false;h.eventCommitted=true;
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_key:string,fn:()=>unknown)=>fn())}});
 h.rpc.mockImplementation(async(name:string,args:Args)=>{
  if(name==='fnb_list_print_jobs_for_point_v1')return{data:{ok:true,jobs:h.db?[structuredClone(packet())]:[]},error:null};
  if(name==='fnb_get_print_job_v1')return{data:structuredClone(packet()),error:null};
  if(name==='fnb_create_print_job_v1'){
   expect(readPrintJournal(localStorage,scope)?.stage).toBe('creating');h.db={id:id(5),club_id:scope.clubId,order_id:scope.orderId,point:'counter',request_id:args.p_request_id,created_by:scope.actorId,created_at:'2026-12-06T00:00:00Z',original_job_id:args.p_original_job_id,copy_numbers:args.p_copy_numbers,config_snapshot:{point:'counter',revision:1,copies:[1,2].map(number=>({number,name:'Copy'+number,destination:'Quầy',printer_label:null}))},receipt_snapshot:{order_id:scope.orderId,club_id:scope.clubId,club_name:'CLB TEST',reference:null,paid_at:'2026-12-06T00:00:00Z',table_label:null,customer_name:null,payment_method:'cash',complimentary:false,total:100000,items:[{id:id(6),name:'Món',quantity:1,unit_price:100000}]}};
   if(h.failCreate){h.failCreate=false;throw Error('lost create ACK');}return{data:{...structuredClone(packet()),replayed:false},error:null};
  }
  if(name==='fnb_claim_print_dispatch_v1'){expect(readPrintJournal(localStorage,scope)?.stage).toBe('claiming');const granted=!events.some(e=>e.event_type==='dispatch_authorized');if(granted)events.push(event({},'dispatch_authorized'));if(h.failGrant){h.failGrant=false;throw Error('lost grant ACK');}return{data:{...structuredClone(packet()),dispatch_granted:granted},error:null};}
  if(name==='fnb_record_print_observation_v1'){expect(readPrintObservation(localStorage,scope)?.state).toBe('pending');const e=event(args,String(args.p_event),Number(args.p_copy_number??0));if(!h.failEvent||h.eventCommitted)events.push(e);if(h.failEvent){h.failEvent=false;throw Error('lost event ACK');}return{data:{ok:true,event:e,replayed:false},error:null};}
  throw Error('Unexpected RPC '+name);
 });
});afterEach(()=>{cleanup();vi.restoreAllMocks()});
const mount=()=>renderHook(()=>useFnbPrintJobs(scope));
it('reads history for the exact point and retains its original when adopting a 51st receipt',async()=>{
 const first=mount();await waitFor(()=>expect(first.result.current.loading).toBe(false));await act(async()=>first.result.current.start(draft,vi.fn(async()=>{})));first.unmount();
 const root=structuredClone(packet()),recent=Array.from({length:49},(_,n)=>({ok:true,job:{...root.job,id:id(200+n),request_id:id(300+n),original_job_id:id(5)},events:[]}));
 const actual=h.rpc.getMockImplementation()!;h.rpc.mockImplementation((name:string,args:Args)=>name==='fnb_list_print_jobs_for_point_v1'?Promise.resolve({data:{ok:true,jobs:[...recent,root]},error:null}):actual(name,args));
 const next=mount();await waitFor(()=>expect(next.result.current.loading).toBe(false));expect(h.rpc).toHaveBeenCalledWith('fnb_list_print_jobs_for_point_v1',{p_club_id:scope.clubId,p_expected_actor:scope.actorId,p_order_id:scope.orderId,p_point:scope.point});
 const newer={...next.result.current.history[0],job:{...next.result.current.history[0].job!,id:id(999),requestId:id(998)}};act(()=>next.result.current.select(newer));
 expect(next.result.current.history).toHaveLength(50);expect(next.result.current.history.some(r=>r.job?.originalJobId===null)).toBe(true);expect(next.result.current.current?.job?.id).toBe(id(999));
});
it('persists each phase before create/grant/native print and records the browser event once',async()=>{
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{expect(readPrintJournal(localStorage,scope)?.stage).toBe('may_have_printed')});
 await act(async()=>result.current.start(draft,native));expect(native).toHaveBeenCalledOnce();expect(readPrintJournal(localStorage,scope)?.stage).toBe('settled');expect(events.map(e=>e.event_type)).toEqual(['dispatch_authorized','browser_dialog_opened']);
});
it('recovers a committed create ACK loss but waits for an explicit continuation before dispatch',async()=>{
 h.failCreate=true;const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});
 await act(async()=>result.current.start(draft,native));expect(native).not.toHaveBeenCalled();expect(result.current.pending?.stage).toBe('created');
 await act(async()=>result.current.continuePrint(native));expect(native).toHaveBeenCalledOnce();expect(h.rpc.mock.calls.filter(c=>c[0]==='fnb_create_print_job_v1')).toHaveLength(1);
});
it('never prints after a lost dispatch grant ACK and requires explicit review before a new intent',async()=>{
 h.failGrant=true;const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));
 await act(async()=>result.current.recover());await act(async()=>result.current.continuePrint(native));expect(native).not.toHaveBeenCalled();expect(events).toHaveLength(1);expect(result.current.pending?.stage).toBe('claiming');
 await act(async()=>result.current.reviewed());expect(readPrintJournal(localStorage,scope)?.stage).toBe('settled');
});
it.each(['create','claim'])('shows a definite %s rejection separately from an unknown transport result and never prints',async phase=>{
 const actual=h.rpc.getMockImplementation()!;h.rpc.mockImplementation((name:string,args:Args)=>name===(phase==='create'?'fnb_create_print_job_v1':'fnb_claim_print_dispatch_v1')?Promise.resolve({data:null,error:{code:'22023',message:'fnb_print_order_unavailable'},status:400}):actual(name,args));
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));expect(native).not.toHaveBeenCalled();expect(result.current.error).toBe('fnbPrintJob.rejected');expect(events).toHaveLength(0);expect(result.current.pending?.stage).toBe(phase==='create'?'creating':'claiming');
 await act(async()=>result.current.recover());if(phase==='create')expect(result.current.error).toBe('fnbPrintJob.rejected');expect(native).not.toHaveBeenCalled();expect(result.current.pending?.stage).toBe(phase==='create'?'creating':'claiming');
});
it('does not treat an uncertain server failure as proof that dispatch was rejected',async()=>{
 const actual=h.rpc.getMockImplementation()!;h.rpc.mockImplementation((name:string,args:Args)=>name==='fnb_claim_print_dispatch_v1'?Promise.resolve({data:null,error:{code:'22023',message:'fnb_print_order_unavailable'},status:500}):actual(name,args));
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));expect(result.current.error).toBe('fnbPrintJob.grantUnknown');expect(native).not.toHaveBeenCalled();expect(result.current.pending?.stage).toBe('claiming');
});
it('an observation ACK loss recovers the exact event without calling native print again',async()=>{
 h.failEvent=true;const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));
 expect(native).toHaveBeenCalledOnce();expect(readPrintJournal(localStorage,scope)?.stage).toBe('settled');expect(h.rpc.mock.calls.filter(c=>c[0]==='fnb_record_print_observation_v1')).toHaveLength(1);
});
it('retries only the same missing observation and never reprints to repair its audit',async()=>{
 h.failEvent=true;h.eventCommitted=false;const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));
 const nonce=readPrintObservation(localStorage,scope)?.intent.requestId;expect(result.current.observation?.state).toBe('pending');await act(async()=>result.current.recover());expect(native).toHaveBeenCalledOnce();const writes=h.rpc.mock.calls.filter(c=>c[0]==='fnb_record_print_observation_v1');expect(writes).toHaveLength(2);expect(writes[1][1].p_event_request_id).toBe(nonce);
});
it('fails closed without a Web Lock or with a corrupt slot',async()=>{
 Object.defineProperty(navigator,'locks',{configurable:true,value:undefined});const {result}=mount();await waitFor(()=>expect(result.current.blocked).toBe(true));await act(async()=>result.current.start(draft,vi.fn()));expect(h.rpc.mock.calls.some(c=>c[0]==='fnb_create_print_job_v1')).toBe(false);
});
it('a sibling pending intent prevents a new nonce and a second create',async()=>{
 h.failCreate=true;const first=mount();await waitFor(()=>expect(first.result.current.loading).toBe(false));await act(async()=>first.result.current.start(draft,vi.fn()));
 const second=mount();await waitFor(()=>expect(second.result.current.loading).toBe(false));await act(async()=>second.result.current.start(draft,vi.fn()));expect(h.rpc.mock.calls.filter(c=>c[0]==='fnb_create_print_job_v1')).toHaveLength(1);expect(localStorage.getItem(printJournalKey(scope))).toContain('created');
});
it('a later verified history cannot be rolled back by a held initial read',async()=>{
 const first=mount();await waitFor(()=>expect(first.result.current.loading).toBe(false));await act(async()=>first.result.current.start(draft,vi.fn(async()=>{})));first.unmount();
 const old=structuredClone({data:{ok:true,jobs:[packet()]},error:null});let release!:(v:typeof old)=>void;h.rpc.mockReturnValueOnce(new Promise(r=>{release=r}));
 const next=mount();events.push(event({p_event_request_id:id(90)},'paper_confirmed',1));await act(async()=>next.result.current.recover());expect(next.result.current.current?.events).toHaveLength(3);
 await act(async()=>release(old));expect(next.result.current.current?.events).toHaveLength(3);
});
it('paper observation loss is recovered without reprinting and retains the reporting actor',async()=>{
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));h.failEvent=true;
 await act(async()=>result.current.observe(result.current.current!,'paper_confirmed',1,null));expect(native).toHaveBeenCalledOnce();expect(result.current.current?.events.at(-1)?.reportedBy).toBe(scope.actorId);expect(readPrintObservation(localStorage,scope)?.state).toBe('settled');
});
it.each([false,true])('grant=%s without a valid fresh authorization never invokes native print',async granted=>{
 const actual=h.rpc.getMockImplementation()!;h.rpc.mockImplementation(async(name:string,args:Args)=>{const r=await actual(name,args);if(name==='fnb_claim_print_dispatch_v1')return{data:{...packet(),events:[],dispatch_granted:granted},error:null};return r});
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));expect(native).not.toHaveBeenCalled();expect(result.current.error).toBe(granted?'fnbPrintJob.invalid':'fnbPrintJob.grantUnknown');
});
it('storage failure after the server grant prevents native print',async()=>{
 const set=Storage.prototype.setItem;vi.spyOn(Storage.prototype,'setItem').mockImplementation(function(this:Storage,key:string,value:string){if(value.includes('may_have_printed'))throw Error('quota');set.call(this,key,value)});
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));expect(native).not.toHaveBeenCalled();expect(events.map(e=>e.event_type)).toEqual(['dispatch_authorized']);expect(readPrintJournal(localStorage,scope)?.stage).toBe('claiming');
});
it('a corrupt slot and paper observation without a browser event cannot start a write',async()=>{
 localStorage.setItem(printJournalKey(scope),'{}');const corrupted=mount();await waitFor(()=>expect(corrupted.result.current.loading).toBe(false));expect(corrupted.result.current.blocked).toBe(true);corrupted.unmount();localStorage.clear();h.failGrant=true;
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));await act(async()=>result.current.start(draft,vi.fn()));await act(async()=>result.current.recover());await act(async()=>result.current.observe(result.current.current!,'paper_confirmed',1,null));expect(readPrintObservation(localStorage,scope)).toBeNull();expect(h.rpc.mock.calls.some(c=>c[0]==='fnb_record_print_observation_v1')).toBe(false);
});
it('a forbidden observation clears scoped receipt data without another native print',async()=>{
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));const actual=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation((name:string,args:Args)=>name==='fnb_record_print_observation_v1'?Promise.resolve({data:null,error:{code:'42501'},status:403}):actual(name,args));await act(async()=>result.current.observe(result.current.current!,'paper_confirmed',1,null));
 expect(result.current.accessDenied).toBe(true);expect(result.current.current).toBeNull();expect(result.current.history).toEqual([]);expect(native).toHaveBeenCalledOnce();
});
it('an existing other-operator report settles the local conflict without impersonating its reporter',async()=>{
 const {result}=mount();await waitFor(()=>expect(result.current.loading).toBe(false));const native=vi.fn(async()=>{});await act(async()=>result.current.start(draft,native));const other={...event({p_event_request_id:id(97)},'paper_confirmed',1),reported_by:id(98)};events.push(other);
 const before=h.rpc.mock.calls.filter(c=>c[0]==='fnb_record_print_observation_v1').length;await act(async()=>result.current.observe(result.current.current!,'paper_confirmed',1,null));expect(result.current.error).toBe('fnbPrintJob.observationExists');expect(readPrintObservation(localStorage,scope)?.state).toBe('settled');expect(result.current.current?.events.at(-1)?.reportedBy).toBe(id(98));expect(native).toHaveBeenCalledOnce();expect(h.rpc.mock.calls.filter(c=>c[0]==='fnb_record_print_observation_v1')).toHaveLength(before);
});
