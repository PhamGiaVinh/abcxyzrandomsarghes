import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({rpc:vi.fn(),session:vi.fn(),signals:[] as AbortSignal[]}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getSession:h.session},rpc:(...args:unknown[])=>{
 const result=h.rpc(...args);return Object.assign(result,{abortSignal:(signal:AbortSignal)=>{h.signals.push(signal);return result;}});
}}}));
import {usePayrollClubAuthority,canReadPayrollClub,readPayrollClubAuthority} from './usePayrollClubAuthority';
const a='17420000-0000-4000-8000-000000000011',b='17420000-0000-4000-8000-000000000012';
const row=(club_id:string,flags:Record<string,boolean>)=>({club_id,can_owner:false,can_floor:false,can_cashier:false,can_tracker:false,can_dealer_control:false,can_accountant:false,can_chip_master:false,can_marketer:false,can_fnb_cashier:false,can_fnb_server:false,can_fnb_kitchen:false,...flags});
const roles=(rows:ReturnType<typeof row>[],admin=false)=>h.rpc.mockImplementation(async(name:string)=>({data:name==='get_my_ops_global_capability'?[{is_super_admin:admin}]:rows,error:null}));
describe('current payroll club authority',()=>{
 afterEach(()=>{cleanup();vi.useRealTimers();});
 beforeEach(()=>{h.rpc.mockReset();h.session.mockReset();h.signals=[];roles([row(a,{can_owner:true}),row(b,{can_accountant:true})]);});
 it('rejects a transport session replacement even when the old role response permits the club',async()=>{
  h.session.mockResolvedValueOnce({data:{session:{user:{id:'actor'},access_token:'TEST first'}},error:null});
  h.session.mockResolvedValueOnce({data:{session:{user:{id:'other'},access_token:'TEST next'}},error:null});
  await expect(readPayrollClubAuthority(new AbortController(),{actorId:'actor',accessToken:'TEST first'})).rejects.toThrow();
 });
 it('keeps club ownership and accountant scope distinct and rejects Dealer Control alone',async()=>{
  roles([row(a,{can_dealer_control:true}),row(b,{can_cashier:true})]);const result=await readPayrollClubAuthority();
  expect(canReadPayrollClub(result,a)).toBe(false);expect(canReadPayrollClub(result,b)).toBe(true);
 });
 it('refreshes an open view, preserves unchanged authority and retires only revoked A',async()=>{
  vi.useFakeTimers();const {result}=renderHook(()=>usePayrollClubAuthority('actor',1,true));await act(async()=>{});
  const before=result.current.authority;await act(async()=>vi.advanceTimersByTimeAsync(2000));expect(result.current.authority).toBe(before);
  roles([row(a,{can_cashier:true}),row(b,{can_accountant:true})]);await act(async()=>vi.advanceTimersByTimeAsync(2000));
  expect(result.current.authority?.scope.find(r=>r.club_id===a)?.can_owner).toBe(false);
  roles([row(b,{can_accountant:true})]);await act(async()=>vi.advanceTimersByTimeAsync(2000));
  expect(canReadPayrollClub(result.current.authority!,a)).toBe(false);expect(canReadPayrollClub(result.current.authority!,b)).toBe(true);
 });
 it('fences a late role result after an actor/session replacement on its first render',async()=>{
  let actor='first',epoch=1;const {result,rerender}=renderHook(()=>usePayrollClubAuthority(actor,epoch,true));
  await waitFor(()=>expect(result.current.authority).not.toBeNull());h.rpc.mockImplementation(()=>new Promise(()=>{}));actor='second';rerender();expect(result.current.authority).toBeNull();epoch=2;rerender();expect(result.current.authority).toBeNull();
 });
 it('does not overlap a hung poll, aborts at deadline, fails closed and permits retry',async()=>{
  vi.useFakeTimers();h.rpc.mockImplementation(()=>new Promise(()=>{}));const {result}=renderHook(()=>usePayrollClubAuthority('actor',1,true));
  await act(async()=>vi.advanceTimersByTimeAsync(6000));expect(h.rpc).toHaveBeenCalledTimes(2);
  await act(async()=>vi.advanceTimersByTimeAsync(4001));expect(result.current.authority).toBeNull();expect(result.current.error).not.toBeNull();expect(h.signals.every(s=>s.aborted)).toBe(true);
  roles([row(b,{can_cashier:true})]);await act(async()=>result.current.refresh());expect(result.current.error).toBeNull();expect(canReadPayrollClub(result.current.authority!,b)).toBe(true);
 });
 it('rejects malformed scopes instead of treating them as verified empty grants',async()=>{
  h.rpc.mockResolvedValue({data:[{club_id:a,can_owner:true}],error:null});const {result}=renderHook(()=>usePayrollClubAuthority('actor',1,true));
  await waitFor(()=>expect(result.current.error).not.toBeNull());expect(result.current.authority).toBeNull();
 });
 it('keeps an unassigned verified superadmin usable and removes that authority on refresh',async()=>{
  vi.useFakeTimers();roles([],true);const {result}=renderHook(()=>usePayrollClubAuthority('admin',1,true));await act(async()=>{});expect(canReadPayrollClub(result.current.authority!,a)).toBe(true);
  roles([],false);await act(async()=>vi.advanceTimersByTimeAsync(2000));expect(canReadPayrollClub(result.current.authority!,a)).toBe(false);
 });
});
