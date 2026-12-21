import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>mock}));
import CashierIntentWorkbench from './CashierIntentWorkbench';
const club='11111111-1111-4111-8111-111111111111',tour='22222222-2222-4222-8222-222222222222';
const receipt={ok:true,workflow:'v04_funding_v2',intent_id:'33333333-3333-4333-8333-333333333333',club_id:club,tournament_id:tour,player_id:'44444444-4444-4444-8444-444444444444',
 reference_code:'VINQ123456789ABC',quote_hash:'a'.repeat(32),quote:{version:'v04-quote-v1',buy_in:500000,rake:50000,service_fee:10000,platform_fee:0,maximum_total:560000,discounted_total:510000},
 status:'funding',expires_at:'2099-01-01T00:00:00Z',accepted:true,received:100000,applied:0,unallocated:100000,returned_unallocated_amount:0,net_received:100000,
 registration_id:null,registration_status:null,free_rake_awarded:false,refund_status:null,refunded_amount:0,net_applied:0,admission_state:'not_committed'};
const result={ok:true,workflow:'v04_intent_worklist_v2',club_id:club,tournament_id:tour,updated_at:'2026-12-07T00:00:00Z',enabled:true,page:0,limit:50,
 counts:{active:1,committed:0,cancelled:0,total:1},rows:[{player_name:'TEST customer',phone:null,member_card_id:'TEST_CARD',created_at:'2026-12-07T00:00:00Z',receipt}]};
const response=(data:unknown)=>Object.assign(Promise.resolve({data,error:null}),{abortSignal:()=>response(data)});
beforeEach(()=>{vi.clearAllMocks();mock.rpc.mockImplementation(()=>response(result));});
it('stops on the last full page of the selected bucket and keeps other buckets reachable',async()=>{
 const counts={active:100,committed:0,cancelled:1,total:101};
 mock.rpc.mockImplementation((_,{p_page})=>response({...result,counts,page:p_page,
  rows:Array.from({length:50},(_,i)=>({...result.rows[0],receipt:{...receipt,
   intent_id:receipt.intent_id.slice(0,-3)+String(p_page*50+i).padStart(3,'0')}}))}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Hàng chờ đăng ký'}));
 const next=()=>screen.getByRole('button',{name:'Trang sau báo giá'});
 await screen.findByText('Trang 1');
 fireEvent.click(next());
 await screen.findByText('Trang 2');
 expect(next()).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Tất cả · 101'}));
 await screen.findByText('Trang 1');
 fireEvent.click(next());
 await screen.findByText('Trang 2');
 expect(next()).toBeEnabled();
});

it.each([true,false])('warns at server expiry before or after acceptance (%s)',async accepted=>{
 const expired={...receipt,accepted,expires_at:'2099-01-01T00:00:00Z'};
 mock.rpc.mockImplementation(()=>response({...result,updated_at:expired.expires_at,
  rows:[{...result.rows[0],receipt:expired}]}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Hàng chờ đăng ký'}));
 const row=(await screen.findByText(receipt.reference_code)).closest('article');
 expect(row).toHaveTextContent('Báo giá đã hết hạn');
 expect(row).toHaveTextContent('đối soát');
});
it.each([true,false])('shows the server waiver only for a committed registration (%s)',async awarded=>{
 const paid=awarded?510000:560000;
 const committed={...receipt,status:'committed',admission_state:'committed',registration_id:tour,
  registration_status:'paid_waiting_seat',free_rake_awarded:awarded,received:paid,applied:paid,net_received:paid,net_applied:paid,unallocated:0};
 const refunded={...committed,registration_status:'cancelled',refund_status:'paid',refunded_amount:paid,net_applied:0,net_received:0};
 mock.rpc.mockImplementation((_,{p_bucket})=>response(p_bucket==='active'?result:{...result,
  counts:{active:0,committed:2,cancelled:0,total:2},rows:[{...result.rows[0],receipt:committed},
   {...result.rows[0],receipt:{...refunded,intent_id:club,reference_code:'VINQ123456789ABD'}}]}));
 render(<CashierIntentWorkbench clubId={club} tournamentId={tour}/>);
 fireEvent.click(screen.getByRole('button',{name:'Hàng chờ đăng ký'}));
 await screen.findByText(receipt.reference_code);
 expect(screen.queryByText('Miễn rake')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/Đã tạo buy-in/}));
 const label=await screen.findByText('Miễn rake');
 expect(label.closest('article')).toHaveTextContent(receipt.reference_code);
 expect(label.nextElementSibling).toHaveTextContent(awarded?'Đã áp dụng':'Không áp dụng');
 expect(screen.getByText('VINQ123456789ABD').closest('article')).not.toHaveTextContent('Miễn rake');
});
