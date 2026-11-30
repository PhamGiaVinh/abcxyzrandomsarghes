import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,describe,it,expect,vi} from 'vitest';
const h=vi.hoisted(()=>({rpc:vi.fn(),bindings:[] as Record<string,unknown>[],changed:null as null|(()=>void),removed:vi.fn()}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'37310000-0000-4000-8000-000000000001'},session:null,loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:(_name:string,args:Record<string,unknown>)=>({abortSignal:()=>h.rpc(args)}),
 channel:()=>{const c={on:(_type:string,filter:Record<string,unknown>,fn:()=>void)=>{h.bindings.push(filter);h.changed=fn;return c;},subscribe:()=>c};return c;},removeChannel:h.removed,
}}));
import {FnbSourceAttributionCard} from './FnbSourceAttributionCard';
const club='37310000-0000-4000-8000-000000000002',other='37310000-0000-4000-8000-000000000003';
const from='2026-12-01T00:00:00+07:00',to='2026-12-01T23:59:59.999999+07:00';
const report=(id=club)=>({version:1,club_id:id,from,to,as_of:'2026-12-01T02:00:00+07:00',source_revision:'b'.repeat(32),
 series_source_available:false,has_activity:true,totals:{revenue:0,cogs:0,comp_cogs:30000,contribution:-30000,recognition_count:1,recognized_order_count:1},
 groups:[{source_kind:'unallocated',tournament_id:null,series_id:null,name:'Chưa phân bổ',revenue:0,cogs:0,comp_cogs:30000,contribution:-30000,recognition_count:1,recognized_order_count:1}],
 unallocated_reasons:[{reason:'no_canonical_reference',orders:1}]});
const view=(id=club)=>{const qc=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});return{qc,...render(<QueryClientProvider client={qc}><FnbSourceAttributionCard clubId={id} from={from} to={to}/></QueryClientProvider>)};};
afterEach(()=>{cleanup();h.rpc.mockReset();h.bindings=[];h.changed=null;vi.clearAllMocks();});
describe('frozen FNB source consumer',()=>{
 it('subscribes to the published order lifecycle without an unpublished audit-table binding',async()=>{
  h.rpc.mockResolvedValue({data:report(),error:null});view();await screen.findByText('Chưa phân bổ');
  expect(h.bindings).toEqual([{event:'*',schema:'public',table:'fnb_orders',filter:`club_id=eq.${club}`}]);
 });
 it('shows net-zero activity and gift expense as unallocated instead of no activity',async()=>{
  h.rpc.mockResolvedValue({data:report(),error:null});view();await screen.findByText('Chưa phân bổ');
  expect(screen.getByText(/Doanh thu ròng bằng 0/)).toBeVisible();expect(screen.queryByText('Không phát sinh trong kỳ.')).toBeNull();
  expect(screen.getByLabelText('F&B theo nguồn giải')).toHaveAttribute('data-source-revision','b'.repeat(32));
 });
 it('hides a failed verification rather than rendering zero and retries explicitly',async()=>{
  h.rpc.mockResolvedValueOnce({data:null,error:{message:'offline'}}).mockResolvedValue({data:report(),error:null});view();
  await screen.findByRole('alert');expect(screen.queryByText('Không phát sinh trong kỳ.')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Tải lại phân bổ F&B'}));await screen.findByText('Chưa phân bổ');
 });
 it('cancels a pre-notification read and refreshes from the committed event',async()=>{
  let reply!:(v:unknown)=>void;h.rpc.mockReturnValueOnce(new Promise(resolve=>{reply=resolve;})).mockResolvedValue({data:report(),error:null});view();
  await waitFor(()=>expect(h.rpc).toHaveBeenCalledOnce());await act(async()=>{h.changed?.();});
  await screen.findByText('Chưa phân bổ');expect(h.rpc).toHaveBeenCalledTimes(2);
  await act(async()=>reply({data:report(other),error:null}));expect(screen.queryByRole('alert')).toBeNull();
 });
 it('hides previously verified money when a later read is denied',async()=>{
  h.rpc.mockResolvedValueOnce({data:report(),error:null}).mockResolvedValue({data:null,error:{message:'Forbidden'}});
  view();await screen.findByText('Chưa phân bổ');
  await act(async()=>{h.changed?.();});await screen.findByRole('alert');
  expect(screen.queryByText('Chưa phân bổ')).toBeNull();
  expect(screen.getByLabelText('F&B theo nguồn giải')).not.toHaveAttribute('data-source-revision');
 });
 it('does not carry a late reply across a club switch',async()=>{
  let reply!:(v:unknown)=>void;
  h.rpc.mockReturnValueOnce(new Promise(resolve=>{reply=resolve;})).mockResolvedValue({data:report(other),error:null});
  const v=view();await waitFor(()=>expect(h.rpc).toHaveBeenCalledOnce());
  v.rerender(<QueryClientProvider client={v.qc}><FnbSourceAttributionCard clubId={other} from={from} to={to}/></QueryClientProvider>);
  await screen.findByText('Chưa phân bổ');expect(h.rpc.mock.calls.at(-1)?.[0].p_club_id).toBe(other);
  await act(async()=>reply({data:report(),error:null}));
  expect(v.qc.getQueryCache().findAll({queryKey:['fnb','sourceAttribution',other]}).at(-1)?.state.data).toMatchObject({club_id:other});
  expect(screen.queryByRole('alert')).toBeNull();
 });
});
