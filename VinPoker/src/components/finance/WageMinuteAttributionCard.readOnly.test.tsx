import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {WageMinuteAttributionCard} from './WageMinuteAttributionCard';
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>({rpc:mock.rpc})}));
const club='20050000-0000-4000-8000-000000000011',from='2026-12-01T00:00:00+07:00',to='2026-12-31T23:59:59.999999+07:00';
const report={version:1,club_id:club,from,to,policy_version:'verified_minutes_v1',revision:1,source_revision:'a'.repeat(32),
 captured_at:'2026-12-01T00:00:00+07:00',source_current:false,source_count:1,
 totals:{source_cost_vnd:500000,allocated_vnd:400000,unallocated_vnd:100000},groups:[
 {tournament_id:'26f031ed-f0f1-4c53-bf21-f29c76ce6ab2',name:'Tour A',amount_vnd:300000,verified_minutes:60},
 {tournament_id:null,name:'Chưa phân bổ',amount_vnd:100000,verified_minutes:20},
 {tournament_id:'68208e1f-cec7-4845-b657-562b5de996f8',name:'Tour B',amount_vnd:100000,verified_minutes:20}]};
let client:QueryClient;
beforeEach(()=>{mock.rpc.mockReset();client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});mock.rpc.mockReturnValue({abortSignal:()=>Promise.resolve({data:report,error:null})});});
afterEach(()=>{cleanup();client.clear();});
const card=(actorId='owner')=><QueryClientProvider client={client}><WageMinuteAttributionCard clubId={club} from={from} to={to} actorId={actorId} epoch={1}/></QueryClientProvider>;
it('reads the saved stale report without offering any capture or financial write',async()=>{
 render(card());await screen.findByText('300.000 ₫');
 expect(screen.getByText(/Nguồn đã thay đổi/)).toBeVisible();
 expect(screen.queryByRole('button',{name:/Xác minh bản mới|Xác minh phân bổ/})).toBeNull();
 expect(screen.getByRole('button',{name:'Đọc lại phân bổ'})).toBeVisible();
 expect(mock.rpc.mock.calls.every(([name])=>name==='finance_get_wage_allocation_v1')).toBe(true);
});
it('hides previously read amounts when permission is revoked',async()=>{
 mock.rpc.mockReturnValueOnce({abortSignal:()=>Promise.resolve({data:{...report,source_current:true},error:null})});
 render(card());await screen.findByText('300.000 ₫');
 mock.rpc.mockReturnValue({abortSignal:()=>Promise.resolve({data:null,error:{code:'42501'}})});
 fireEvent.click(screen.getByRole('button',{name:'Đọc lại phân bổ'}));
 await screen.findByText(/Chưa xác minh được phân bổ/);expect(screen.queryByText('300.000 ₫')).toBeNull();
});
it('retires the prior actor values and refuses a mismatched response',async()=>{
 const view=render(card());await screen.findByText('300.000 ₫');let resolve!:(r:unknown)=>void;
 mock.rpc.mockReturnValue({abortSignal:()=>new Promise(r=>{resolve=r;})});view.rerender(card('another-actor'));
 await waitFor(()=>expect(resolve).toBeTypeOf('function'));expect(screen.queryByText('300.000 ₫')).toBeNull();
 resolve({data:{...report,club_id:'20050000-0000-4000-8000-000000000099'},error:null});
 await screen.findByText(/Chưa xác minh được phân bổ/);expect(screen.queryByText('300.000 ₫')).toBeNull();
});
it('labels a stale empty snapshot as historical until the server verifies a newer revision',async()=>{
 const empty={...report,source_count:0,groups:[],totals:{source_cost_vnd:0,allocated_vnd:0,unallocated_vnd:0}};
 mock.rpc.mockReturnValueOnce({abortSignal:()=>Promise.resolve({data:empty,error:null})});
 render(card());
 await screen.findByRole('alert');
 expect(screen.queryByText('Không có chi phí đã ghi nhận trong kỳ.')).toBeNull();
 expect(screen.getByText(/Chi phí nguồn của bản đã lưu/)).toBeVisible();
 mock.rpc.mockReturnValue({abortSignal:()=>Promise.resolve({data:{...report,source_current:true,revision:2},error:null})});
 fireEvent.click(screen.getByRole('button',{name:'Đọc lại phân bổ'}));
 await screen.findByText('300.000 ₫');
 expect(screen.queryByRole('alert')).toBeNull();
 expect(screen.queryByText(/Chi phí nguồn của bản đã lưu/)).toBeNull();
});
