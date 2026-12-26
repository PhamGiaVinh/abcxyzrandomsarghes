import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import BankFundingPanel from './BankFundingPanel';
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>{const client={rpc:mock.rpc};return {useSupabaseClient:()=>client};});
const club='e1120000-0000-4000-8000-000000000001',tour='e1120000-0000-4000-8000-000000000002',intent='e1120000-0000-4000-8000-000000000003',bank='e1120000-0000-4000-8000-000000000004';
const row={bank_transaction_id:bank,provider_txn_id:'TEST-PROVIDER-100',amount:100000,account_last4:'2001',content:'TEST incoming no reference',txn_ref:null,occurred_at:null,api_verified_at:'2026-12-07T17:00:00Z'};
const list={ok:true,workflow:'v04_bank_candidates_v2',intent_id:intent,club_id:club,tournament_id:tour,enabled:true,updated_at:'2026-12-07T17:00:00Z',query:'',page:0,limit:20,total:1,rows:[row]};
const response=(data:unknown,error:unknown=null)=>{const p=Promise.resolve({data,error});return Object.assign(p,{abortSignal:()=>p});};
beforeEach(()=>{mock.rpc.mockImplementation(()=>response(list));});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.useRealTimers();});
async function select(){fireEvent.click(screen.getByRole('button',{name:'Ghép khoản ngân hàng vào báo giá'}));fireEvent.click(await screen.findByRole('button',{name:'Chọn khoản TEST-PROVIDER-100'}));}
function review(){fireEvent.change(screen.getByRole('textbox',{name:'Lý do ghép khoản'}),{target:{value:'TEST customer identifies incoming payment'}});fireEvent.change(screen.getByRole('textbox',{name:'Chứng từ đối chiếu'}),{target:{value:'TEST provider record independently checked'}});fireEvent.click(screen.getByRole('checkbox'));}
it('submits the selected original amount and bank identity exactly once with reviewed evidence',async()=>{
 let finish!:()=>void;const record=vi.fn(()=>new Promise<void>(r=>{finish=r;}));
 render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={record}/>);await select();review();
 const submit=screen.getByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'});fireEvent.click(submit);fireEvent.click(submit);
 expect(record).toHaveBeenCalledExactlyOnceWith(intent,100000,{bank_transaction_id:bank,reason:'TEST customer identifies incoming payment',evidence:'TEST provider record independently checked'});
 expect(screen.queryByRole('spinbutton')).toBeNull();await act(async()=>finish());
});
it('rejects a response for another intent rather than rendering actionable bank data',async()=>{
 mock.rpc.mockImplementation(()=>response({...list,intent_id:crypto.randomUUID()}));render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={vi.fn()}/>);
 fireEvent.click(screen.getByRole('button',{name:'Ghép khoản ngân hàng vào báo giá'}));await screen.findByRole('alert');expect(screen.queryByRole('button',{name:'Chọn khoản TEST-PROVIDER-100'})).toBeNull();
});
it('removes a selected candidate on failed refresh and never uses stale money',async()=>{
 render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={vi.fn()}/>);await select();review();
 mock.rpc.mockImplementation(()=>response(null,{message:'offline'}));fireEvent.click(screen.getByRole('button',{name:'Làm mới khoản ngân hàng'}));await screen.findByRole('alert');
 expect(screen.queryByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'})).toBeNull();
});
it('permits scoped read while intake is off but cannot record a candidate',async()=>{
 mock.rpc.mockImplementation(()=>response({...list,enabled:false}));const record=vi.fn();render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={record}/>);
 await select();review();expect(screen.getByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'})).toBeDisabled();expect(record).not.toHaveBeenCalled();
});
it('does not render a late response after switching to another intent',async()=>{
 let finish!:(value:unknown)=>void;const p=new Promise(r=>{finish=r;});mock.rpc.mockReturnValue(Object.assign(p,{abortSignal:()=>p}));
 const view=render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={vi.fn()}/>);fireEvent.click(screen.getByRole('button',{name:'Ghép khoản ngân hàng vào báo giá'}));await waitFor(()=>expect(mock.rpc).toHaveBeenCalledOnce());
 view.rerender(<BankFundingPanel clubId={club} tournamentId={tour} intentId={crypto.randomUUID()} enabled record={vi.fn()}/>);await act(async()=>finish({data:list,error:null}));
 expect(screen.queryByRole('button',{name:'Chọn khoản TEST-PROVIDER-100'})).toBeNull();
});
it('preserves review for an unchanged automatic read but clears selection when the original amount changes',async()=>{
 render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={vi.fn()}/>);
 vi.useFakeTimers({toFake:['setInterval','clearInterval']});await select();review();
 await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});expect(screen.getByRole('checkbox')).toBeChecked();
 mock.rpc.mockImplementation(()=>response({...list,rows:[{...row,amount:110000}]}));
 await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});expect(screen.queryByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'})).toBeNull();
});
it('keeps a rejected readiness race visible across a successful list refresh',async()=>{
 render(<BankFundingPanel clubId={club} tournamentId={tour} intentId={intent} enabled record={async()=>{throw Error('bank_funding_unavailable');}}/>);
 await select();review();fireEvent.click(screen.getByRole('button',{name:'Ghi nhận khoản ngân hàng đã chọn'}));
 expect(await screen.findByText('Chưa thể ghi nhận lệnh ghép. Đọc lại trạng thái quầy và lệnh đang chờ trước khi thao tác tiếp.')).toBeVisible();
 await waitFor(()=>expect(mock.rpc.mock.calls.length).toBeGreaterThan(1));expect(screen.getByRole('alert')).toBeVisible();
});
