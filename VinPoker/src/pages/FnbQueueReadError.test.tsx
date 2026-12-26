vi.mock("@/hooks/useOperationalCapabilities", () => ({ useOperationalCapabilities: () => ({ loading: false, error: false, allows: () => true, hasFacet: () => true }) }));
import {fireEvent,render,screen} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({session:{access_token:'TEST_CASHIER'},error:true,loading:false,data:undefined as unknown[]|undefined,refetch:vi.fn(),orders:vi.fn(),rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'10000000-0000-4000-8000-000000000001'},session:h.session,loading:false,isClubOwner:true,isAdmin:false,isFnb:true,isFnbCashier:true,isFnbServer:true})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({loading:false,clubs:[{id:'20000000-0000-4000-8000-000000000001',name:'TEST A'}],error:null,reload:vi.fn()})}));
vi.mock('@/hooks/useFnbKitchen',()=>({useFnbKitchen:()=>({data:h.data,isLoading:h.loading,isError:h.error,refetch:h.refetch})}));
vi.mock('@/hooks/useFnbServe',()=>({useFnbServeQueue:()=>({data:h.data,isLoading:false,isError:h.error,refetch:h.refetch})}));
vi.mock('@/hooks/useFnbOrders',()=>({useFnbOrders:(...args:unknown[])=>{h.orders(...args);return {data:h.data,isLoading:false,isError:h.error,refetch:h.refetch}}}));
vi.mock('@/components/fnb/OrderEntryPanel',()=>({OrderEntryPanel:()=>null}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:{tables:[{id:'table-a',table_name:'Bàn 12'}],players:[]}})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbCounter:true,fnbKitchen:true,fnbGuestOrder:true}}));
import FnbServe from './FnbServe';
import FnbKitchenDisplay from './FnbKitchenDisplay';
vi.mock('@/components/fnb/FnbReceiptDialog',()=>({FnbReceiptDialog:({clubId,orderId}:{clubId:string;orderId:string})=><div role="dialog">Phiếu {clubId} {orderId}</div>}));
import FnbCounter from './FnbCounter';
const staleOrder={id:'order-a',club_id:'club-a',status:'paid',source:'table',payment_method:'cash',table_label:'TEST TABLE',
 customer_name:'STALE TEST GUEST',subtotal_vnd:50000,paid_at:null,note:null,table_ref:null,
 items:[{id:'line-a',qty:1,name_snapshot:'TEST item',line_status:'paid'}]};
describe('F&B queues never treat a failed read as a confirmed empty queue',()=>{
 beforeEach(()=>{localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54329');Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_name:string,work:()=>unknown)=>work())}});h.error=true;h.loading=false;h.data=undefined;h.refetch.mockReset();h.orders.mockReset();h.rpc.mockReset();});
 it('kitchen does not label an unverified loading queue as zero',()=>{
  h.error=false;h.loading=true;
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const {rerender}=render(<MemoryRouter><QueryClientProvider client={client}><FnbKitchenDisplay/></QueryClientProvider></MemoryRouter>);
  const badge=()=>screen.getByRole('heading',{name:'Bếp · Đơn đã thu'}).parentElement?.querySelector('span');
  expect(badge()).toHaveTextContent('—');
  expect(screen.getByText('Đang tải…')).toBeInTheDocument();
  h.loading=false;h.data=[];
  rerender(<MemoryRouter><QueryClientProvider client={client}><FnbKitchenDisplay/></QueryClientProvider></MemoryRouter>);
  expect(badge()).toHaveTextContent('0');
 });
 for(const [name,Page] of Object.entries({serve:FnbServe,kitchen:FnbKitchenDisplay,counter:FnbCounter})){
  for(const cached of [false,true])it(`${name}: ${cached?'cached':'cold'} read error hides actionable orders, retry can recover`,()=>{
   h.data=cached?[staleOrder]:undefined;
   const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
   const view=()=> <MemoryRouter><QueryClientProvider client={client}><Page/></QueryClientProvider></MemoryRouter>;
   const {rerender}=render(view());
   if(name==='counter')fireEvent.mouseDown(screen.getByRole('tab',{name:'Chờ thanh toán'}),{button:0,ctrlKey:false});
   expect(screen.getByRole('alert').textContent).toContain('Không tải được danh sách đơn');
   expect(screen.queryByText(/Chưa có đơn nào/)).toBeNull();
   expect(screen.queryByText('STALE TEST GUEST')).toBeNull();
   expect(screen.queryByRole('button',{name:'Đã thu tiền mặt'})).toBeNull();
   expect(screen.queryByRole('button',{name:'Tất cả xong'})).toBeNull();
   expect(screen.queryByRole('button',{name:'Thu tiền'})).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Thử tải lại đơn'}));expect(h.refetch).toHaveBeenCalledTimes(1);expect(h.rpc).not.toHaveBeenCalled();
   h.error=false;h.data=[];rerender(view());
   expect(screen.queryByRole('alert')).toBeNull();expect(screen.getByText(name==='counter'?'Không có đơn chờ thanh toán.':/Chưa có đơn nào/)).toBeTruthy();
  });
 }
 it('hands the verified paid bank reference to the cashier only in its current club',()=>{
  h.error=false;
  const bank={...staleOrder,status:'paid',club_id:'20000000-0000-4000-8000-000000000001',
    paid_at:'2026-12-01T00:00:00Z',payment_method:'bank_transfer',reference_code:'FNB-12345678',is_comp:false};
  h.data=[bank,...[{club_id:'other'},{payment_method:'cash'},{paid_at:null},{is_comp:true},{status:'pending'}]
    .map((patch,i)=>({...bank,...patch,id:'invalid-'+i,reference_code:'FNB-INVALID-'+i}))];
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
  expect(screen.getByText('FNB-12345678')).toBeVisible();
  expect(screen.queryByText(/FNB-INVALID/)).toBeNull();
  expect(h.orders).toHaveBeenCalledWith(bank.club_id,['paid']);
  h.data=[{...bank,status:'shipped',reference_code:'FNB-SENT'},
    {...bank,id:'foreign',status:'shipped',club_id:'other',reference_code:'FNB-INVALID'}];
  fireEvent.click(screen.getByRole('button',{name:'Xem đơn đã bưng'}));
  expect(h.orders).toHaveBeenLastCalledWith(bank.club_id,['shipped']);
  expect(screen.getByText('FNB-SENT')).toBeVisible();
  expect(screen.queryByText(/FNB-INVALID/)).toBeNull();
  expect(screen.queryByText(/Huỷ \/ Hoàn/)).toBeNull();
  expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Quay lại đơn đã thu'}));
  expect(h.orders).toHaveBeenLastCalledWith(bank.club_id,['paid']);
  expect(screen.queryByText('FNB-SENT')).toBeNull();
  expect(screen.queryByText(/Huỷ \/ Hoàn/)).toBeNull();
 });

 it('reads the same refund after kitchen delivery without offering another cancellation',async()=>{
  h.error=false;
  const item={name_snapshot:'Tea',qty:1,unit_price_snapshot:20000,shipped_at:null,line_status:'paid'};
  const order={...staleOrder,club_id:'20000000-0000-4000-8000-000000000001',is_comp:false,
   items:[{...item,id:'a',line_status:'cancelled'},{...item,id:'b'}]};
  h.data=[order];
  h.rpc.mockResolvedValue({data:{status:'refund_due',refund_id:'refund-a',order_id:order.id,line_id:'a',refund_due_vnd:20000},error:null});
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
  expect(await screen.findByText('refund-a')).toBeVisible();
  expect(screen.queryByText('Huỷ / Hoàn')).toBeNull();
  h.data=[{...order,status:'shipped',items:[order.items[0],{...item,id:'b',line_status:'shipped',shipped_at:'2026-12-01T00:00:00Z'}]}];
  fireEvent.click(screen.getByRole('button',{name:'Xem đơn đã bưng'}));
  expect(await screen.findByText('refund-a')).toBeVisible();
  expect(screen.queryByText('Hủy món đã làm')).toBeNull();
  expect(screen.queryByText('Huỷ / Hoàn')).toBeNull();
  expect(h.rpc).toHaveBeenCalledTimes(2);
  for(const call of h.rpc.mock.calls) expect(call).toEqual(['fnb_get_line_refund_due',{p_order_id:order.id,p_line_id:'a'}]);
 });
 it.each([
  ['table','table-a',null,3,'Bàn chưa xác định · Ghế 3'],
  ['table','missing',null,3,'Bàn chưa xác định · Ghế 3'],
  ['table',null,'7',4,'Bàn 7 · Ghế 4'],
  ['table',null,null,null,'Bàn chưa xác định'],
  ['counter',null,null,null,'Khách lẻ'],
 ] as const)('identifies %s order by server table and seat %s %s %s',(source,table_ref,table_label,guest_seat,label)=>{
  h.error=false;
  h.data=[{...staleOrder,club_id:'20000000-0000-4000-8000-000000000001',source,table_ref,table_label,guest_seat,customer_name:'TEST customer'}];
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
  expect(screen.getByText(label+' · TEST customer')).toBeVisible();
  expect(h.rpc).not.toHaveBeenCalled();
 });
 it.each([
  ['table-a','Bàn gốc · Ghế 3'],
  ['other','Bàn chưa xác định · Ghế 3'],
 ] as const)('does not bind an old receipt to the reopened table, snapshot %s',(table_id,label)=>{
  h.error=false;
  h.data=[{...staleOrder,club_id:'20000000-0000-4000-8000-000000000001',table_ref:'table-a',table_label:null,
   customer_name:null,guest_seat:3,orderSession:{table_id,table_name:'Bàn gốc',session_id:'old',tournament_id:'tour'}}];
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.queryByText(/Bàn 12/)).toBeNull();
 });
});

it('opens the paid or shipped order receipt from the normal counter entry without a payment write',async()=>{
 localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54329');
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_name:string,work:()=>unknown)=>work())}});
 h.error=false;h.data=[{...staleOrder,club_id:'20000000-0000-4000-8000-000000000001',status:'shipped'}];h.orders.mockReset();h.rpc.mockReset();
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<MemoryRouter><QueryClientProvider client={client}><FnbCounter/></QueryClientProvider></MemoryRouter>);
 fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
 expect(screen.queryByRole('button',{name:'Hóa đơn'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Xem đơn đã bưng'}));
 expect(h.orders).toHaveBeenLastCalledWith('20000000-0000-4000-8000-000000000001',['shipped']);
 fireEvent.click(screen.getByRole('button',{name:'Hóa đơn'}));
 expect(screen.getByRole('dialog')).toHaveTextContent('Phiếu 20000000-0000-4000-8000-000000000001 order-a');
 expect(screen.queryByRole('button',{name:'Huỷ / Hoàn'})).toBeNull();
 expect(h.rpc).not.toHaveBeenCalled();
});