import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),success:vi.fn(),error:vi.fn(),invalidate:vi.fn(),token:'TEST-serve-token',actor:'00000000-0000-4000-8000-000000000003',canServe:true}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>({setHeader:(...headers:unknown[])=>{f.header(...headers);return Promise.resolve().then(()=>f.rpc(...args));}})}}));
vi.mock('sonner',()=>({toast:{success:f.success,error:f.error}}));
vi.mock('@tanstack/react-query',()=>({useQueryClient:()=>({invalidateQueries:f.invalidate})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbGuestOrder:true}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.token},loading:false})}));
vi.mock('@/hooks/useOperationalCapabilities',()=>({useOperationalCapabilities:()=>({loading:false,allows:()=>true,hasFacet:()=>f.canServe})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({clubs:[{id:'00000000-0000-4000-8000-000000000002',name:'TEST club'}]})}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:{tables:[{id:'00000000-0000-4000-8000-000000000008',table_name:'TEST table'}]}})}));
vi.mock('@/hooks/useFnbServe',()=>({useFnbServeQueue:()=>({data:[{id:'00000000-0000-4000-8000-000000000001',club_id:'00000000-0000-4000-8000-000000000002',source:'table',payment_method:'cash',status:'pending',table_ref:'00000000-0000-4000-8000-000000000008',guest_seat:1,customer_name:'TEST old list name',subtotal_vnd:50000,items:[]}],isLoading:false})}));
import FnbServe from './FnbServe';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const quote=(amount=70000)=>({order_id:id(1),club_id:id(2),actor_id:f.actor,session_id:id(4),quote_hash:(amount===70000?'a':'b').repeat(32),status:'pending',paid_at:null,source:'table',payment_method:'cash',is_comp:false,table_label:null,customer_name:'TEST current customer',table_ref:id(8),player_ref:null,guest_seat:3,subtotal_vnd:amount,items:[{id:id(5),menu_item_id:id(6),name_snapshot:'TEST current item',qty:1,unit_price_snapshot:amount}]});
const open=async()=>{fireEvent.click(screen.getByRole('button',{name:'Xem báo giá thu tiền'}));return screen.findByRole('dialog');};
describe('Serve explicit cash quote',()=>{
 beforeEach(()=>{vi.clearAllMocks();f.token='TEST-serve-token';f.actor=id(3);f.canServe=true;f.rpc.mockReset().mockImplementation((name:string,args:any)=>({data:name==='fnb_get_payment_quote_v1'?quote():{status:'ok',order_id:id(1),quote_hash:args.p_quote_hash,subtotal_vnd:70000,idempotent:false},error:null}));});
 it('opens a fresh server quote and context without collecting from the cached list',async()=>{
  let finish!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>finish=r));render(<FnbServe/>);const dialog=await open();expect(within(dialog).getByRole('button',{name:'Thu tiền'})).toBeDisabled();
  await act(async()=>finish({data:quote(),error:null}));await screen.findByText('TEST current item');expect(dialog).toHaveTextContent('70.000');expect(dialog).toHaveTextContent('TEST current customer');expect(dialog).toHaveTextContent('Ghế 3');expect(dialog).toHaveTextContent('TEST table');expect(f.rpc).toHaveBeenCalledTimes(1);expect(f.header).toHaveBeenCalledWith('Authorization','Bearer TEST-serve-token');
 });
 it('confirms only the displayed hash once despite double click',async()=>{
  let finish!:(r:unknown)=>void;render(<FnbServe/>);const d=await open();await screen.findByText('TEST current item');f.rpc.mockReturnValueOnce(new Promise(r=>finish=r));const pay=within(d).getByRole('button',{name:'Thu tiền'});fireEvent.click(pay);fireEvent.click(pay);await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));expect(f.rpc.mock.calls[1]).toEqual(['fnb_mark_quote_paid_v1',{p_order_id:id(1),p_quote_hash:'a'.repeat(32)}]);await act(async()=>finish({data:{status:'ok',order_id:id(1),quote_hash:'a'.repeat(32),subtotal_vnd:70000,idempotent:false},error:null}));expect(f.rpc.mock.calls.some(c=>c[0]==='fnb_mark_paid')).toBe(false);
 });
 it('requires a fresh read and another confirmation after a changed price',async()=>{
  render(<FnbServe/>);const d=await open();await screen.findByText('TEST current item');f.rpc.mockResolvedValueOnce({data:null,error:{code:'PT409',message:'FNB_QUOTE_CHANGED'}});fireEvent.click(within(d).getByRole('button',{name:'Thu tiền'}));await screen.findByRole('button',{name:'Tải lại báo giá'});f.rpc.mockResolvedValueOnce({data:quote(80000),error:null});fireEvent.click(screen.getByRole('button',{name:'Tải lại báo giá'}));await waitFor(()=>expect(d).toHaveTextContent('80.000'));expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(1);
 });
 it('reads an already-paid receipt after unknown ACK without collecting again',async()=>{
  render(<FnbServe/>);const d=await open();await screen.findByText('TEST current item');f.rpc.mockRejectedValueOnce(Error('TEST ACK unavailable'));fireEvent.click(within(d).getByRole('button',{name:'Thu tiền'}));await screen.findByRole('button',{name:'Tải lại báo giá'});f.rpc.mockResolvedValueOnce({data:{...quote(),status:'paid',paid_at:'2026-12-09T06:00:00Z'},error:null});fireEvent.click(screen.getByRole('button',{name:'Tải lại báo giá'}));await screen.findByText('Đơn này đã thu tiền trước đó.');expect(within(d).getByRole('button',{name:'Thu tiền'})).toBeDisabled();expect(f.rpc.mock.calls.filter(c=>c[0]==='fnb_mark_quote_paid_v1')).toHaveLength(1);
 });
 it('retires an old read when the captured session changes',async()=>{
  let finish!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>finish=r));const view=render(<FnbServe/>);await open();f.token='TEST-new-session';view.rerender(<FnbServe/>);await act(async()=>finish({data:quote(),error:null}));expect(screen.queryByRole('dialog')).toBeNull();expect(screen.queryByText('TEST current item')).toBeNull();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
 it.each(['actor','role'])('retires an in-flight quote after %s changes',async kind=>{
  let finish!:(r:unknown)=>void;const old=quote();f.rpc.mockReturnValueOnce(new Promise(r=>finish=r));const view=render(<FnbServe/>);await open();if(kind==='actor')f.actor=id(9);else f.canServe=false;view.rerender(<FnbServe/>);await act(async()=>finish({data:old,error:null}));expect(screen.queryByRole('dialog')).toBeNull();expect(screen.queryByText('TEST current item')).toBeNull();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
 it('does not reopen a closed dialog when an old read completes',async()=>{
  let finish!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>finish=r));render(<FnbServe/>);const d=await open();fireEvent.click(within(d).getByRole('button',{name:'Để sau'}));await act(async()=>finish({data:quote(),error:null}));expect(screen.queryByRole('dialog')).toBeNull();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
 it('blocks collection when the server denies current authority',async()=>{
  render(<FnbServe/>);const d=await open();await screen.findByText('TEST current item');f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'FNB_PAYMENT_AUTHORITY_CHANGED'}});fireEvent.click(within(d).getByRole('button',{name:'Thu tiền'}));await screen.findByText('Quyền thu tiền hoặc phiên đăng nhập đã thay đổi. Tải lại để xác minh.');expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('button',{name:'Xem báo giá thu tiền'})).toBeDisabled();
 });
 it.each(['bank','missingSeat'])('refuses a malformed or wrong-mode quote: %s',async kind=>{
  const q:any=quote();if(kind==='bank')q.payment_method='bank_transfer';else delete q.guest_seat;f.rpc.mockResolvedValueOnce({data:q,error:null});render(<FnbServe/>);const d=await open();await screen.findByRole('alert');expect(within(d).getByRole('button',{name:'Thu tiền'})).toBeDisabled();expect(f.rpc).toHaveBeenCalledTimes(1);
 });
});
