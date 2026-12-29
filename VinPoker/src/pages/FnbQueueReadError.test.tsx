vi.mock("@/hooks/useOperationalCapabilities", () => ({ useOperationalCapabilities: () => ({ loading: false, error: false, allows: () => true, hasFacet: () => true }) }));
import {fireEvent,render,screen} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({error:true,loading:false,data:undefined as unknown[]|undefined,refetch:vi.fn(),orders:vi.fn(),rpc:vi.fn(),session:{access_token:'TEST-queue-read-session'}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'10000000-0000-4000-8000-000000000001'},session:h.session,loading:false,isClubOwner:true,isAdmin:false,isFnb:true,isFnbCashier:true,isFnbServer:true})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({loading:false,clubs:[{id:'20000000-0000-4000-8000-000000000001',name:'TEST A'}],error:null,reload:vi.fn()})}));
vi.mock('@/hooks/useFnbKitchen',()=>({useFnbKitchen:()=>({data:h.data,isLoading:h.loading,isError:h.error,refetch:h.refetch})}));
vi.mock('@/hooks/useFnbServe',()=>({useFnbServeQueue:()=>({data:h.data,isLoading:false,isError:h.error,refetch:h.refetch})}));
vi.mock('@/hooks/useFnbOrders',()=>({useFnbOrders:(...args:unknown[])=>{h.orders(...args);return {data:h.data,isLoading:false,isError:h.error,refetch:h.refetch};}}));
vi.mock('@/components/fnb/OrderEntryPanel',()=>({OrderEntryPanel:()=>null}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:undefined})}));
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
});

 it('hands the verified paid bank reference to the cashier only in its current club',()=>{
  h.error=false;
  const bank={...staleOrder,status:'paid',club_id:'20000000-0000-4000-8000-000000000001',
    paid_at:'2026-12-01T00:00:00Z',payment_method:'bank_transfer',reference_code:'FNB-12345678',is_comp:false};
  h.data=[bank,{...bank,id:"sent",status:"shipped",reference_code:"FNB-SENT"},...[{club_id:'other'},{payment_method:'cash'},{paid_at:null},{is_comp:true},{is_comp:undefined},{status:"cancelled"},{status:'pending'}]
    .map((patch,i)=>({...bank,...patch,id:'invalid-'+i,reference_code:'FNB-INVALID-'+i}))];
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
  expect(screen.getByText('FNB-12345678')).toBeVisible();
  expect(screen.queryByText('FNB-SENT')).toBeNull();
  expect(screen.queryByText(/FNB-INVALID/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Xem đơn đã bưng'}));
  expect(screen.queryByText('FNB-12345678')).toBeNull();
  expect(screen.getByText('FNB-SENT')).toBeVisible();
  expect(screen.queryByText(/FNB-INVALID/)).toBeNull();
 });
it('opens the paid or shipped order receipt from the normal counter entry without a payment write',async()=>{
 localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54329');
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_name:string,work:()=>unknown)=>work())}});
 h.error=false;h.data=[{...staleOrder,club_id:'20000000-0000-4000-8000-000000000001',status:'shipped'}];h.orders.mockReset();h.rpc.mockReset();
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 render(<MemoryRouter><QueryClientProvider client={client}><FnbCounter/></QueryClientProvider></MemoryRouter>);
 fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
 expect(h.orders).toHaveBeenLastCalledWith('20000000-0000-4000-8000-000000000001',['paid']);
 expect(screen.queryByRole('button',{name:'Hóa đơn'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Xem đơn đã bưng'}));
 expect(h.orders).toHaveBeenLastCalledWith('20000000-0000-4000-8000-000000000001',['shipped']);
 fireEvent.click(screen.getByRole('button',{name:'Hóa đơn'}));
 expect(screen.getByRole('dialog')).toHaveTextContent('Phiếu 20000000-0000-4000-8000-000000000001 order-a');
 expect(screen.queryByRole('button',{name:/Huỷ \/ Hoàn|Huỷ toàn bộ đơn/})).toBeNull();
 expect(h.rpc).not.toHaveBeenCalled();
});
