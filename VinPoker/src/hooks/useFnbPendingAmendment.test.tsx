import {act,renderHook,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),settled:vi.fn(),denied:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{
 const p=Promise.resolve().then(()=>f.rpc(...args));return{setHeader:(...h:unknown[])=>{f.header(...h);return p;}};
}}}));
import {useFnbPendingAmendment} from './useFnbPendingAmendment';
import {readFnbPendingAmendmentJournal,persistFnbPendingAmendmentIntent} from '@/lib/fnbPendingAmendmentIntent';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),backend='http://127.0.0.1:5620';
const draft={orderId:id(3),quoteHash:'a'.repeat(32),expectedRevision:0,lines:[{menu_item_id:id(5),qty:1}]};
const original={...draft,actorId:actor,clubId:club,backend,requestId:id(4)};
function receipt(args:Record<string,unknown>,status='applied'){
 const applied=status==='applied';return{status,actor_id:actor,club_id:club,order_id:args.p_order_id,request_id:args.p_request_id,
  intent:{order_id:args.p_order_id,quote_hash:args.p_quote_hash,expected_revision:args.p_expected_revision,lines:args.p_lines},
  amendment_revision:applied?1:0,event_id:applied?id(9):null,code:null,before_subtotal_vnd:applied?100000:null,after_subtotal_vnd:applied?50000:null,
  before_lines:applied?[{id:id(7),menu_item_id:id(5),name_snapshot:'TEST',qty:2,unit_price_snapshot:50000}]:null,
  after_lines:applied?[{id:id(7),menu_item_id:id(5),name_snapshot:'TEST',qty:1,unit_price_snapshot:50000}]:null};
}
const args=()=>({p_order_id:original.orderId,p_request_id:original.requestId,p_quote_hash:original.quoteHash,p_expected_revision:0,p_lines:original.lines});
const mount=()=>renderHook(({token})=>useFnbPendingAmendment(actor,club,token,f.settled,f.denied),{initialProps:{token:'TEST_A'}});
describe('durable pending amendment lifecycle',()=>{
 beforeEach(()=>{localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL',backend);vi.clearAllMocks();f.rpc.mockReset().mockResolvedValue({data:null,error:{message:'unavailable'}});f.settled.mockResolvedValue(undefined);
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_key:string,work:()=>unknown)=>work())}});});
 it('persists before writing, remounts without automatic retry and recovers by GET only',async()=>{
  const page=mount();await waitFor(()=>expect(page.result.current.blocked).toBe(false));await act(async()=>{await page.result.current.submit(draft);});
  const saved=readFnbPendingAmendmentJournal(localStorage,actor,club,backend)!;expect(saved.state).toBe('pending');expect(saved.intent.orderId).toBe(draft.orderId);page.unmount();f.rpc.mockClear();
  const next=mount();await waitFor(()=>expect(next.result.current.pending?.requestId).toBe(saved.intent.requestId));expect(f.rpc).not.toHaveBeenCalled();
  f.rpc.mockResolvedValue({data:receipt({p_order_id:saved.intent.orderId,p_request_id:saved.intent.requestId,p_quote_hash:saved.intent.quoteHash,p_expected_revision:0,p_lines:saved.intent.lines}),error:null});
  await act(async()=>{await next.result.current.recover();});expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['fnb_get_pending_amendment_receipt_v1']);expect(next.result.current.pending).toBeNull();expect(f.settled).toHaveBeenCalledTimes(1);
  expect(Object.values(localStorage).join('')).not.toContain('TEST_A');expect(f.header).toHaveBeenCalledWith('Authorization','Bearer TEST_A');
 });
 it('requires read-first retry and writes the exact original request after confirmed not-found',async()=>{
  persistFnbPendingAmendmentIntent(localStorage,original);const page=mount();await waitFor(()=>expect(page.result.current.pending).not.toBeNull());let reads=0;
  f.rpc.mockImplementation((name:string,a:Record<string,unknown>)=>name==='fnb_get_pending_amendment_receipt_v1'
   ?Promise.resolve({data:++reads===1?null:receipt(args()),error:null}):Promise.resolve({data:receipt(a),error:null}));
  await act(async()=>{await page.result.current.retry();});expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['fnb_get_pending_amendment_receipt_v1','fnb_amend_pending_order_v1','fnb_get_pending_amendment_receipt_v1']);
  expect(f.rpc.mock.calls[1][1]).toEqual(args());expect(page.result.current.pending).toBeNull();
 });
 it('cancels the same original command fence and never invokes order cancellation',async()=>{
  persistFnbPendingAmendmentIntent(localStorage,original);const page=mount();await waitFor(()=>expect(page.result.current.pending).not.toBeNull());
  f.rpc.mockResolvedValue({data:receipt(args(),'cancelled'),error:null});await act(async()=>{await page.result.current.cancel();});
  expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['fnb_cancel_pending_amendment_v1','fnb_get_pending_amendment_receipt_v1']);expect(f.rpc.mock.calls[0][1]).toEqual(args());expect(f.settled.mock.calls[0][1].status).toBe('cancelled');
 });
 it('serializes same-render double clicks and blocks another order while outcome is unresolved',async()=>{
  const page=mount();await waitFor(()=>expect(page.result.current.blocked).toBe(false));let resolve!:(v:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));
  let first!:Promise<unknown>;act(()=>{first=page.result.current.submit(draft);void page.result.current.submit({...draft,orderId:id(99)});});await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));
  await act(async()=>{resolve({data:null,error:{message:'unavailable'}});await first;});expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_amend_pending_order_v1')).toHaveLength(1);
  f.rpc.mockClear();await act(async()=>{await page.result.current.submit({...draft,orderId:id(99)});});expect(f.rpc).not.toHaveBeenCalled();
 });
 it('retains the journal and signals current authority denial instead of clearing it as empty',async()=>{
  persistFnbPendingAmendmentIntent(localStorage,original);const page=mount();await waitFor(()=>expect(page.result.current.pending).not.toBeNull());f.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'FNB_AMEND_FORBIDDEN'}});
  await act(async()=>{await page.result.current.recover();});expect(f.denied).toHaveBeenCalledTimes(1);expect(page.result.current.pending?.requestId).toBe(original.requestId);expect(f.settled).not.toHaveBeenCalled();
 });
 it('discards late callbacks when same-actor credentials change, then permits GET recovery with captured new bearer',async()=>{
  persistFnbPendingAmendmentIntent(localStorage,original);const page=mount();await waitFor(()=>expect(page.result.current.pending).not.toBeNull());let resolve!:(v:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));let old!:Promise<unknown>;
  act(()=>{old=page.result.current.recover();});await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));page.rerender({token:'TEST_B'});await act(async()=>{resolve({data:receipt(args()),error:null});await old;});expect(f.settled).not.toHaveBeenCalled();
  f.rpc.mockResolvedValue({data:receipt(args()),error:null});await act(async()=>{await page.result.current.recover();});expect(f.settled).toHaveBeenCalledTimes(1);expect(f.header).toHaveBeenLastCalledWith('Authorization','Bearer TEST_B');
 });
 it('does not send a write if the original command cannot be durably retained',async()=>{
  const page=mount();await waitFor(()=>expect(page.result.current.blocked).toBe(false));const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});
  await act(async()=>{await page.result.current.submit(draft);});expect(f.rpc).not.toHaveBeenCalled();expect(f.settled).not.toHaveBeenCalled();spy.mockRestore();
 });
});
