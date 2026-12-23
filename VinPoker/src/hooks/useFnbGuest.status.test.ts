import {createElement,type PropsWithChildren} from 'react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbGuestOrder:true}}));
import {fnbGuestCreateOrder,useFnbGuestOrderStatus} from './useFnbGuest';
const orderId='10000000-0000-4000-8000-000000000003';
const valid={status:'ok',order:{id:orderId,order_status:'pending',subtotal_vnd:10000,payment_method:'cash',reference_code:null,guest_seat:3,created_at:'2026-10-21T12:00:00Z',paid_at:null,expires_at:'2026-10-21T12:30:00Z'},bank:null};
let client:QueryClient;
const amended={...valid,order:{...valid.order,amendment_revision:1,items:[{id:'10000000-0000-4000-8000-000000000008',menu_item_id:'10000000-0000-4000-8000-000000000009',name_snapshot:'TEST current',qty:2,unit_price_snapshot:5000}]}};
function mount(){client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});return renderHook(()=>useFnbGuestOrderStatus('LOCAL-TEST343',orderId),{wrapper:({children}:PropsWithChildren)=>createElement(QueryClientProvider,{client},children)});}
afterEach(()=>{cleanup();client?.clear();rpc.mockReset();});
it('retains verified amendment revision and current line snapshots',async()=>{
 rpc.mockResolvedValue({data:amended,error:null});const {result}=mount();await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(result.current.data?.order).toEqual(amended.order);
});
it('rejects amended status whose current lines disagree with current subtotal',async()=>{
 rpc.mockResolvedValue({data:{...amended,order:{...amended.order,subtotal_vnd:80000}},error:null});const {result}=mount();await waitFor(()=>expect(result.current.isError).toBe(true));
});
it.each([null,{...valid,order:{...valid.order,id:'10000000-0000-4000-8000-000000000004'}},{...valid,order:{...valid.order,subtotal_vnd:-1}},{...valid,order:{...valid.order,order_status:'invented'}},{...valid,status:'error'},{...valid,bank_source:'invented'}])('rejects unverified order status %j',async data=>{
 rpc.mockResolvedValue({data,error:null});const {result}=mount();
 await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();
});
it('accepts exact receipt status and does not mutate',async()=>{
 rpc.mockResolvedValue({data:valid,error:null});const {result}=mount();
 await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(result.current.data).toMatchObject({order:valid.order,bank:null});
 expect(rpc).toHaveBeenCalledWith('fnb_guest_order_status',{p_token:'LOCAL-TEST343',p_order_id:orderId});
});
it.each([10000,9000])('only reads the full cancelled line amount %i from a paid order',async amount=>{
 const order={...amended.order,order_status:'shipped',paid_at:valid.order.created_at,
  items:[{...amended.order.items[0],refund_due_vnd:amount}]};
 rpc.mockResolvedValue({data:{...valid,order},error:null});
 const {result}=mount();
 await waitFor(()=>expect(result.current.isFetching).toBe(false));
 if(amount===10000)expect(result.current.data?.order.items).toEqual(order.items);
 else expect(result.current.isError).toBe(true);
});

it('creates once through the session-aware endpoint even when acknowledgement is lost',async()=>{
 rpc.mockRejectedValueOnce(new Error('offline'));
 const outcome=await fnbGuestCreateOrder({token:'TEST',seat:3,customerName:null,note:null,lines:[{menu_item_id:orderId,qty:1}],paymentMethod:'cash',clientRequestId:'request-a'});
 expect(outcome.errorCode).toBe('FNB_MUTATION_UNKNOWN');
 expect(rpc).toHaveBeenCalledTimes(1);
 expect(rpc).toHaveBeenCalledWith('fnb_session_guest_create_order',expect.objectContaining({p_seat:3,p_client_request_id:'request-a'}));
});
