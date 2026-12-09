import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),success:vi.fn(),error:vi.fn(),invalidate:vi.fn(),submit:vi.fn(),token:'TEST-token-A',canPay:true}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{
 const promise=Promise.resolve().then(()=>f.rpc(...args));return Object.assign(promise,{setHeader:(...headers:unknown[])=>{f.header(...headers);return promise;}});
}}}));
vi.mock('sonner',()=>({toast:{success:f.success,error:f.error}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@tanstack/react-query',()=>({useQueryClient:()=>({invalidateQueries:f.invalidate})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbCounter:true}}));
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'00000000-0000-4000-8000-000000000003'},session:{access_token:f.token},loading:false})}));
vi.mock('@/hooks/useOperationalCapabilities',()=>({useOperationalCapabilities:()=>({allows:()=>true,hasFacet:()=>f.canPay,loading:false})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({clubs:[{id:'00000000-0000-4000-8000-000000000002',name:'TEST CLB'}]})}));
vi.mock('@/hooks/useFnbCreateIntent',()=>({useFnbCreateIntent:()=>({busy:false,pending:null,blocked:false,submit:f.submit})}));
vi.mock('@/hooks/useFnbOrders',()=>({useFnbOrders:(_club:string,status:string[])=>({data:status[0]==='pending'?[{
 id:'00000000-0000-4000-8000-000000000001',table_label:null,customer_name:'TEST khách',subtotal_vnd:100000,items:[],
}]:[],isLoading:false})}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:undefined})}));
vi.mock('@/components/fnb/OrderEntryPanel',()=>({OrderEntryPanel:({onSubmit}:any)=><button onClick={()=>onSubmit({
 client_request_id:'TEST-create-original',table_label:null,customer_name:'TEST khách',note:null,subtotal_vnd:100000,
 items:[{menu_item_id:'00000000-0000-4000-8000-000000000006',name_snapshot:'Giỏ cũ',qty:2,unit_price_snapshot:50000}],
})}>TEST tạo đơn</button>}));
vi.mock('@/components/fnb/FnbReceiptDialog',()=>({FnbReceiptDialog:()=>null}));
vi.mock('@/components/fnb/ShiftReconciliationPanel',()=>({ShiftReconciliationPanel:()=>null}));
vi.mock('@/components/ui/tabs',()=>({Tabs:({children}:any)=><div>{children}</div>,TabsList:({children}:any)=><div>{children}</div>,
 TabsTrigger:({children}:any)=><span>{children}</span>,TabsContent:({children}:any)=><div>{children}</div>}));
import FnbCounter from './FnbCounter';
const quote=(price=50000)=>({order_id:id(1),club_id:id(2),actor_id:id(3),session_id:id(4),quote_hash:(price===50000?'a':'b').repeat(32),
 status:'pending',paid_at:null,source:'counter',payment_method:'cash',is_comp:false,table_label:null,customer_name:'TEST khách',
 table_ref:null,player_ref:null,subtotal_vnd:price*2,items:[{id:id(5),menu_item_id:id(6),name_snapshot:'TEST món',qty:2,unit_price_snapshot:price}]});
const dialog=()=>screen.getByRole('dialog');
async function open(){render(<FnbCounter/>);fireEvent.click(screen.getByRole('button',{name:'Thu tiền'}));await screen.findByRole('dialog');}
describe('counter collection uses the displayed server quote',()=>{
 beforeEach(()=>{vi.clearAllMocks();f.rpc.mockReset();f.submit.mockReset();f.token='TEST-token-A';f.canPay=true;
  f.rpc.mockImplementation((name:string,args:any)=>name==='fnb_get_payment_quote_v1'?{data:quote(),error:null}:
   {data:{status:'ok',order_id:id(1),quote_hash:args.p_quote_hash,subtotal_vnd:100000,idempotent:false},error:null});});
 it('disables collection until a fresh server quote arrives; ignores the list price',async()=>{
  let resolve!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));await open();
  expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeDisabled();
  await act(async()=>resolve({data:quote(60000),error:null}));
  await waitFor(()=>expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeEnabled());
  expect(dialog().textContent).toContain('120.000');
  expect(f.header).toHaveBeenCalledWith('Authorization','Bearer TEST-token-A');
 });
 it('requires reload and a second explicit confirmation after a stale quote rejection',async()=>{
  await open();await screen.findByText('TEST món');
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'PT409',message:'FNB_QUOTE_CHANGED'}});
  fireEvent.click(within(dialog()).getByRole('button',{name:'Thu tiền'}));
  await waitFor(()=>expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeDisabled());
  expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(1);
  f.rpc.mockResolvedValueOnce({data:quote(60000),error:null});
  fireEvent.click(within(dialog()).getByRole('button',{name:'Tải lại báo giá'}));
  await waitFor(()=>expect(dialog().textContent).toContain('120.000'));
  expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(1);
  f.rpc.mockResolvedValueOnce({data:{status:'ok',order_id:id(1),quote_hash:'b'.repeat(32),subtotal_vnd:120000,idempotent:false},error:null});
  fireEvent.click(within(dialog()).getByRole('button',{name:'Thu tiền'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  expect(f.rpc).toHaveBeenLastCalledWith('fnb_mark_quote_paid_v1',{p_order_id:id(1),p_quote_hash:'b'.repeat(32)});
  expect(f.rpc.mock.calls.some(c=>c[0]==='fnb_mark_paid')).toBe(false);
 });
 it.each(['paid','shipped'])('does not trust an ambiguous ACK or allow another write before GET recovery (%s)',async(status)=>{
  await open();await screen.findByText('TEST món');f.rpc.mockResolvedValueOnce({data:{status:'ok',order_id:id(1)},error:null});
  fireEvent.click(within(dialog()).getByRole('button',{name:'Thu tiền'}));
  await waitFor(()=>expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeDisabled());
  expect(f.success).not.toHaveBeenCalled();
  f.rpc.mockResolvedValueOnce({data:{...quote(),status,paid_at:'2026-12-09T02:00:00Z'},error:null});
  fireEvent.click(within(dialog()).getByRole('button',{name:'Tải lại báo giá'}));await screen.findByText('Đơn này đã thu tiền trước đó.');
  expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeDisabled();
  expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(1);
 });
 it('serializes double clicks and requires a matching server receipt',async()=>{
  await open();await screen.findByText('TEST món');let resolve!:(r:unknown)=>void;
  f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));const pay=within(dialog()).getByRole('button',{name:'Thu tiền'});
  act(()=>{fireEvent.click(pay);fireEvent.click(pay);});await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));
  await act(async()=>resolve({data:{status:'ok',order_id:id(1),quote_hash:'a'.repeat(32),subtotal_vnd:100000,idempotent:false},error:null}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(f.success).toHaveBeenCalledTimes(1);
 });
 it('clears quote and rejects late reads when credentials change',async()=>{
  let resolve!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));
  const view=render(<FnbCounter/>);fireEvent.click(screen.getByRole('button',{name:'Thu tiền'}));
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));f.token='TEST-token-B';view.rerender(<FnbCounter/>);
  await act(async()=>resolve({data:quote(),error:null}));expect(screen.queryByRole('dialog')).toBeNull();expect(f.success).not.toHaveBeenCalled();
 });
 it('discards a read that arrives after the operator closes the dialog',async()=>{
  let resolve!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));await open();
  fireEvent.click(within(dialog()).getByRole('button',{name:'Để sau'}));
  await act(async()=>resolve({data:quote(),error:null}));expect(screen.queryByRole('dialog')).toBeNull();
  expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(0);
 });
 it('evicts displayed quote immediately when cashier capability is lost',async()=>{
  const view=render(<FnbCounter/>);fireEvent.click(screen.getByRole('button',{name:'Thu tiền'}));await screen.findByText('TEST món');
  f.canPay=false;view.rerender(<FnbCounter/>);expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button',{name:'Thu tiền'})).toBeDisabled();
 });
 it.each([false,true])('fresh creation loads a quote; recovered creation never auto-pays (resumed=%s)',async(resumed)=>{
  f.submit.mockResolvedValueOnce({resumed,order:{id:id(1),status:'pending',subtotal_vnd:100000}});
  f.rpc.mockResolvedValueOnce({data:quote(60000),error:null});render(<FnbCounter/>);
  fireEvent.click(screen.getByRole('button',{name:'TEST tạo đơn'}));await waitFor(()=>expect(f.submit).toHaveBeenCalledTimes(1));
  if(resumed){await act(async()=>{});expect(screen.queryByRole('dialog')).toBeNull();expect(f.rpc).not.toHaveBeenCalled();}
  else{await screen.findByText('TEST món');expect(dialog().textContent).toContain('120.000');expect(dialog().textContent).not.toContain('Giỏ cũ');}
  expect(f.rpc.mock.calls.some(c=>c[0]==='fnb_mark_paid'||c[0]==='fnb_mark_quote_paid_v1')).toBe(false);
 });
 it('fails closed on a denied quote rather than rendering a collectible snapshot',async()=>{
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'FNB_PAYMENT_FORBIDDEN'}});await open();
  await screen.findByRole('alert');expect(screen.queryByText('TEST món')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();expect(screen.queryByText('TEST khách')).toBeNull();
 });
 it('keeps a failed read unavailable and offers manual reload without exposing transport details',async()=>{
  f.rpc.mockRejectedValueOnce(new Error('MANUAL_PLAYER_OUTCOME_UNKNOWN'));await open();
  expect(await screen.findByRole('alert')).toHaveTextContent('Chưa tải được báo giá hiện tại');
  expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeDisabled();
  fireEvent.click(within(dialog()).getByRole('button',{name:'Tải lại báo giá'}));await screen.findByText('TEST món');
  expect(within(dialog()).getByRole('button',{name:'Thu tiền'})).toBeEnabled();
  expect(f.rpc.mock.calls.some(c=>c[0]==='fnb_mark_paid'||c[0]==='fnb_mark_quote_paid_v1')).toBe(false);
 });
});
