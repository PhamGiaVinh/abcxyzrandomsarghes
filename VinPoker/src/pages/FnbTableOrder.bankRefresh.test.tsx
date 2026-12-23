import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider,onlineManager} from '@tanstack/react-query';
import {afterEach,expect,it,vi} from 'vitest';
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbGuestOrder:true}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
import FnbTableOrder from './FnbTableOrder';

const token='TEST-A',id='10000000-0000-4000-8000-000000000003',menu='10000000-0000-4000-8000-000000000002';
const bank={bank_name:'TEST',bank_bin:'970436',account_number:'0000000000',account_holder:'TEST',qr_code_url:null};
const receipt={status:'ok',order_id:id,idempotent:true,subtotal_vnd:50000,payment_method:'bank_transfer',reference_code:'TESTOLD',bank,expires_at:'2026-10-21T12:30:00Z'};
const journal=JSON.stringify({version:1,token,requestId:'10000000-0000-4000-8000-000000000001',seat:3,customerName:'TEST',note:null,lines:[{menu_item_id:menu,qty:1}],paymentMethod:'bank_transfer',resolved:true,receipt});
const old={status:'ok',bank,bank_source:'snapshot',order:{id,order_status:'pending',payment_method:'bank_transfer',subtotal_vnd:50000,reference_code:'TESTOLD',guest_seat:3,created_at:'2026-10-21T12:00:00Z',paid_at:null,expires_at:receipt.expires_at}};
const fresh={...old,order:{...old.order,subtotal_vnd:80000,reference_code:'TESTNEW',amendment_revision:1,items:[{id:'10000000-0000-4000-8000-000000000008',menu_item_id:menu,name_snapshot:'TEST current',qty:2,unit_price_snapshot:40000}]}};
let client:QueryClient;
function mount(){
 localStorage.setItem('fnb.guest.intent.v1.TEST-A',journal);
 client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
 client.setQueryData(['fnb','guest','lookup',token],{club_name:'TEST',table_name:'TEST',bank_available:true,categories:[],items:[]});
 client.setQueryData(['fnb','guest','status',token,id],old);
 return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/fnb/order?t='+token]}><FnbTableOrder/></MemoryRouter></QueryClientProvider>);
}
afterEach(()=>{cleanup();client.clear();onlineManager.setOnline(true);localStorage.clear();rpc.mockReset();});
it('hides cached transfer instructions until a post-mount order read confirms the amendment',async()=>{
 let finish!:(response:unknown)=>void;
 rpc.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const view=mount();
 expect(screen.queryByText('TESTOLD')).toBeNull();
 expect(view.container.querySelector('svg[aria-label="Mã QR chuyển khoản"]')).toBeNull();
 await waitFor(()=>expect(rpc).toHaveBeenCalledWith('fnb_guest_order_status',{p_order_id:id,p_token:token}));
 await act(async()=>finish({data:fresh,error:null}));
 expect(await screen.findByText('TESTNEW')).toBeVisible();
 expect(screen.getByText(/80.000/)).toBeVisible();
 const qr=view.container.querySelector('svg[aria-label="Mã QR chuyển khoản"]');
 expect(qr).toHaveAttribute('width','212');
 expect(qr).toHaveAttribute('height','212');
 expect(screen.queryByText('TESTOLD')).toBeNull();
 expect(localStorage.getItem('fnb.guest.intent.v1.TEST-A')).toBe(journal);
 expect(rpc).toHaveBeenCalledTimes(1);
});
it('removes the bank details offline and waits for the current server status after reconnect',async()=>{
 rpc.mockResolvedValueOnce({data:old,error:null});
 mount();
 await screen.findByText('TESTOLD');
 await act(async()=>onlineManager.setOnline(false));
 expect(screen.queryByText('TESTOLD')).toBeNull();
 expect(screen.queryByText(bank.account_number)).toBeNull();
 let finish!:(response:unknown)=>void;
 rpc.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 await act(async()=>onlineManager.setOnline(true));
 expect(screen.queryByText('TESTOLD')).toBeNull();
 await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(2));
 await act(async()=>finish({data:fresh,error:null}));
 expect(await screen.findByText('TESTNEW')).toBeVisible();
 expect(rpc.mock.calls.every(([fn])=>fn==='fnb_guest_order_status')).toBe(true);
});

it('discards a pending read that resolves after reconnect has confirmed payment',async()=>{
 let late!:(response:unknown)=>void;
 rpc.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
 rpc.mockResolvedValueOnce({data:{...fresh,order:{...fresh.order,order_status:'paid',paid_at:'2026-10-21T12:10:00Z'},bank:null,bank_source:'not_applicable'},error:null});
 const view=mount();
 await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(1));
 await act(async()=>onlineManager.setOnline(false));
 expect(screen.getByRole('alert')).toHaveTextContent('Mất kết nối');
 await act(async()=>onlineManager.setOnline(true));
 expect(await screen.findByText('Đã nhận đơn!')).toBeVisible();
 await act(async()=>late({data:old,error:null}));
 expect(screen.getByText('Đã nhận đơn!')).toBeVisible();
 expect(view.container.querySelector('svg[aria-label="Mã QR chuyển khoản"]')).toBeNull();
 expect(screen.queryByText('TESTOLD')).toBeNull();
 expect(localStorage.getItem('fnb.guest.intent.v1.TEST-A')).toBe(journal);
 expect(rpc).toHaveBeenCalledTimes(2);
});
it('recovers a browser that started offline without showing the cached QR',async()=>{
 const connected=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
 try{
  rpc.mockResolvedValue({data:fresh,error:null});
  mount();
  expect(screen.getByRole('alert')).toHaveTextContent('Mất kết nối');
  expect(screen.queryByText('TESTOLD')).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
  connected.mockReturnValue(true);
  await act(async()=>{window.dispatchEvent(new Event('online'));});
  expect(await screen.findByText('TESTNEW')).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
 }finally{connected.mockRestore();}
});
