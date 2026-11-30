import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,describe,it,expect,vi} from 'vitest';
const h=vi.hoisted(()=>({read:vi.fn(),capture:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>({
 rpc:(name:string,args:Record<string,unknown>)=>{const p=(name==='finance_get_wage_allocation_v1'?h.read:h.capture)(args);return Object.assign(p,{abortSignal:()=>p});},
})}));
import {WageMinuteAttributionCard} from './WageMinuteAttributionCard';
const club='37410000-0000-4000-8000-000000000011',actor='37410000-0000-4000-8000-000000000001';
const from='2026-12-01T00:00:00+07:00',to='2026-12-01T23:59:59.999999+07:00';
const report=(clubId=club)=>({version:1,club_id:clubId,from,to,policy_version:'verified_minutes_v1',revision:1,source_revision:'a'.repeat(32),
 captured_at:'2026-12-01T04:00:00+07:00',source_current:true,source_count:1,
 totals:{source_cost_vnd:500000,allocated_vnd:400000,unallocated_vnd:100000},groups:[
 {tournament_id:'37410000-0000-4000-8000-000000000101',name:'Giải A',amount_vnd:300000,verified_minutes:60},
 {tournament_id:'37410000-0000-4000-8000-000000000102',name:'Giải B',amount_vnd:100000,verified_minutes:20},
 {tournament_id:null,name:'Chưa phân bổ',amount_vnd:100000,verified_minutes:20}]});
const props={clubId:club,from,to,actorId:actor,epoch:1};
const clients:QueryClient[]=[];
function view(canCapture=true){const qc=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});clients.push(qc);return{qc,...render(<QueryClientProvider client={qc}><WageMinuteAttributionCard {...props} canCapture={canCapture}/></QueryClientProvider>)};}
afterEach(()=>{cleanup();for(const c of clients.splice(0))c.clear();vi.resetAllMocks();});
describe('wage allocation operator card',()=>{
 it('keeps the accountant view read-only when a snapshot is missing or stale',async()=>{
  h.read.mockResolvedValue({data:null,error:null});const v=view(false);
  await screen.findByRole('button',{name:'Đọc lại phân bổ'});
  expect(screen.queryByRole('button',{name:'Xác minh phân bổ'})).toBeNull();v.unmount();
  h.read.mockResolvedValue({data:{...report(),source_current:false},error:null});view(false);
  await screen.findByText('Giải A');expect(screen.queryByRole('button',{name:'Xác minh bản mới'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Đọc lại phân bổ'}));
  expect(h.capture).not.toHaveBeenCalled();
 });
 it('renders the saved allocation and says it does not add another payroll cost',async()=>{
  h.read.mockResolvedValue({data:report(),error:null});view();await screen.findByText('Giải A');
  expect(screen.getByLabelText('Phân bổ chi phí nhân sự')).toHaveAttribute('data-wage-revision','1');
  expect(screen.getByText(/không cộng thêm/i)).toBeVisible();expect(screen.getByText('Giải A').parentElement).toHaveTextContent('300.000');
  expect(screen.getByText('Chưa phân bổ').parentElement).toHaveTextContent('100.000');
 });
 it('does not turn missing snapshots or denied reads into no activity',async()=>{
  h.read.mockResolvedValue({data:null,error:null});const v=view();await screen.findByRole('button',{name:'Xác minh phân bổ'});
  expect(screen.queryByText(/Không phát sinh/)).toBeNull();v.unmount();
  h.read.mockResolvedValue({data:null,error:{code:'42501'}});view();await screen.findByRole('alert');
  expect(screen.queryByText('Giải A')).toBeNull();expect(screen.queryByText(/Không phát sinh/)).toBeNull();
 });
 it('keeps the same UUID and expected revision after an unknown response',async()=>{
  h.read.mockResolvedValue({data:null,error:null});
  h.capture.mockResolvedValueOnce({data:null,error:{message:'network response lost'}}).mockResolvedValue({data:report(),error:null});
  view();fireEvent.click(await screen.findByRole('button',{name:'Xác minh phân bổ'}));
  await screen.findByRole('button',{name:'Kiểm tra lại yêu cầu'});h.read.mockResolvedValue({data:report(),error:null});
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra lại yêu cầu'}));await screen.findByText('Giải A');
  expect(h.capture).toHaveBeenCalledTimes(2);expect(h.capture.mock.calls[0][0]).toEqual(h.capture.mock.calls[1][0]);
  expect(h.capture.mock.calls[0][0]).toMatchObject({p_club_id:club,p_from:from,p_to:to,p_expected_revision:0});
  expect(Object.keys(h.capture.mock.calls[0][0]).sort()).toEqual(['p_club_id','p_expected_revision','p_from','p_request_id','p_to']);
 });
 it('labels stale source and retains historical revision for explicit re-verification',async()=>{
  h.read.mockResolvedValue({data:{...report(),source_current:false},error:null});view();
  await screen.findByText(/Nguồn đã thay đổi/);expect(screen.getByText('Giải A')).toBeVisible();
  expect(screen.getByRole('button',{name:'Xác minh bản mới'})).toBeVisible();
 });
 it('hides saved money after authority is revoked on an open card',async()=>{
  h.read.mockResolvedValueOnce({data:report(),error:null}).mockResolvedValue({data:null,error:{code:'42501'}});
  view();await screen.findByText('Giải A');fireEvent.click(screen.getByRole('button',{name:'Đọc lại phân bổ'}));
  await screen.findByRole('alert');expect(screen.queryByText('Giải A')).toBeNull();
  expect(screen.getByLabelText('Phân bổ chi phí nhân sự')).not.toHaveAttribute('data-wage-revision');
 });
 it('does not render a late reply across actor/club scope',async()=>{
  let reply!:(v:unknown)=>void;h.read.mockReturnValueOnce(new Promise(r=>{reply=r;})).mockResolvedValue({data:null,error:{code:'42501'}});
  const v=view();await waitFor(()=>expect(h.read).toHaveBeenCalledOnce());
  v.rerender(<QueryClientProvider client={v.qc}><WageMinuteAttributionCard {...props} actorId='37410000-0000-4000-8000-000000000002' clubId='37410000-0000-4000-8000-000000000012'/></QueryClientProvider>);
  await screen.findByRole('alert');await act(async()=>reply({data:report(),error:null}));
  expect(screen.queryByText('Giải A')).toBeNull();expect(h.read.mock.calls.at(-1)?.[0].p_club_id).toBe('37410000-0000-4000-8000-000000000012');
 });
});
