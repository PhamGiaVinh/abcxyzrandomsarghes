vi.mock("@/hooks/useOperationalCapabilities", () => ({ useOperationalCapabilities: () => ({ loading: false, error: false, allows: () => true, hasFacet: (facet:string) => facet==='can_fnb_cashier'?h.canPay:true }) }));
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({counterStatus:'pending' as 'pending'|'paid',partial:false,bankFields:{} as Record<string,unknown>,canPay:true,rpc:vi.fn(),success:vi.fn(),error:vi.fn(),changed:vi.fn(),session:{access_token:'TEST_CREDENTIAL_A'},actor:'10000000-0000-4000-8000-000000000001',club:'20000000-0000-4000-8000-000000000001'}));
const order={id:'50000000-0000-4000-8000-000000000001',club_id:'20000000-0000-4000-8000-000000000001',status:'paid' as const,source:'table',table_label:'TEST',customer_name:null,note:null,
 subtotal_vnd:50000,cogs_vnd:0,created_at:'2026-10-18T00:00:00Z',paid_at:null,table_ref:null,guest_seat:null,payment_method:'cash',
 items:[{id:'line-test',order_id:'order-test',menu_item_id:'menu-test',name_snapshot:'TEST coffee',qty:1,unit_price_snapshot:50000,shipped_at:null,line_status:'paid' as const}]};
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{
 const promise=Promise.resolve(h.rpc(...args));return Object.assign(promise,{setHeader:()=>promise});
}}}));
vi.mock('sonner',()=>({toast:{success:h.success,error:h.error}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:h.actor},session:h.session,loading:false,isClubOwner:true,isAdmin:false,isFnb:true,isFnbCashier:true,isFnbServer:true})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({loading:false,clubs:[{id:h.club,name:'TEST'}],error:null,reload:vi.fn()})}));
vi.mock('@/hooks/useFnbServe',()=>({useFnbServeQueue:()=>({data:[{...order,status:'pending'}],isLoading:false,isError:false,refetch:vi.fn()})}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:undefined})}));
vi.mock('@/hooks/useFnbOrders',()=>({useFnbOrders:()=>{
 const data=[h.partial ? {...order,paid_at:"2026-10-18T00:05:00Z",is_comp:false,...h.bankFields,payment_method:"bank_transfer",reference_code:"FNB-TEST2618",subtotal_vnd:200000,items:[
   ...order.items,
   {...order.items[0],id:'line-two',name_snapshot:'TEST tea',line_status:'shipped',shipped_at:'2026-10-18T01:00:00Z'},
   {...order.items[0],id:'line-three',name_snapshot:'TEST mismatch',line_status:'paid',shipped_at:'2026-10-18T01:00:00Z'},
   {...order.items[0],id:'line-four',name_snapshot:'TEST missing',line_status:'shipped'}
 ]} : {...order,status:h.counterStatus}];
 return {data,isLoading:false,isError:false,refetch:vi.fn().mockResolvedValue({data,isSuccess:true,fetchStatus:"idle"})};
}}));
vi.mock('@/components/fnb/OrderEntryPanel',()=>({OrderEntryPanel:({resetKey,onSubmit,onSubmitComp,submitting}:{resetKey:number;onSubmit:(o:unknown)=>void;onSubmitComp:(o:unknown)=>void;submitting:boolean})=>{
 const cart={table_label:'TEST',customer_name:null,note:null,client_request_id:'30000000-0000-4000-8000-000000000001',items:[{menu_item_id:'40000000-0000-4000-8000-000000000001',qty:1,name_snapshot:'TEST coffee',unit_price_snapshot:50000}],subtotal_vnd:50000};
 return <><button disabled={submitting} onClick={()=>onSubmit(cart)}>Create cart {resetKey}</button><button onClick={()=>onSubmitComp(cart)}>Comp cart {resetKey}</button></>;
}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbGuestOrder:true,fnbCounter:true,fnbComp:true}}));
import FnbServe from './FnbServe';
import FnbCounter from './FnbCounter';
import {KitchenTicket} from '@/components/fnb/KitchenTicket';

// The new boundary requires both a write outcome and an actor/payload-bound read receipt.
// These remain mocked component tests, not native acceptance evidence.
function respondCreate(data:unknown,verified:boolean,throwWrite=false){
 h.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{
  if(name==='fnb_get_create_receipt_v1'){
   if(!verified)return Promise.resolve({data:null,error:null});
   const call=h.rpc.mock.calls.find(([called])=>called==='fnb_create_order'||called==='fnb_create_comp_order')!;
   const p=call[1] as Record<string,unknown>,comp=call[0]==='fnb_create_comp_order';
   return Promise.resolve({data:{status:'found',actor_id:h.actor,club_id:h.club,request_id:args.p_request_id,operation:comp?'comp':'order',
    intent:{source:p.p_source,table:p.p_table_label,customer:p.p_customer_name,note:p.p_note,lines:p.p_lines,
     ...(comp?{reason:p.p_comp_reason}:{table_ref:p.p_table_ref,player_ref:p.p_player_ref})},
    order:{id:order.id,status:comp?'paid':'pending',subtotal_vnd:50000,is_comp:comp}},error:null});
  }
  return throwWrite?Promise.reject(new Error('Failed to fetch')):Promise.resolve({data,error:null});
 });
}
function respondSurface(data:unknown,throwWrite=false){
 h.rpc.mockImplementation((name:string)=>{
  if(name==='fnb_get_payment_quote_v1')return Promise.resolve({data:{order_id:order.id,club_id:h.club,actor_id:h.actor,
   session_id:'60000000-0000-4000-8000-000000000001',quote_hash:'a'.repeat(32),status:'pending',paid_at:null,source:'table',
   payment_method:'cash',is_comp:false,table_label:'TEST',customer_name:null,table_ref:null,player_ref:null,guest_seat:null,subtotal_vnd:50000,
   items:[{id:'70000000-0000-4000-8000-000000000001',menu_item_id:'40000000-0000-4000-8000-000000000001',name_snapshot:'TEST coffee',qty:1,unit_price_snapshot:50000}]},error:null});
  return throwWrite?Promise.reject(new Error('Failed to fetch')):Promise.resolve({data,error:null});
 });
}
async function confirmSurface(surface:string){
 if(surface==='kitchen'){await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Tất cả xong'}));});return;}
 fireEvent.click(screen.getByRole('button',{name:'Xem báo giá thu tiền'}));
 const pay=within(await screen.findByRole('dialog')).getByRole('button',{name:'Thu tiền'});
 await waitFor(()=>expect(pay).toBeEnabled());fireEvent.click(pay);
}
describe('F&B order mutations require an explicit matching server outcome',()=>{
 beforeEach(()=>{h.counterStatus='pending';h.canPay=true;localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:54329');
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_name:string,work:()=>unknown)=>work())}});
  h.rpc.mockReset();h.success.mockReset();h.error.mockReset();h.changed.mockReset();h.session={access_token:'TEST_CREDENTIAL_A'};h.actor='10000000-0000-4000-8000-000000000001';h.club='20000000-0000-4000-8000-000000000001';});
 it('does not invite non-cashier staff to create counter orders',async()=>{
  h.canPay=false;
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  const create=await screen.findByRole('button',{name:'Create cart 0'});
  expect(create).toBeDisabled();
  expect(screen.queryByText(/có thể tạo đơn nhưng/)).toBeNull();
  fireEvent.click(create);expect(h.rpc).not.toHaveBeenCalled();
 });
 it('keeps receipt reads available but blocks intent writes after cashier capability is lost',async()=>{
  respondCreate(null,false);
  const view=render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Create cart 0'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Gửi lại cùng mã đơn'})).toBeEnabled());
  h.canPay=false;
  view.rerender(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
  expect(screen.getByRole('button',{name:'Gửi lại cùng mã đơn'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Hủy yêu cầu chưa ghi'})).toBeDisabled();
  const read=screen.getByRole('button',{name:'Đối chiếu đơn'});expect(read).toBeEnabled();
  h.rpc.mockClear();fireEvent.click(read);
  await waitFor(()=>expect(h.rpc).toHaveBeenCalledWith('fnb_get_create_receipt_v1',expect.any(Object)));
  expect(h.rpc).toHaveBeenCalledTimes(1);
 });
 it('distinguishes shipped items from open items and identifies whole-order cancellation',async()=>{
  h.partial=true;
  try {
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
   fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
   expect(await screen.findByText('1× TEST tea · Đã bưng')).toBeVisible();
   expect(screen.getByText('1× TEST coffee · Chưa bưng')).toBeVisible();
   expect(screen.getByText('1× TEST mismatch · Cần đối chiếu')).toBeVisible();
   expect(screen.getByText('1× TEST missing · Cần đối chiếu')).toBeVisible();
   expect(screen.getByText(order.id)).toBeVisible();
   expect(screen.getByText('FNB-TEST2618')).toBeVisible();
   expect(screen.getAllByText(/Đơn giá.*50[., ]000/)).toHaveLength(4);
   expect(screen.getByRole('button',{name:'Huỷ toàn bộ đơn'})).toBeEnabled();
  } finally { h.partial=false; }
 });
 it.each([
  ['missing payment time',{paid_at:null}],
  ['unconfirmed comp status',{is_comp:undefined}],
  ['complimentary order',{is_comp:true}],
  ['different club',{club_id:'20000000-0000-4000-8000-000000000002'}],
 ] as const)('hides the bank reference for %s',async(_,fields)=>{
  h.partial=true;
  h.bankFields=fields;
  try {
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
   fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
   if('club_id' in fields){
    expect(await screen.findByText('Chưa có đơn đã thu.')).toBeVisible();
    expect(screen.queryByText(/TEST tea/)).toBeNull();
    expect(screen.queryByText(order.id)).toBeNull();
    expect(screen.queryByRole('button',{name:'Hóa đơn'})).toBeNull();
   }else expect(await screen.findByText('1× TEST tea · Đã bưng')).toBeVisible();
   expect(screen.queryByText('FNB-TEST2618')).toBeNull();
  } finally { h.partial=false;h.bankFields={}; }
 });
 it('explains a legacy partial-return refusal without claiming the order was cancelled',async()=>{
 h.counterStatus='paid';
 h.rpc.mockResolvedValue({data:{error:'PARTIAL_RETURN_SNAPSHOT_UNAVAILABLE'},error:null});
 render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
 fireEvent.mouseDown(screen.getByRole('tab',{name:'Đã thu'}),{button:0,ctrlKey:false});
 expect(screen.queryByText('Mã chuyển khoản')).toBeNull();
 fireEvent.click(await screen.findByRole('button',{name:'Huỷ toàn bộ đơn'}));
 await waitFor(()=>expect(h.error).toHaveBeenCalledWith('Đơn cũ đã giao một phần nhưng thiếu dữ liệu nguyên liệu lúc thu tiền. Cần đối soát hàng trả trước khi huỷ; đơn chưa bị thay đổi.'));
 expect(h.success).not.toHaveBeenCalled();
});
 it('kitchen keeps mobile completion controls at the shared 44px touch minimum',()=>{
  render(<KitchenTicket order={order} onChanged={h.changed}/>);
  for(const name of ['Xong','Tất cả xong']){
   const button=screen.getByRole('button',{name});
   expect(button.classList.contains('min-h-11')).toBe(true);
   expect(button.classList.contains('min-w-11')).toBe(true);
  }
  expect(h.rpc).not.toHaveBeenCalled();
 });
 it('keeps cancelled kitchen lines visible without offering to ship them',async()=>{
  const cancelled={...order.items[0],id:'cancelled',line_status:'cancelled' as const,name_snapshot:'TEST waste'};
  const ticket=render(<KitchenTicket order={{...order,items:[cancelled,...order.items]}} onChanged={h.changed}/>);
  expect(screen.getByText('Đã hủy')).toBeVisible();
  expect(screen.getAllByRole('button',{name:'Xong'})).toHaveLength(1);
  h.rpc.mockResolvedValue({data:{status:'ok',order_id:order.id,all_shipped:true},error:null});
  fireEvent.click(screen.getByRole('button',{name:'Xong'}));
  await waitFor(()=>expect(h.changed).toHaveBeenCalledOnce());
  expect(h.rpc).toHaveBeenCalledWith('fnb_mark_shipped',{p_order_id:order.id,p_line_id:order.items[0].id});
  ticket.rerender(<KitchenTicket order={{...order,items:[cancelled]}} onChanged={h.changed}/>);
  expect(screen.queryByRole('button')).toBeNull();
 });
 it('refreshes a cancelled kitchen ticket without reporting shipment or retrying the write',async()=>{
  const onCancelled=vi.fn();
  h.rpc.mockResolvedValue({data:{error:'BAD_STATE',status:'cancelled'},error:null});
  render(<KitchenTicket order={order} onChanged={h.changed} onCancelled={onCancelled}/>);
  fireEvent.click(screen.getByRole('button',{name:'Xong'}));
  await waitFor(()=>expect(h.error).toHaveBeenCalled());
  expect(onCancelled).toHaveBeenCalledOnce();
  expect(h.changed).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.rpc).toHaveBeenCalledTimes(1);
 });
 it('kitchen unknown-line denial tells the operator to reload and does not report shipping success',async()=>{
  h.rpc.mockResolvedValue({data:{error:'LINE_NOT_FOUND'},error:null});
  render(<KitchenTicket order={order} onChanged={h.changed}/>);
  fireEvent.click(screen.getByRole('button',{name:'Xong'}));
  await waitFor(()=>expect(h.error).toHaveBeenCalled());
  expect(h.error.mock.lastCall?.[0]).toMatch(/dòng món.*[Tt]ải lại/);
  expect(h.changed).not.toHaveBeenCalled();expect(h.success).not.toHaveBeenCalled();
 });
 for(const scope of ['actor','club'] as const){
  it(`counter closes old payment intent when ${scope} changes`,()=>{
   const client=new QueryClient();const view=()=> <MemoryRouter><QueryClientProvider client={client}><FnbCounter/></QueryClientProvider></MemoryRouter>;
   const mounted=render(view());
   fireEvent.mouseDown(screen.getByRole('tab',{name:'Chờ thanh toán'}),{button:0,ctrlKey:false});
   fireEvent.click(screen.getByRole('button',{name:'Thu tiền'}));
   expect(screen.getByRole('dialog')).toBeTruthy();
   h[scope]=scope==='actor'?'10000000-0000-4000-8000-000000000002':'20000000-0000-4000-8000-000000000002';mounted.rerender(view());
   expect(screen.queryByRole('dialog')).toBeNull();
   expect(h.rpc).toHaveBeenCalledTimes(1);expect(h.rpc).toHaveBeenCalledWith('fnb_get_payment_quote_v1',{p_order_id:order.id});
  });
  it(`counter ignores old create completion after ${scope} changes`,async()=>{
   let resolve!:(value:unknown)=>void;h.rpc.mockReturnValue(new Promise(r=>{resolve=r;}));
   const client=new QueryClient();const view=()=> <MemoryRouter><QueryClientProvider client={client}><FnbCounter/></QueryClientProvider></MemoryRouter>;
   const mounted=render(view());fireEvent.click(screen.getByRole('button',{name:'Create cart 0'}));
   await waitFor(()=>expect(h.rpc).toHaveBeenCalled());
   h[scope]=scope==='actor'?'10000000-0000-4000-8000-000000000002':'20000000-0000-4000-8000-000000000002';mounted.rerender(view());
   await act(async()=>resolve({data:{status:'ok',order_id:order.id,idempotent:false,subtotal_vnd:50000},error:null}));
   expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('button',{name:'Create cart 0'})).toBeTruthy();
   expect(h.success).not.toHaveBeenCalled();expect(h.error).not.toHaveBeenCalled();
  });
 }
 for(const credential of ['replacement','in-place']){
  it(`counter fences an old create after same-actor credential ${credential}`,async()=>{
   let finish!:(value:unknown)=>void;h.rpc.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
   const client=new QueryClient();const view=()=> <MemoryRouter><QueryClientProvider client={client}><FnbCounter/></QueryClientProvider></MemoryRouter>;
   const page=render(view());fireEvent.click(screen.getByRole('button',{name:'Create cart 0'}));
   await waitFor(()=>expect(h.rpc).toHaveBeenCalledTimes(1));
   if(credential==='replacement')h.session={access_token:'TEST_CREDENTIAL_B'};else h.session.access_token='TEST_CREDENTIAL_B';
   page.rerender(view());await act(async()=>finish({data:{status:'ok',order_id:order.id,idempotent:false,subtotal_vnd:50000},error:null}));
   expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(h.success).not.toHaveBeenCalled();expect(h.error).not.toHaveBeenCalled();
   expect(screen.getByRole('button',{name:'Đối chiếu đơn'})).toBeEnabled();expect(h.rpc).toHaveBeenCalledTimes(1);
   expect(Object.values(localStorage).join('')).not.toContain('TEST_CREDENTIAL');
  });
 }
 for(const outcome of ['null','missing-comp','throw','confirmed']){
  it(`counter COMP ${outcome} requires a comp receipt before clearing cart`,async()=>{
   respondCreate(outcome==='null'?null:{status:'ok',order_id:order.id,idempotent:false,...(outcome==='confirmed'?{is_comp:true}:{})},outcome==='confirmed',outcome==='throw');
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
   fireEvent.click(screen.getByRole('button',{name:'Comp cart 0'}));
   fireEvent.click(screen.getByRole('button',{name:'Xác nhận COMP'}));
   const confirmed=outcome==='confirmed';
   await waitFor(()=>expect(confirmed?h.success:h.error).toHaveBeenCalledTimes(1));
   expect(screen.getByRole('button',{name:`Comp cart ${confirmed?1:0}`,hidden:true})).toBeTruthy();
   if(!confirmed){expect(h.success).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Gửi lại cùng mã đơn'})).toBeEnabled();expect(screen.queryByRole('button',{name:'Xác nhận COMP'})).not.toBeInTheDocument();}
  });
 }
 for(const outcome of ['null','unknown','throw','confirmed','replayed']){
  it(`counter create ${outcome} preserves cart identity until confirmed`,async()=>{
   respondCreate(outcome==='null'?null:outcome==='unknown'?{ok:true}:{status:'ok',order_id:order.id,idempotent:outcome==='replayed',...(outcome==='confirmed'?{subtotal_vnd:50000}:{})},outcome==='confirmed'||outcome==='replayed',outcome==='throw');
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
   fireEvent.click(screen.getByRole('button',{name:'Create cart 0'}));
   const confirmed=outcome==='confirmed'||outcome==='replayed';
   await waitFor(()=>expect(confirmed?h.success.mock.calls.length||screen.queryByRole('dialog'):h.error.mock.calls.length).toBeTruthy());
   expect(screen.getByRole('button',{name:`Create cart ${confirmed?1:0}`,hidden:true}).hasAttribute('disabled')).toBe(!confirmed);
   if(!confirmed){expect(h.success).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();}
   if(outcome==='confirmed')expect(screen.getByRole('dialog')).toBeTruthy();
   else expect(screen.queryByRole('dialog')).toBeNull();
  });
 }
 for(const action of ['pay','cancel']){
  for(const outcome of ['null','wrong-order','throw','confirmed']){
   it(`counter ${action} handles ${outcome} without false success or stuck busy`,async()=>{
    const hash='a'.repeat(32);
    h.rpc.mockImplementation((name:string)=>{
     if(name==='fnb_get_payment_quote_v1')return Promise.resolve({data:{order_id:order.id,club_id:h.club,actor_id:h.actor,
      session_id:'60000000-0000-4000-8000-000000000001',quote_hash:hash,status:'pending',paid_at:null,source:'counter',
      payment_method:'cash',is_comp:false,table_label:'TEST',customer_name:null,table_ref:null,player_ref:null,subtotal_vnd:50000,
      items:[{id:'70000000-0000-4000-8000-000000000001',menu_item_id:'40000000-0000-4000-8000-000000000001',name_snapshot:'TEST coffee',qty:1,unit_price_snapshot:50000}]},error:null});
     if(outcome==='throw')return Promise.reject(new Error('Failed to fetch'));
     return Promise.resolve({data:outcome==='null'?null:{status:'ok',order_id:outcome==='wrong-order'?'other':order.id,
      ...(action==='pay'?{quote_hash:hash,subtotal_vnd:50000,idempotent:false}:{})},error:null});
    });
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
    fireEvent.mouseDown(screen.getByRole('tab',{name:'Chờ thanh toán'}),{button:0,ctrlKey:false});
    if(action==='pay'){
     fireEvent.click(await screen.findByRole('button',{name:'Thu tiền'}));
     const pay=within(screen.getByRole('dialog')).getByRole('button',{name:'Thu tiền'});
     await waitFor(()=>expect(pay).toBeEnabled());fireEvent.click(pay);
    }else fireEvent.click(await screen.findByRole('button',{name:'Huỷ cả đơn'}));
    if(action==='pay'&&outcome!=='confirmed')await within(screen.getByRole('dialog')).findByRole('alert');
    else await waitFor(()=>expect(outcome==='confirmed'?h.success:h.error).toHaveBeenCalledTimes(1));
    if(outcome!=='confirmed')expect(h.success).not.toHaveBeenCalled();
    if(action==='cancel')expect(screen.getByRole('button',{name:'Huỷ cả đơn'}).hasAttribute('disabled')).toBe(false);
    else if(outcome!=='confirmed'){
     expect(within(screen.getByRole('dialog')).getByRole('button',{name:'Thu tiền'})).toBeDisabled();
     expect(within(screen.getByRole('dialog')).getByRole('button',{name:'Tải lại báo giá'})).toBeEnabled();
     expect(h.rpc.mock.calls.filter(([name])=>name==='fnb_mark_quote_paid_v1')).toHaveLength(1);
    }
   });
  }
 }
 for(const committed of [false,true]){
  it(`counter intent cancel ${committed?'recovers committed order without undo':'requires a verified fence before enabling a new cart'}`,async()=>{
   let original:Record<string,unknown>={};
   h.rpc.mockImplementation((name:string,args:Record<string,unknown>)=>{
    if(name==='fnb_create_order'){original=args;return Promise.resolve({data:null,error:{message:'503'}});}
    const intent={source:original.p_source,table:original.p_table_label,customer:original.p_customer_name,note:original.p_note,lines:original.p_lines,table_ref:original.p_table_ref,player_ref:original.p_player_ref};
    const context={actor_id:h.actor,club_id:h.club,request_id:original.p_client_request_id};
    if(name==='fnb_cancel_create_intent_v1')return Promise.resolve({data:{...context,status:committed?'found':'cancelled',operation:'order',intent,
     ...(committed?{order:{id:order.id,status:'pending',is_comp:false,subtotal_vnd:50000}}:{})},error:null});
    return Promise.resolve({data:{...context,status:'not_found'},error:null});
   });
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FnbCounter/></QueryClientProvider></MemoryRouter>);
   fireEvent.click(screen.getByRole('button',{name:'Create cart 0'}));
   await waitFor(()=>expect(screen.getByRole('button',{name:'Hủy yêu cầu chưa ghi'})).toBeEnabled());
   expect(screen.getByRole('button',{name:'Create cart 0'})).toBeDisabled();
   fireEvent.click(screen.getByRole('button',{name:'Hủy yêu cầu chưa ghi'}));
   await waitFor(()=>expect(h.success).toHaveBeenCalledTimes(1));
   expect(h.success.mock.lastCall?.[0]).toContain(committed?'Đã đối chiếu đơn':'Đã hủy yêu cầu chưa ghi');
   expect(screen.getByRole('button',{name:'Create cart 1'})).toBeEnabled();expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
   expect(h.rpc.mock.calls.filter(([name])=>name==='fnb_create_order')).toHaveLength(1);
   expect(h.rpc.mock.calls.filter(([name])=>name==='fnb_mark_paid'||name==='fnb_cancel_order')).toHaveLength(0);
  });
 }
 for(const surface of ['serve','kitchen']){
  it(`${surface} accepts the canonical matching success and replay shape`,async()=>{
   respondSurface({status:'ok',order_id:order.id,idempotent:true,all_shipped:true,...(surface==='serve'?{quote_hash:'a'.repeat(32),subtotal_vnd:50000}:{})});
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{surface==='serve'?<FnbServe/>:<KitchenTicket order={order} onChanged={h.changed}/>}</QueryClientProvider></MemoryRouter>);
   await confirmSurface(surface);
   await waitFor(()=>expect(surface==='serve'?h.success:h.changed).toHaveBeenCalledTimes(1));expect(h.error).not.toHaveBeenCalled();
  });
  it(`${surface} preserves the server business denial`,async()=>{
   respondSurface({error:'BAD_STATE',status:'cancelled'});
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{surface==='serve'?<FnbServe/>:<KitchenTicket order={order} onChanged={h.changed}/>}</QueryClientProvider></MemoryRouter>);
   await confirmSurface(surface);
   if(surface==='serve')expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Đơn không ở trạng thái phù hợp để thao tác.');
   else await waitFor(()=>expect(h.error).toHaveBeenCalledWith('Đơn không ở trạng thái phù hợp để thao tác.'));
   expect(h.success).not.toHaveBeenCalled();expect(h.changed).not.toHaveBeenCalled();
  });
  for(const [name,data] of [['null',null],['unknown',{ok:true}],['wrong-order',{status:'ok',order_id:'other'}]] as const){
   it(`${surface} does not claim ${name} response succeeded`,async()=>{
    respondSurface(data);
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{surface==='serve'?<FnbServe/>:<KitchenTicket order={order} onChanged={h.changed}/>}</QueryClientProvider></MemoryRouter>);
    await confirmSurface(surface);
    if(surface==='serve'){
     const dialog=within(screen.getByRole('dialog'));await dialog.findByRole('alert');expect(dialog.getByRole('button',{name:'Thu tiền'})).toBeDisabled();expect(dialog.getByRole('button',{name:'Tải lại báo giá'})).toBeEnabled();
     expect(h.rpc.mock.calls.filter(([called])=>called==='fnb_mark_quote_paid_v1')).toHaveLength(1);
    }else await waitFor(()=>expect(h.error).toHaveBeenCalled());
    expect(h.success).not.toHaveBeenCalled();expect(h.changed).not.toHaveBeenCalled();
   });
  }
  it(`${surface} releases busy state on thrown transport failure`,async()=>{
   respondSurface(null,true);
   render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{surface==='serve'?<FnbServe/>:<KitchenTicket order={order} onChanged={h.changed}/>}</QueryClientProvider></MemoryRouter>);
   await confirmSurface(surface);
   if(surface==='serve'){
    const dialog=within(screen.getByRole('dialog'));await dialog.findByRole('alert');expect(dialog.getByRole('button',{name:'Thu tiền'})).toBeDisabled();expect(dialog.getByRole('button',{name:'Tải lại báo giá'})).toBeEnabled();
   }else{await waitFor(()=>expect(h.error).toHaveBeenCalled());expect(screen.getByRole('button',{name:'Tất cả xong'})).toBeEnabled();}
   expect(h.success).not.toHaveBeenCalled();expect(h.changed).not.toHaveBeenCalled();
  });
 }
});
