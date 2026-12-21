import {act,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
const fixture=vi.hoisted(()=>({
 auth:{user:{id:'owner-a'},session:{access_token:'TEST_SESSION_A'},isAdmin:true,loading:false},
 rpc:vi.fn(),from:vi.fn(),channel:vi.fn(),removeChannel:vi.fn(),subscriptions:[] as any[],
}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>fixture.auth}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:fixture.rpc,from:fixture.from,channel:fixture.channel,removeChannel:fixture.removeChannel}}));
import {useClubFinanceSummary} from './useClubFinanceSummary';

function packet(net=0,q=scope) {
 return {fromDate:q.from,toDate:q.to,clubId:q.clubFilter==='all'?null:q.clubFilter,
  timeZone:'Asia/Ho_Chi_Minh',periodEndExclusive:true,periodFrom:q.from+'T00:00:00+07:00',
  periodTo:new Date(Date.parse(q.to+'T00:00:00+07:00')+86400000).toISOString(),
  revenue:{stakingFees:0,payoutFees:0,rake:0,total:0},
  cost:{payrollNet:0,payrollGross:0,adjustments:0},net,
  statusTotals:{},unpaidTotal:0,reconciledTotal:0,
  aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perPeriod:[],perClub:[],
  clubs:[{id:'club-a',name:'Club TEST'}]};
}
function deferred(){let resolve!:(value:unknown)=>void;const promise=new Promise(resolvePromise=>{resolve=resolvePromise;});return {promise,resolve};}
const scope={from:'2026-10-01',to:'2026-10-14',clubFilter:'all'};
describe('finance read integrity',()=>{
 it('returns only a fresh authorized summary for export and clears it on denial',async()=>{
  fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null})
   .mockResolvedValueOnce({data:packet(19),error:null})
   .mockResolvedValueOnce({data:null,error:{code:'42501',message:'denied'}});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  await act(async()=>expect((await result.current.readForExport())?.summary.net).toBe(19));
  await act(async()=>expect(await result.current.readForExport()).toBeNull());
  expect(result.current.summary).toBeNull();
  expect(result.current.error).toBe('denied');
  unmount();
 });
 it('retires pending reads on a cached finance page and requires fresh permission on restore',async()=>{
  const late=deferred();
  fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null}).mockReturnValueOnce(late.promise)
   .mockResolvedValueOnce({data:null,error:{message:'access revoked'}});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  let pending!:Promise<void>;act(()=>{pending=result.current.reload();});
  const transition=(name:string,persisted=true)=>act(()=>{window.dispatchEvent(Object.assign(new Event(name),{persisted}));});
  transition('pagehide');
  expect(result.current.summary).toBeNull();
  expect(result.current.clubs).toEqual([]);
  await act(async()=>{late.resolve({data:packet(999),error:null});await pending;});
  expect(result.current.summary).toBeNull();
  transition('pageshow',false);
  expect(fixture.rpc).toHaveBeenCalledTimes(2);
  transition('pageshow');
  await waitFor(()=>expect(result.current.error).toBe('access revoked'));
  expect(result.current.summary).toBeNull();
  unmount();transition('pageshow');
  expect(fixture.rpc).toHaveBeenCalledTimes(3);
 });
 it('retires a hidden receipt channel and denies a late export until visible access is verified',async()=>{
  vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  const club='24a485e1-b3e8-45c1-be7b-9324494e1bdb',q={...scope,clubFilter:club};
  const data={...packet(7,q),clubs:[{id:club,name:'TEST verified club'}]};
  fixture.rpc.mockResolvedValue({data,error:null});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(q));
  try{
   await waitFor(()=>expect(result.current.summary?.net).toBe(7));
   const channel=fixture.subscriptions.at(-1),late=deferred(),next=deferred();
   fixture.rpc.mockReturnValueOnce(late.promise).mockReturnValueOnce(next.promise);
   let pending!:ReturnType<typeof result.current.readForExport>;
   act(()=>{pending=result.current.readForExport();});
   const count=fixture.rpc.mock.calls.length;
   const show=(state:DocumentVisibilityState)=>act(()=>{
    visibility.mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
   });
   show('hidden');
   expect(result.current.summary).toBeNull();
   expect(result.current.clubs).toEqual([]);
   expect(fixture.removeChannel).toHaveBeenCalledWith(channel);
   await act(async()=>{channel.handlers[0].callback({});channel.status('SUBSCRIBED');await result.current.reload();});
   expect(fixture.rpc).toHaveBeenCalledTimes(count);
   show('visible');
   expect(result.current.summary).toBeNull();
   await act(async()=>{late.resolve({data,error:null});expect(await pending).toBeNull();});
   await act(async()=>next.resolve({data:null,error:{message:'revoked'}}));
   expect(result.current.error).toBe('revoked');
   expect(result.current.summary).toBeNull();
   expect(fixture.subscriptions.at(-1)).toBe(channel);
  }finally{unmount();visibility.mockRestore();}
 });
 it('keeps a verified receipt feed suspended until history restore',async()=>{
  vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');
  const club='24a485e1-b3e8-45c1-be7b-9324494e1bdb',q={...scope,clubFilter:club};
  const data={...packet(7,q),clubs:[{id:club,name:'TEST verified club'}]};fixture.rpc.mockResolvedValue({data,error:null});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(q));await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  await waitFor(()=>expect(fixture.subscriptions.length).toBeGreaterThan(0));const subscription=fixture.subscriptions.at(-1);
  const transition=(name:string)=>act(()=>{window.dispatchEvent(Object.assign(new Event(name),{persisted:true}));});
  const before=fixture.rpc.mock.calls.length;
  transition('pagehide');
  await act(async()=>{subscription.handlers[0].callback({});subscription.status('SUBSCRIBED');});
  expect(fixture.rpc).toHaveBeenCalledTimes(before);
  expect(result.current.summary).toBeNull();
  expect(fixture.removeChannel).toHaveBeenCalledWith(subscription);
  fixture.rpc.mockResolvedValue({data:{...data,net:12},error:null});
  transition('pageshow');
  await waitFor(()=>expect(result.current.summary?.net).toBe(12));
  expect(fixture.subscriptions.at(-1)).not.toBe(subscription);
  unmount();
 });
 it('rereads committed registrations only for verified clubs and retires callbacks on session changes',async()=>{
  vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');
  const club='24a485e1-b3e8-45c1-be7b-9324494e1bdb',q={...scope,clubFilter:club};
  const data={...packet(7,q),clubs:[{id:club,name:'TEST verified club'}]};fixture.rpc.mockResolvedValue({data,error:null});
  const {result,rerender,unmount}=renderHook(()=>useClubFinanceSummary(q));await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  await waitFor(()=>expect(fixture.subscriptions.length).toBeGreaterThan(0));const subscription=fixture.subscriptions.at(-1);
  expect(subscription.handlers.map((h:any)=>h.filter)).toEqual([{event:'INSERT',schema:'public',table:'finance_receipt_changes_v1',filter:'club_id=eq.'+club}]);
  const before=fixture.rpc.mock.calls.length;fixture.rpc.mockResolvedValue({data:{...data,net:9},error:null});
  await act(async()=>subscription.handlers[0].callback({new:{club_id:club,total_pay:999999999}}));await waitFor(()=>expect(result.current.summary?.net).toBe(9));
  expect(fixture.rpc.mock.calls.length).toBeGreaterThan(before);expect(result.current.summary?.net).not.toBe(999999999);
  fixture.auth={...fixture.auth,user:null,session:null}as unknown as typeof fixture.auth;rerender();expect(result.current.summary).toBeNull();
  expect(fixture.removeChannel).toHaveBeenCalledWith(subscription);const retired=fixture.rpc.mock.calls.length;
  await act(async()=>{subscription.handlers[0].callback({});subscription.status('SUBSCRIBED');});expect(fixture.rpc).toHaveBeenCalledTimes(retired);unmount();
 });
 it('does not subscribe to a requested club after a denied report read',async()=>{
  vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');
  fixture.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'forbidden'}});const {result,unmount}=renderHook(()=>useClubFinanceSummary({...scope,clubFilter:'24a485e1-b3e8-45c1-be7b-9324494e1bdb'}));
  await waitFor(()=>expect(result.current.loading).toBe(false));expect(fixture.channel).not.toHaveBeenCalled();unmount();
 });
 it('keeps receipt subscriptions OFF without an explicit release opt-in',async()=>{
  const club='24a485e1-b3e8-45c1-be7b-9324494e1bdb',q={...scope,clubFilter:club};fixture.rpc.mockResolvedValue({data:{...packet(7,q),clubs:[{id:club,name:'TEST'}]},error:null});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(q));await waitFor(()=>expect(result.current.summary?.net).toBe(7));expect(fixture.channel).not.toHaveBeenCalled();unmount();
 });
 it('preserves the server operating expense separately without recalculating net',async()=>{
  const data=packet(-12345);data.cost={...data.cost,clubExpenses:50000} as typeof data.cost;
  fixture.rpc.mockResolvedValue({data,error:null});const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.summary?.cost.clubExpenses).toBe(50000);expect(result.current.summary?.net).toBe(-12345);unmount();
 });
 it('keeps an absent server operating expense unavailable instead of inventing zero',async()=>{
  fixture.rpc.mockResolvedValue({data:packet(),error:null});const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.summary?.cost.clubExpenses).toBeUndefined();unmount();
 });
 it('keeps a late successful read hidden after logout and recovers only with the next session',async()=>{
  const stale=deferred();fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null}).mockReturnValueOnce(stale.promise);
  const {result,rerender,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  let pending!:Promise<void>;act(()=>{pending=result.current.reload();});
  fixture.auth={...fixture.auth,user:null,session:null} as unknown as typeof fixture.auth;
  rerender();expect(result.current.summary).toBeNull();expect(result.current.clubs).toEqual([]);
  await act(async()=>{stale.resolve({data:packet(999),error:null});await pending;});
  expect(result.current.summary).toBeNull();expect(result.current.error).toBe('AUTH_REQUIRED');
  expect(fixture.rpc).toHaveBeenCalledTimes(2);
  fixture.rpc.mockResolvedValueOnce({data:packet(12),error:null});
  fixture.auth={user:{id:'owner-b'},session:{access_token:'TEST_SESSION_B'},isAdmin:true,loading:false};rerender();
  await waitFor(()=>expect(result.current.summary?.net).toBe(12));
  expect(result.current.error).toBeNull();unmount();
 });
 it('masks verified money during auth revalidation and rejects the previous pending response',async()=>{
  const stale=deferred();fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null}).mockReturnValueOnce(stale.promise);
  const {result,rerender,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  let pending!:Promise<void>;act(()=>{pending=result.current.reload();});
  fixture.auth={...fixture.auth,loading:true};rerender();
  expect(result.current.summary).toBeNull();expect(result.current.clubs).toEqual([]);
  await act(async()=>{stale.resolve({data:packet(999),error:null});await pending;});
  expect(result.current.summary).toBeNull();expect(fixture.rpc).toHaveBeenCalledTimes(2);
  fixture.rpc.mockResolvedValueOnce({data:packet(13),error:null});
  fixture.auth={...fixture.auth,loading:false};rerender();
  await waitFor(()=>expect(result.current.summary?.net).toBe(13));unmount();
 });
 afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
 beforeEach(()=>{fixture.rpc.mockReset();fixture.from.mockReset();fixture.from.mockImplementation(()=>{throw new Error('client fallback forbidden');});
  vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','');
  fixture.subscriptions=[];fixture.channel.mockReset();fixture.removeChannel.mockReset();fixture.removeChannel.mockResolvedValue('ok');fixture.channel.mockImplementation(()=>{
   const subscription:any={handlers:[],status:null,on:vi.fn((_kind,filter,callback)=>{subscription.handlers.push({filter,callback});return subscription;}),subscribe:vi.fn(status=>{subscription.status=status;return subscription;})};fixture.subscriptions.push(subscription);return subscription;
  });
  fixture.auth={user:{id:'owner-a'},session:{access_token:'TEST_SESSION_A'},isAdmin:true,loading:false};});
 it('keeps same-scope verified totals while polling and clears them on failure',async()=>{
  vi.useFakeTimers();const pending=deferred();fixture.rpc.mockResolvedValueOnce({data:packet(100),error:null}).mockReturnValueOnce(pending.promise);
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));await act(async()=>{});expect(result.current.summary?.net).toBe(100);
  await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(result.current.loading).toBe(true);expect(result.current.summary?.net).toBe(100);
  await act(async()=>pending.resolve({data:null,error:{message:'LOCAL_TEST_READ_FAILED'}}));expect(result.current.summary).toBeNull();expect(result.current.error).toBe('LOCAL_TEST_READ_FAILED');
  unmount();vi.useRealTimers();
 });
 it('preserves current staff provisional balances separately from booked range totals',async()=>{
  fixture.rpc.mockResolvedValue({data:{...packet(-100000),staffLive:{scope:'current_outstanding',timeZone:'Asia/Ho_Chi_Minh',asOf:'2026-10-31T11:00:00Z',ftPeriod:'2026-10',ftProvisionalGross:200000,ftProvisionalNet:180000,ptUnpaidBalance:11152}},error:null});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.summary?.staffLive?.ptUnpaidBalance).toBe(11152);expect(result.current.summary?.net).toBe(-100000);unmount();
 });
 it.each([0,-500])('marks explicit F&B evidence as available even for zero/refund %s',async(fnb)=>{
  const p=packet();fixture.rpc.mockResolvedValue({data:{...p,revenue:{...p.revenue,fnb},cost:{...p.cost,fnbCogs:0,compCogs:0}},error:null});
  const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.summary?.fnbAvailable).toBe(true);expect(result.current.summary?.revenue.fnb).toBe(fnb);unmount();
 });
 it('does not claim that an absent legacy F&B packet was verified',async()=>{
  fixture.rpc.mockResolvedValue({data:packet(),error:null});const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.summary?.fnbAvailable).toBe(false);unmount();
 });
 it('blocks malformed staff live evidence instead of silently omitting the staff section',async()=>{
  fixture.rpc.mockResolvedValue({data:{...packet(),staffLive:null},error:null});const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.summary).toBeNull();expect(result.current.error).toBeTruthy();unmount();
 });
 it('rejects a successful RPC with null headline instead of publishing zero',async()=>{
  fixture.rpc.mockResolvedValue({data:{...packet(),net:null},error:null});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.summary).toBeNull();expect(result.current.error).toBeTruthy();
 });
 it('preserves nonempty canonical detail rows without recalculating balances',async()=>{
  const data={...packet(-3),trend:[{key:'2026-10',revenue:10,cost:13}],
   perPeriod:[{id:'period-test',clubId:'club-a',clubName:'Club TEST',periodKey:'2026-10',gross:15,net:13,status:'draft'}],
   perClub:[{clubId:'club-a',name:'Club TEST',revenue:10,cost:13,net:-3}]};
  fixture.rpc.mockResolvedValue({data,error:null});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.error).toBeNull();expect(result.current.summary?.trend).toEqual(data.trend);
  expect(result.current.summary?.perPeriod).toEqual(data.perPeriod);
  expect(result.current.summary?.perClub).toEqual(data.perClub);expect(result.current.summary?.net).toBe(-3);
 });
 it('rejects malformed detail values instead of silently dropping their rows',async()=>{
  fixture.rpc.mockResolvedValue({data:{...packet(),trend:[{key:'2026-10',revenue:null,cost:0}]},error:null});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.summary).toBeNull();expect(result.current.error).toContain('FINANCE_SUMMARY_INVALID');
 });
 it('does not scan broad tables after RPC permission denial',async()=>{
  fixture.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'forbidden'}});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(fixture.from).not.toHaveBeenCalled();expect(result.current.summary).toBeNull();
  expect(result.current.error).toBe('forbidden');
 });
 it('does not let an old range overwrite a newer successful range',async()=>{
  const old=deferred(),fresh=deferred();fixture.rpc.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(props=>useClubFinanceSummary(props),{initialProps:scope});
  rerender({...scope,to:'2026-10-15'});
  await act(async()=>fresh.resolve({data:packet(2,{...scope,to:'2026-10-15'}),error:null}));
  await waitFor(()=>expect(result.current.summary?.net).toBe(2));
  await act(async()=>old.resolve({data:packet(99),error:null}));
  expect(result.current.summary?.net).toBe(2);
 });
 it('masks previous scope immediately while the new club loads',async()=>{
  fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null}).mockReturnValueOnce(new Promise(()=>{}));
  const {result,rerender}=renderHook(props=>useClubFinanceSummary(props),{initialProps:scope});
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  rerender({...scope,clubFilter:'club-b'});
  expect(result.current.summary).toBeNull();expect(result.current.clubs).toEqual([]);
 });
 it('loads again for a different actor with the same role and filters',async()=>{
  fixture.rpc.mockResolvedValueOnce({data:packet(7),error:null}).mockReturnValueOnce(new Promise(()=>{}));
  const {result,rerender}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.summary?.net).toBe(7));
  fixture.auth={...fixture.auth,user:{id:'owner-b'},session:{access_token:'TEST_SESSION_B'}};
  rerender();expect(result.current.summary).toBeNull();
  await waitFor(()=>expect(fixture.rpc).toHaveBeenCalledTimes(2));
 });
 it('rejects old responses after A to B to A rather than matching only the final scope string',async()=>{
  const old=deferred(),middle=deferred(),fresh=deferred();
  fixture.rpc.mockReturnValueOnce(old.promise).mockReturnValueOnce(middle.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(props=>useClubFinanceSummary(props),{initialProps:scope});
  rerender({...scope,clubFilter:'club-b'});rerender(scope);
  await act(async()=>fresh.resolve({data:packet(3),error:null}));
  await act(async()=>old.resolve({data:packet(99),error:null}));
  await act(async()=>middle.resolve({data:null,error:{message:'old error'}}));
  expect(result.current.summary?.net).toBe(3);expect(result.current.error).toBeNull();
 });
 it('fences an older token response without storing a token in the returned state',async()=>{
  const old=deferred(),fresh=deferred();fixture.rpc.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(()=>useClubFinanceSummary(scope));
  fixture.auth={...fixture.auth,session:{access_token:'TEST_SESSION_REFRESH'}};rerender();
  await act(async()=>fresh.resolve({data:packet(4),error:null}));
  await act(async()=>old.resolve({data:packet(99),error:null}));
  expect(result.current.summary?.net).toBe(4);
  expect(JSON.stringify(result.current)).not.toContain('TEST_SESSION');
 });
 it('ignores a retained reload callback from an old scope',async()=>{
  const old=deferred(),fresh=deferred();fixture.rpc.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  const {result,rerender}=renderHook(props=>useClubFinanceSummary(props),{initialProps:scope});
  const oldReload=result.current.reload;rerender({...scope,clubFilter:'club-b'});
  await act(async()=>oldReload());expect(fixture.rpc).toHaveBeenCalledTimes(2);
  await act(async()=>fresh.resolve({data:packet(5,{...scope,clubFilter:'club-b'}),error:null}));
 expect(result.current.summary?.net).toBe(5);
 });
 it('sends calendar dates to v2 only, never browser timestamp bounds',async()=>{
  fixture.rpc.mockResolvedValue({data:packet(),error:null});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(fixture.rpc).toHaveBeenCalledExactlyOnceWith('get_club_finance_summary_v2',{
   p_from_date:scope.from,p_to_date:scope.to,p_club_id:null,
  });
 });
 it.each([
  {fromDate:'2026-09-01'},{toDate:'2026-10-13'},{clubId:'other'},
  {timeZone:'UTC'},{periodEndExclusive:false},
  {periodFrom:'2026-10-01T00:00:00Z'},{periodTo:'2026-10-14T23:59:59+07:00'},
 ])('rejects a successful payload with mismatched scope %j',async(patch)=>{
  fixture.rpc.mockResolvedValue({data:{...packet(9),...patch},error:null});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.summary).toBeNull();expect(result.current.error).toContain('FINANCE_SUMMARY_INVALID');
  expect(fixture.from).not.toHaveBeenCalled();
 });
 it.each([
  {from:'2026-02-30',to:'2026-03-01'}, {from:'',to:'2026-10-14'},
  {from:'2026-10-15',to:'2026-10-14'}, {from:'0000-01-01',to:'2026-10-14'},
 ])('rejects invalid calendar input before invoking any RPC %j',async(query)=>{
  fixture.rpc.mockResolvedValue({data:packet(),error:null});
  const {result}=renderHook(()=>useClubFinanceSummary({...scope,...query}));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(fixture.rpc).not.toHaveBeenCalled();expect(result.current.summary).toBeNull();expect(result.current.error).toBeTruthy();
 });
 it('does not fall back to the old interval API when v2 is absent',async()=>{
  fixture.rpc.mockResolvedValue({data:null,error:{code:'PGRST202',message:'missing contract'}});
  const {result}=renderHook(()=>useClubFinanceSummary(scope));
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(fixture.rpc).toHaveBeenCalledTimes(1);expect(fixture.rpc.mock.calls[0][0]).toBe('get_club_finance_summary_v2');
  expect(result.current.error).toContain('UTC+7');expect(result.current.summary).toBeNull();
 });

 it('refreshes an open owner report without a manual click and retires its poll on unmount',async()=>{
  vi.useFakeTimers();fixture.rpc.mockResolvedValue({data:packet(7),error:null});
  const view=renderHook(()=>useClubFinanceSummary(scope));
  try{await act(async()=>{});expect(view.result.current.summary?.net).toBe(7);
   fixture.rpc.mockResolvedValue({data:packet(9),error:null});
   await act(async()=>vi.advanceTimersByTimeAsync(5000));
   expect(view.result.current.summary?.net).toBe(9);expect(fixture.rpc).toHaveBeenCalledTimes(2);
   view.unmount();await act(async()=>vi.advanceTimersByTimeAsync(10000));expect(fixture.rpc).toHaveBeenCalledTimes(2);
  }finally{view.unmount();vi.useRealTimers();}
 });

 it('recovers a hung report read without letting its late result replace the new totals',async()=>{
  vi.useFakeTimers();const old=deferred();fixture.rpc.mockReturnValueOnce(old.promise).mockResolvedValue({data:packet(9),error:null});
  const v=renderHook(()=>useClubFinanceSummary(scope));
  try{await act(async()=>vi.advanceTimersByTimeAsync(10001));expect(v.result.current.summary?.net).toBe(9);
   await act(async()=>old.resolve({data:packet(99),error:null}));expect(v.result.current.summary?.net).toBe(9);
  }finally{v.unmount();vi.useRealTimers();}
 });

 it.each([6000,9000])('accepts consecutive %sms reads slower than the poll without starving totals',async(latency)=>{
  vi.useFakeTimers();let active=0,peak=0,sequence=0;
  fixture.rpc.mockImplementation(()=>{const value=++sequence;active++;peak=Math.max(peak,active);
   return new Promise(resolve=>setTimeout(()=>{active--;resolve({data:packet(value*100),error:null});},latency));});
  const view=renderHook(()=>useClubFinanceSummary(scope));
  try{for(let cycle=1;cycle<=6;cycle++){
    await act(async()=>vi.advanceTimersByTimeAsync(latency));
    expect(view.result.current.summary?.net).toBe(cycle*100);
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.loading).toBe(false);
    expect(peak).toBe(1);
    if(cycle<6)await act(async()=>vi.advanceTimersByTimeAsync(10000-latency));
   }
   const calls=fixture.rpc.mock.calls.length;view.unmount();
   await act(async()=>vi.advanceTimersByTimeAsync(latency+10000));
   expect(fixture.rpc).toHaveBeenCalledTimes(calls);expect(active).toBe(0);
  }finally{view.unmount();vi.useRealTimers();}
 });
});

it('propagates verified current dealer FT and PT without adding them to booked P&L',async()=>{
 vi.useRealTimers();fixture.rpc.mockReset();fixture.auth={user:{id:'owner-a'},session:{access_token:'TEST_SESSION_FT'},isAdmin:true,loading:false};fixture.rpc.mockResolvedValue({data:{...packet(-100000),dealerLive:{scope:'current_outstanding',timeZone:'Asia/Ho_Chi_Minh',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},dealerFtLive:{scope:'current_month_provisional',timeZone:'Asia/Ho_Chi_Minh',asOf:'2026-11-01T01:40:00Z',period:'2026-11',gross:461538,net:413077}},error:null});
 const {result,unmount}=renderHook(()=>useClubFinanceSummary(scope));await waitFor(()=>expect(result.current.loading).toBe(false));expect(result.current.summary?.dealerLive?.ptTotalUnpaid).toBe(3707);expect(result.current.summary?.dealerFtLive?.net).toBe(413077);expect(result.current.summary?.net).toBe(-100000);unmount();
});
