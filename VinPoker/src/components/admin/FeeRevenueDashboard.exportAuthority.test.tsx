import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';

const f=vi.hoisted(()=>({
  download:vi.fn(),rpc:vi.fn(),getUser:vi.fn(),dealError:false,joinError:false,
  deals:[] as Record<string,unknown>[],
  auth:{user:{id:'TEST-admin'},session:{access_token:'TEST-session-A'},isAdmin:true,loading:false,rolesLoading:false},
}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>f.auth}));
vi.mock('@/lib/exportExcel',()=>({exportToExcel:(...args:unknown[])=>f.download(...args),formatExcelDate:(v:string)=>v}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
  auth:{getUser:f.getUser},rpc:f.rpc,
  from:(table:string)=>{
    const query:Record<string,unknown>={};
    for(const method of ['select','gte','lte','order','limit','in','eq'])query[method]=()=>query;
    query.then=(resolve:(value:unknown)=>unknown)=>Promise.resolve(table==='staking_deals'
      ? {data:f.dealError?null:f.deals.map(d=>({...d})),error:f.dealError?{code:'42501',message:'TEST revoked'}:null}
      : {data:table==='profiles'?[{user_id:'TEST-player',display_name:'TEST player',phone:'0900000000'}]:[{id:'TEST-club-A',name:'TEST A'},{id:'TEST-club-B',name:'TEST B'}],error:f.joinError?{message:'TEST lookup denied'}:null}).then(resolve);
    return query;
  },
}}));
import FeeRevenueDashboard from './FeeRevenueDashboard';

const deal=(fee:number)=>({id:'TEST-deal-A',player_id:'TEST-player',club_id:'TEST-club-A',custom_event_name:'TEST event',buy_in_amount_vnd:1000,status:'committed',platform_fixed_fee:fee,platform_percent_fee:0,platform_archive_fee:0,result_prize_vnd:0,player_checked_in:true,player_checkin_at:'2026-12-12T01:00:00Z',committed_at:'2026-12-12T01:00:00Z',completed_at:null,created_at:'2026-12-12T01:00:00Z'});
function deferred(){let resolve!:(value:unknown)=>void;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
const tree=()=> <FeeRevenueDashboard/>;
async function open(){const view=render(tree());await waitFor(()=>expect(screen.getByRole('button',{name:'Xuất Excel'})).toBeEnabled());return view;}
const click=()=>fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
beforeEach(()=>{
  f.deals=[deal(100)];f.dealError=false;f.joinError=false;f.download.mockReset();f.rpc.mockReset();f.getUser.mockReset();
  f.auth={user:{id:'TEST-admin'},session:{access_token:'TEST-session-A'},isAdmin:true,loading:false,rolesLoading:false};
  f.getUser.mockResolvedValue({data:{user:{id:'TEST-admin'}},error:null});
  f.rpc.mockResolvedValue({data:[{is_super_admin:true}],error:null});
});
afterEach(cleanup);

it('denies a stale admin export when the server has withdrawn the role, even if an old report is visible',async()=>{
  await open();f.rpc.mockResolvedValue({data:[{is_super_admin:false}],error:null});click();
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledWith('get_my_ops_global_capability'));
  expect(f.download).not.toHaveBeenCalled();await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());
});
it('exports freshly authorized rows and totals rather than the cached report',async()=>{
  await open();f.deals=[deal(200)];click();await waitFor(()=>expect(f.download).toHaveBeenCalledTimes(2));
  expect(f.download.mock.calls[0][0][0].total_entry_fee).toBe(200);
  expect(f.download.mock.calls[1][0][0].deal.platform_fixed_fee).toBe(200);
});
it.each(['deal','join'])('does not fall back to cached data after a fresh %s read fails',async(kind)=>{
  await open();if(kind==='deal')f.dealError=true;else f.joinError=true;click();
  await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());expect(f.download).not.toHaveBeenCalled();
});
it('rejects a malformed global authority response instead of trusting cached isAdmin',async()=>{
  await open();f.rpc.mockResolvedValue({data:[],error:null});click();
  await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());expect(f.download).not.toHaveBeenCalled();
});
it('rechecks authority after the fresh report reads before creating either workbook',async()=>{
  await open();f.rpc.mockResolvedValueOnce({data:[{is_super_admin:true}],error:null}).mockResolvedValueOnce({data:[{is_super_admin:false}],error:null});click();
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));expect(f.download).not.toHaveBeenCalled();
  await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());
});
it('serializes double clicks while current authority is being checked',async()=>{
  await open();const pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);click();click();
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));expect(f.download).not.toHaveBeenCalled();
  await act(async()=>pending.resolve({data:[{is_super_admin:true}],error:null}));await waitFor(()=>expect(f.download).toHaveBeenCalledTimes(2));
});
it.each(['session','role refresh','date','unmount'])('discards an export that completes after %s changes',async(kind)=>{
  const view=await open(),pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);click();
  await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(1));
  if(kind==='unmount')view.unmount();
  else if(kind==='date')fireEvent.change(view.container.querySelector('input[type=date]')!,{target:{value:'2026-12-01'}});
  else{f.auth=kind==='session'?{...f.auth,session:{access_token:'TEST-session-B'}}:{...f.auth,rolesLoading:true};view.rerender(tree());}
  await act(async()=>pending.resolve({data:[{is_super_admin:true}],error:null}));expect(f.download).not.toHaveBeenCalled();
});
