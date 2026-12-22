import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useFnbPrintConfiguration} from './useFnbPrintConfiguration';
const h=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
const defaults=[{number:1,name:'Khách',destination:'Khách',printer_label:null}];
const response=(actor='owner',club='club',revision=1,canConfigure=true)=>({data:{actor_id:actor,club_id:club,point:'counter',revision,can_configure:canConfigure,copies:revision?defaults:[]},error:null});
beforeEach(()=>h.rpc.mockReset());afterEach(cleanup);
it('uses shared copies and CAS revision; stops printing unsaved edits',async()=>{
 h.rpc.mockResolvedValueOnce(response());
 const {result}=renderHook(()=>useFnbPrintConfiguration('owner','club',defaults));
 await waitFor(()=>expect(result.current.ready).toBe(true));
 act(()=>result.current.edit([{...defaults[0],name:'Khách mới'}]));expect(result.current.ready).toBe(false);
 h.rpc.mockResolvedValueOnce({data:{ok:true},error:null}).mockResolvedValueOnce({...response('owner','club',2),data:{...response('owner','club',2).data,copies:[{...defaults[0],name:'Khách mới'}]}});
 await act(async()=>result.current.save());
 expect(h.rpc.mock.calls[1][1]).toMatchObject({p_expected_actor:'owner',p_expected_revision:1,p_copies:[{...defaults[0],name:'Khách mới'}]});
 expect(result.current.ready).toBe(true);expect(result.current.revision).toBe(2);
});
it('shows missing configuration separately and a cashier cannot mutate it',async()=>{
 h.rpc.mockResolvedValueOnce(response('cashier','club',0,false));const {result}=renderHook(()=>useFnbPrintConfiguration('cashier','club',defaults));
 await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.missing).toBe(true);expect(result.current.ready).toBe(false);
 act(()=>result.current.edit([{...defaults[0],name:'forged'}]));await act(async()=>result.current.save());expect(h.rpc).toHaveBeenCalledTimes(1);
});
it('conflict holds the draft and blocks resave until authoritative reload',async()=>{
 h.rpc.mockResolvedValueOnce(response());const {result}=renderHook(()=>useFnbPrintConfiguration('owner','club',defaults));await waitFor(()=>expect(result.current.ready).toBe(true));
 act(()=>result.current.edit([{...defaults[0],name:'draft'}]));h.rpc.mockResolvedValueOnce({data:{error:'FNB_PRINT_CONFIG_REVISION_CONFLICT'},error:null});
 await act(async()=>result.current.save());expect(result.current.error).toBe('fnbPrintConfig.conflict');expect(result.current.ready).toBe(false);await act(async()=>result.current.save());expect(h.rpc).toHaveBeenCalledTimes(2);
 h.rpc.mockResolvedValueOnce(response('owner','club',2));await act(async()=>result.current.reload());expect(result.current.ready).toBe(true);expect(result.current.copies).toEqual(defaults);
});
it('rejects mismatched scope and never rehydrates a retired actor from a late read',async()=>{
 let resolveOld!:(value:ReturnType<typeof response>)=>void;
 h.rpc.mockReturnValueOnce(new Promise(r=>{resolveOld=r})).mockResolvedValueOnce(response('cashier','other',1,false));
 const {result,rerender}=renderHook(({actor,club})=>useFnbPrintConfiguration(actor,club,defaults),{initialProps:{actor:'owner',club:'club'}});
 rerender({actor:'cashier',club:'other'});await waitFor(()=>expect(result.current.ready).toBe(true));
 await act(async()=>resolveOld(response()));expect(result.current.canConfigure).toBe(false);
 h.rpc.mockResolvedValueOnce(response('owner','club'));await act(async()=>result.current.reload());expect(result.current.error).toBe('fnbPrintConfig.loadError');expect(result.current.ready).toBe(false);
});
it('lost save ACK prevents another write and duplicate clicks share one save',async()=>{
 h.rpc.mockResolvedValueOnce(response());const {result}=renderHook(()=>useFnbPrintConfiguration('owner','club',defaults));await waitFor(()=>expect(result.current.ready).toBe(true));
 act(()=>result.current.edit([{...defaults[0],name:'draft'}]));let reject!:(reason:Error)=>void;h.rpc.mockReturnValueOnce(new Promise((_r,j)=>{reject=j}));
 let first!:Promise<void>;act(()=>{first=result.current.save();void result.current.save()});expect(h.rpc).toHaveBeenCalledTimes(2);
 await act(async()=>{reject(new Error('lost ACK'));await first});expect(result.current.error).toBe('fnbPrintConfig.saveUnknown');expect(result.current.ready).toBe(false);
 await act(async()=>result.current.save());expect(h.rpc).toHaveBeenCalledTimes(2);
});
it('a forbidden verification blocks printing and a late verification cannot retire a new actor',async()=>{
 h.rpc.mockResolvedValueOnce(response());const {result,rerender}=renderHook(({actor,club})=>useFnbPrintConfiguration(actor,club,defaults),{initialProps:{actor:'owner',club:'club'}});await waitFor(()=>expect(result.current.ready).toBe(true));
 let finish!:(v:{data:null;error:Error})=>void;h.rpc.mockReturnValueOnce(new Promise(r=>{finish=r}));let verifying!:Promise<boolean>;act(()=>{verifying=result.current.verify()});
 h.rpc.mockResolvedValueOnce(response('cashier','other',1,false));rerender({actor:'cashier',club:'other'});await waitFor(()=>expect(result.current.ready).toBe(true));
 await act(async()=>{finish({data:null,error:new Error('forbidden')});expect(await verifying).toBe(false)});expect(result.current.ready).toBe(true);
 h.rpc.mockResolvedValueOnce({data:null,error:new Error('forbidden')});await act(async()=>expect(await result.current.verify()).toBe(false));expect(result.current.ready).toBe(false);expect(result.current.canConfigure).toBe(false);
});
it('a later reload wins over an older response within the same actor and point',async()=>{
 h.rpc.mockResolvedValueOnce(response());const {result}=renderHook(()=>useFnbPrintConfiguration('owner','club',defaults));await waitFor(()=>expect(result.current.ready).toBe(true));
 let finish!:(v:ReturnType<typeof response>)=>void;h.rpc.mockReturnValueOnce(new Promise(r=>{finish=r}));let old!:Promise<void>;act(()=>{old=result.current.reload()});
 h.rpc.mockResolvedValueOnce(response('owner','club',3));await act(async()=>result.current.reload());expect(result.current.revision).toBe(3);
 await act(async()=>{finish(response('owner','club',2));await old});expect(result.current.revision).toBe(3);
});
