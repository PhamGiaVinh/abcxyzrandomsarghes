import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),submit:vi.fn(),close:vi.fn(),denied:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>({setHeader:(...headers:unknown[])=>{f.header(...headers);return Promise.resolve().then(()=>f.rpc(...args));}})}}));
vi.mock('@/hooks/useFnbMenu',()=>({useFnbMenu:()=>({data:{items:[
 {id:'00000000-0000-4000-8000-000000000005',club_id:'00000000-0000-4000-8000-000000000002',name:'TEST old',price_vnd:50000,is_active:true},
 {id:'00000000-0000-4000-8000-000000000006',club_id:'00000000-0000-4000-8000-000000000002',name:'TEST added',price_vnd:30000,is_active:true}]},isLoading:false,isError:false})}));
import {FnbPendingAmendmentDialog} from './FnbPendingAmendmentDialog';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const packet=()=>({amendment_revision:0,quote:{order_id:id(3),club_id:id(2),actor_id:id(1),session_id:id(10),quote_hash:'a'.repeat(32),
 status:'pending',paid_at:null,source:'counter',payment_method:'cash',is_comp:false,table_label:null,customer_name:'TEST customer',
 table_ref:null,player_ref:null,subtotal_vnd:100000,items:[{id:id(7),menu_item_id:id(5),name_snapshot:'TEST old',qty:2,unit_price_snapshot:50000}]}});
const props=()=>({actorId:id(1),clubId:id(2),orderId:id(3),accessToken:'TEST_CAPTURED',busy:false,locked:false,notice:null,recovery:null,onSubmit:f.submit,onClose:f.close,onUnavailable:f.denied});
const bankPacket=()=>{const p=packet();return {...p,quote:{...p.quote,source:'table',payment_method:'bank_transfer',subtotal_vnd:50000,items:p.quote.items.map(l=>({...l,qty:1}))}};};
const bankPreview=()=>{const q=bankPacket().quote;return {order_id:q.order_id,club_id:q.club_id,actor_id:q.actor_id,session_id:q.session_id,amendment_revision:0,
 source:'table',payment_method:'bank_transfer',customer_name:q.customer_name,table_label:null,table_ref:null,player_ref:null,before_subtotal_vnd:50000,after_subtotal_vnd:100000,
 before_lines:q.items,after_lines:q.items.map(({id:_id,...l})=>({...l,qty:2})),lines:[{menu_item_id:id(5),qty:2}],reference_code:'FNBTEST',
 bank:{bank_name:'TEST',bank_bin:null,account_number:'TEST',account_holder:null,qr_code_url:null},quote_hash:'b'.repeat(32)};};
describe('pending order editor',()=>{
 beforeEach(()=>{vi.clearAllMocks();f.rpc.mockReset().mockResolvedValue({data:packet(),error:null});});
 it('requires explicit review of a server bank proposal and saves its hash only after confirmation',async()=>{
  f.rpc.mockImplementation(async(name:string)=>({data:name==='fnb_get_pending_bank_amendment_preview_v1'?bankPreview():bankPacket(),error:null}));
  render(<FnbPendingAmendmentDialog {...props()}/>);fireEvent.change(await screen.findByLabelText('Số lượng món 1: TEST old'),{target:{value:'2'}});
  expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Xem báo giá sửa'}));
  await screen.findByText('Báo giá sửa đã xác minh');expect(f.submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Lưu sửa món'}));expect(f.submit).toHaveBeenCalledWith({orderId:id(3),quoteHash:'b'.repeat(32),expectedRevision:0,lines:[{menu_item_id:id(5),qty:2}]});
  expect(f.rpc).toHaveBeenCalledWith('fnb_get_pending_bank_amendment_preview_v1',{p_order_id:id(3),p_lines:[{menu_item_id:id(5),qty:2}]});
 });
 it('retires a late bank proposal when quantities change and requires another review',async()=>{
  let finish!:(x:unknown)=>void;f.rpc.mockImplementation((name:string)=>name==='fnb_get_pending_bank_amendment_preview_v1'?new Promise(r=>finish=r):Promise.resolve({data:bankPacket(),error:null}));
  render(<FnbPendingAmendmentDialog {...props()}/>);const qty=await screen.findByLabelText('Số lượng món 1: TEST old');fireEvent.change(qty,{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:'Xem báo giá sửa'}));await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));fireEvent.change(qty,{target:{value:'3'}});
  await act(async()=>finish({data:bankPreview(),error:null}));expect(screen.queryByText('Báo giá sửa đã xác minh')).toBeNull();expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();expect(f.submit).not.toHaveBeenCalled();
 });
 it.each(['scope','amount','lines'])('rejects a bank proposal with mismatched %s',async kind=>{
  const p=bankPreview();if(kind==='scope')p.session_id=id(99);if(kind==='amount')p.after_subtotal_vnd=1;if(kind==='lines')p.after_lines[0].qty=3;
  f.rpc.mockImplementation(async(name:string)=>({data:name==='fnb_get_pending_bank_amendment_preview_v1'?p:bankPacket(),error:null}));
  render(<FnbPendingAmendmentDialog {...props()}/>);fireEvent.change(await screen.findByLabelText('Số lượng món 1: TEST old'),{target:{value:'2'}});fireEvent.click(screen.getByRole('button',{name:'Xem báo giá sửa'}));
  await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();expect(f.submit).not.toHaveBeenCalled();
 });
 it('ignores an in-flight bank proposal when the captured bearer changes',async()=>{
  let finish!:(x:unknown)=>void;f.rpc.mockImplementation((name:string)=>name==='fnb_get_pending_bank_amendment_preview_v1'?new Promise(r=>finish=r):Promise.resolve({data:bankPacket(),error:null}));
  const view=render(<FnbPendingAmendmentDialog {...props()}/>);fireEvent.change(await screen.findByLabelText('Số lượng món 1: TEST old'),{target:{value:'2'}});fireEvent.click(screen.getByRole('button',{name:'Xem báo giá sửa'}));await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));
  view.rerender(<FnbPendingAmendmentDialog {...props()} accessToken="TEST_NEW_SESSION"/>);await act(async()=>finish({data:bankPreview(),error:null}));
  expect(screen.queryByText('Báo giá sửa đã xác minh')).toBeNull();expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();expect(f.submit).not.toHaveBeenCalled();
 });
 it('requires a server editable quote before saving and binds the captured bearer',async()=>{
  let resolve!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));render(<FnbPendingAmendmentDialog {...props()}/>);
  expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();await act(async()=>resolve({data:packet(),error:null}));
  await screen.findByLabelText('Số lượng món 1: TEST old');expect(f.header).toHaveBeenCalledWith('Authorization','Bearer TEST_CAPTURED');
  expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();
 });
 it('submits only original order/hash/revision and changed quantities/menu IDs',async()=>{
  render(<FnbPendingAmendmentDialog {...props()}/>);const quantity=await screen.findByLabelText('Số lượng món 1: TEST old');
  fireEvent.change(quantity,{target:{value:'1'}});fireEvent.change(screen.getByLabelText('Món cần thêm'),{target:{value:id(6)}});fireEvent.click(screen.getByRole('button',{name:'Thêm món'}));
  fireEvent.click(screen.getByRole('button',{name:'Lưu sửa món'}));expect(f.submit).toHaveBeenCalledWith({orderId:id(3),quoteHash:'a'.repeat(32),expectedRevision:0,lines:[{menu_item_id:id(5),qty:1},{menu_item_id:id(6),qty:1}]});
  expect(f.rpc.mock.calls.map(x=>x[0])).toEqual(['fnb_get_pending_amendment_quote_v1']);expect(screen.getByText(/Sau khi lưu, mở Thu tiền/)).toBeTruthy();
 });
 it('does not silently accept empty or invalid quantities',async()=>{
  render(<FnbPendingAmendmentDialog {...props()}/>);const quantity=await screen.findByLabelText('Số lượng món 1: TEST old');
  for(const value of ['', '0','1.5']){fireEvent.change(quantity,{target:{value}});expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();}
  fireEvent.click(screen.getByRole('button',{name:'Bỏ món 1: TEST old'}));expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();expect(f.submit).not.toHaveBeenCalled();
 });
 it('keeps unknown-outcome recovery available while the edit form is locked',async()=>{
  render(<FnbPendingAmendmentDialog {...props()} locked notice="Chưa đối chiếu biên nhận" recovery={<button>Đối chiếu bản sửa</button>}/>);
  await screen.findByLabelText('Số lượng món 1: TEST old');expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Đối chiếu bản sửa'})).toBeEnabled();expect(screen.getByText('Chưa đối chiếu biên nhận')).toBeTruthy();
 });
 it('denies an obsolete paid or unavailable editable quote without using list snapshots',async()=>{
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'PT409',message:'FNB_AMEND_NOT_EDITABLE'}});render(<FnbPendingAmendmentDialog {...props()}/>);
  await screen.findByRole('alert');expect(screen.queryByLabelText('Số lượng món 1: TEST old')).toBeNull();expect(screen.getByRole('button',{name:'Lưu sửa món'})).toBeDisabled();
  f.rpc.mockResolvedValueOnce({data:packet(),error:null});fireEvent.click(screen.getByRole('button',{name:'Tải lại đơn để sửa'}));await screen.findByLabelText('Số lượng món 1: TEST old');
 });
 it('signals authority denial and ignores a late read after closing the editor',async()=>{
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});const view=render(<FnbPendingAmendmentDialog {...props()}/>);await waitFor(()=>expect(f.denied).toHaveBeenCalledTimes(1));view.unmount();
  let resolve!:(r:unknown)=>void;f.rpc.mockReturnValueOnce(new Promise(r=>resolve=r));const next=render(<FnbPendingAmendmentDialog {...props()}/>);next.unmount();await act(async()=>resolve({data:packet(),error:null}));expect(f.submit).not.toHaveBeenCalled();
 });
});
