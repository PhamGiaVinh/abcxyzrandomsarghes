import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),header:vi.fn(),success:vi.fn(),error:vi.fn(),invalidate:vi.fn(),source:'counter',method:'cash',tableName:'',seat:null as number|null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{
 const promise=Promise.resolve().then(()=>f.rpc(...args));return Object.assign(promise,{setHeader:(...h:unknown[])=>{f.header(...h);return promise;}});
}}}));
vi.mock('sonner',()=>({toast:{success:f.success,error:f.error}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@tanstack/react-query',()=>({useQueryClient:()=>({invalidateQueries:f.invalidate})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{fnbModule:true,fnbCounter:true}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'00000000-0000-4000-8000-000000000003'},session:{access_token:'TEST-amend-token'},loading:false})}));
vi.mock('@/hooks/useOperationalCapabilities',()=>({useOperationalCapabilities:()=>({allows:()=>true,hasFacet:()=>true,loading:false})}));
vi.mock('@/hooks/useFnbClubs',()=>({useFnbClubs:()=>({clubs:[{id:'00000000-0000-4000-8000-000000000002',name:'TEST CLB'}]})}));
vi.mock('@/hooks/useFnbCreateIntent',()=>({useFnbCreateIntent:()=>({busy:false,pending:null,blocked:false})}));
vi.mock('@/hooks/useFnbOrders',()=>({useFnbOrders:(_club:string,status:string[])=>({data:status[0]==='pending'?[{
 id:'00000000-0000-4000-8000-000000000001',club_id:_club,status:'pending',source:f.source,payment_method:f.method,orderSession:f.tableName?{table_id:'table-a',table_name:f.tableName}:undefined,table_ref:f.source==='table'?'table-a':null,guest_seat:f.seat,customer_name:'TEST khách',subtotal_vnd:100000,items:[],
}]:[],isLoading:false})}));
vi.mock('@/hooks/useFnbMenu',()=>({useFnbMenu:()=>({data:{items:[]}})}));
vi.mock('@/hooks/useFnbLinkTargets',()=>({useFnbLinkTargets:()=>({data:f.tableName?{tables:[{id:'table-a',table_name:f.tableName}],players:[]}:undefined})}));
vi.mock('@/components/fnb/OrderEntryPanel',()=>({OrderEntryPanel:()=>null}));
vi.mock('@/components/fnb/ShiftReconciliationPanel',()=>({ShiftReconciliationPanel:()=>null}));
vi.mock('@/components/ui/tabs',()=>({Tabs:({children}:any)=><div>{children}</div>,TabsList:({children}:any)=><div>{children}</div>,
 TabsTrigger:({children}:any)=><span>{children}</span>,TabsContent:({children}:any)=><div>{children}</div>}));
import FnbCounter from './FnbCounter';
import {persistFnbPendingAmendmentIntent,readFnbPendingAmendmentJournal} from '@/lib/fnbPendingAmendmentIntent';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const backend='http://127.0.0.1:5620',original={actorId:id(3),clubId:id(2),backend,requestId:id(9),orderId:id(1),quoteHash:'a'.repeat(32),expectedRevision:0,lines:[{menu_item_id:id(6),qty:1}]};
const quote=(qty=2)=>({order_id:id(1),club_id:id(2),actor_id:id(3),session_id:id(4),quote_hash:(qty===2?'a':'b').repeat(32),
 status:'pending',paid_at:null,source:'counter',payment_method:'cash',is_comp:false,table_label:null,customer_name:'TEST khách',table_ref:null,player_ref:null,
 subtotal_vnd:50000*qty,items:[{id:id(5),menu_item_id:id(6),name_snapshot:'TEST món',qty,unit_price_snapshot:50000}]});
const receipt=(a:any)=>({status:'applied',actor_id:id(3),club_id:id(2),order_id:a.p_order_id,request_id:a.p_request_id,
 intent:{order_id:a.p_order_id,quote_hash:a.p_quote_hash,expected_revision:a.p_expected_revision,lines:a.p_lines},
 amendment_revision:1,event_id:id(8),code:null,before_subtotal_vnd:100000,after_subtotal_vnd:50000,before_lines:quote().items,after_lines:quote(1).items});
const args=()=>({p_order_id:id(1),p_request_id:id(9),p_quote_hash:original.quoteHash,p_expected_revision:0,p_lines:original.lines});
const pay=()=>screen.getByRole('button',{name:'Thu tiền'});
describe('counter same-order amendment handoff',()=>{
 it.each([
  ['Bàn 12',3,'Bàn 12 · Ghế 3 · TEST khách'],
  ['',3,'Bàn chưa xác định · Ghế 3 · TEST khách'],
  ['',null,'Bàn chưa xác định · TEST khách'],
  ['Bàn 12',null,'Bàn 12 · TEST khách'],
 ] as const)('identifies the table handoff with name "%s" and seat %s',async(name,seat,label)=>{
  f.source='table';f.method='bank_transfer';f.seat=seat;f.tableName=name;render(<FnbCounter/>);
  expect(await screen.findByText(label)).toBeVisible();
  expect(screen.queryByText(/Khách lẻ/)).toBeNull();
 });
 it('keeps the walk-in label for a counter order',async()=>{
  render(<FnbCounter/>);
  expect(await screen.findByText('Khách lẻ · TEST khách')).toBeVisible();
 });
 it('offers guest bank amendment without a cash-collection button',async()=>{
  f.source='table';f.method='bank_transfer';render(<FnbCounter/>);
  expect(await screen.findByRole('button',{name:'Sửa món'})).toBeEnabled();expect(screen.queryByRole('button',{name:'Thu tiền'})).toBeNull();expect(f.rpc).not.toHaveBeenCalled();
 });
 beforeEach(()=>{localStorage.clear();vi.clearAllMocks();vi.stubEnv('VITE_SUPABASE_URL',backend);f.source='counter';f.method='cash';f.tableName='';f.seat=null;f.invalidate.mockResolvedValue(undefined);
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:vi.fn(async(_key:string,work:()=>unknown)=>work())}});
  let saved:unknown=null;
  f.rpc.mockImplementation(async(name:string,a:any)=>{
   if(name==='fnb_get_pending_amendment_quote_v1')return{data:{quote:quote(),amendment_revision:0},error:null};
   if(name==='fnb_amend_pending_order_v1'){expect(readFnbPendingAmendmentJournal(localStorage,id(3),id(2),backend)?.state).toBe('pending');saved=receipt(a);return{data:saved,error:null};}
   if(name==='fnb_get_pending_amendment_receipt_v1')return{data:saved,error:null};
   if(name==='fnb_get_payment_quote_v1')return{data:quote(1),error:null};
   return{data:{status:'ok',order_id:id(1),quote_hash:'b'.repeat(32),subtotal_vnd:50000,idempotent:false},error:null};
  });
 });
 it('edits the original order then requires a fresh quote and explicit payment confirmation',async()=>{
  render(<FnbCounter/>);fireEvent.click(await screen.findByRole('button',{name:'Sửa món'}));
  const qty=await screen.findByRole('spinbutton');fireEvent.change(qty,{target:{value:'1'}});fireEvent.click(screen.getByRole('button',{name:'Lưu sửa món'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['fnb_get_pending_amendment_quote_v1','fnb_amend_pending_order_v1','fnb_get_pending_amendment_receipt_v1']);
  expect(f.rpc.mock.calls[1][1]).toMatchObject({p_order_id:id(1),p_quote_hash:'a'.repeat(32),p_expected_revision:0,p_lines:[{menu_item_id:id(6),qty:1}]});
  fireEvent.click(pay());await screen.findByText('TEST món');const dialog=screen.getByRole('dialog');expect(dialog.textContent).toContain('50.000');
  expect(f.rpc.mock.calls.some(c=>c[0]==='fnb_mark_quote_paid_v1')).toBe(false);fireEvent.click(within(dialog).getByRole('button',{name:'Thu tiền'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(f.rpc).toHaveBeenLastCalledWith('fnb_mark_quote_paid_v1',{p_order_id:id(1),p_quote_hash:'b'.repeat(32)});
 });
 it('retains unknown outcome, blocks same-order payment and recovers after remount using only GET',async()=>{
  f.rpc.mockImplementation(async(name:string)=>name==='fnb_get_pending_amendment_quote_v1'?{data:{quote:quote(),amendment_revision:0},error:null}:{data:null,error:{message:'unavailable'}});
  const view=render(<FnbCounter/>);fireEvent.click(await screen.findByRole('button',{name:'Sửa món'}));fireEvent.change(await screen.findByRole('spinbutton'),{target:{value:'1'}});
  fireEvent.click(screen.getByRole('button',{name:'Lưu sửa món'}));await screen.findByRole('button',{name:'Đối chiếu bản sửa'});
  await waitFor(()=>expect(screen.getByRole('button',{name:'Để sau'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'Để sau'}));expect(pay()).toBeDisabled();
  const saved=readFnbPendingAmendmentJournal(localStorage,id(3),id(2),backend)!;view.unmount();f.rpc.mockClear();render(<FnbCounter/>);
  await screen.findByRole('button',{name:'Đối chiếu bản sửa'});expect(f.rpc).not.toHaveBeenCalled();expect(pay()).toBeDisabled();
  f.rpc.mockResolvedValue({data:receipt({...args(),p_request_id:saved.intent.requestId}),error:null});fireEvent.click(screen.getByRole('button',{name:'Đối chiếu bản sửa'}));
  await waitFor(()=>expect(pay()).toBeEnabled());expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['fnb_get_pending_amendment_receipt_v1']);expect(screen.queryByRole('dialog')).toBeNull();
 });
 it('keeps an unrelated order collectible while another original edit is unresolved',async()=>{
  persistFnbPendingAmendmentIntent(localStorage,{...original,orderId:id(99)});render(<FnbCounter/>);await screen.findByRole('button',{name:'Đối chiếu bản sửa'});expect(pay()).toBeEnabled();
 });
 it.each([['table','cash'],['counter','bank_transfer']])('offers this phase only for counter cash (%s/%s)',async(source,method)=>{
  f.source=source;f.method=method;render(<FnbCounter/>);await act(async()=>{});expect(screen.queryByRole('button',{name:'Sửa món'})).toBeNull();
 });
 it('evicts visible order data if the editor cannot verify current authority',async()=>{
  f.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'FNB_AMEND_FORBIDDEN'}});render(<FnbCounter/>);fireEvent.click(await screen.findByRole('button',{name:'Sửa món'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(screen.queryByText(/TEST khách/)).toBeNull();expect(screen.getByRole('alert')).toHaveTextContent('phiên đăng nhập');
 });
});
