import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),download:vi.fn(),removeChannel:vi.fn(),subscriptions:[] as unknown[],auth:{user:{id:'owner-test'},session:{access_token:'TEST_A'},isAdmin:false,isClubAdmin:false,isClubOwner:true,loading:false,rolesLoading:false}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>f.auth}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:f.rpc,removeChannel:f.removeChannel,channel:()=>{const c={on:vi.fn(),subscribe:vi.fn()};c.on.mockReturnValue(c);c.subscribe.mockReturnValue(c);f.subscriptions.push(c);return c;}}}));
vi.mock('@/lib/exportExcel',()=>({exportToExcel:(...args:unknown[])=>f.download(...args)}));
vi.mock('@/components/accountant/AccountantWageAllocation',()=>({default:()=>null}));
vi.mock('recharts',()=>({ResponsiveContainer:()=>null,AreaChart:()=>null,Area:()=>null,XAxis:()=>null,YAxis:()=>null,CartesianGrid:()=>null,Tooltip:()=>null,PieChart:()=>null,Pie:()=>null,Cell:()=>null,BarChart:()=>null,Bar:()=>null}));
import ClubFinanceDashboard from './ClubFinanceDashboard';
const club='24a485e1-b3e8-45c1-be7b-9324494e1bdb';
function packet(amount=1000,from='2026-12-01',to='2026-12-12'){
 return {fromDate:from,toDate:to,clubId:club,timeZone:'Asia/Ho_Chi_Minh',periodEndExclusive:true,periodFrom:from+'T00:00:00+07:00',periodTo:new Date(Date.parse(to+'T00:00:00+07:00')+86400000).toISOString(),
 revenue:{stakingFees:0,payoutFees:0,rake:amount,total:amount},cost:{payrollNet:0,payrollGross:0,adjustments:0},net:amount,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perPeriod:[],perClub:[{clubId:club,name:'TEST export',revenue:amount,cost:0,net:amount}],clubs:[{id:club,name:'TEST export'}]};
}
function deferred(){let resolve!:(v:unknown)=>void;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
const tree=()=> <MemoryRouter initialEntries={['/club/admin/finance?club='+club+'&from=2026-12-01&to=2026-12-12']}><ClubFinanceDashboard/></MemoryRouter>;
async function open(){const view=render(tree());await waitFor(()=>expect(screen.getByRole('button',{name:'Xuất Excel'})).toBeEnabled());return view;}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-12T05:00:00Z'));vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','');f.rpc.mockReset();f.rpc.mockResolvedValue({data:packet(),error:null});f.download.mockReset();f.removeChannel.mockReset();f.subscriptions=[];f.auth={user:{id:'owner-test'},session:{access_token:'TEST_A'},isAdmin:false,isClubAdmin:false,isClubOwner:true,loading:false,rolesLoading:false};});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllEnvs();});
it('does not export cached data after the server revokes report access, and retires receipt subscriptions',async()=>{
 vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');await open();await waitFor(()=>expect(f.subscriptions.length).toBeGreaterThan(0));
 f.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'TEST report access revoked'}});
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
 await waitFor(()=>expect(f.rpc.mock.calls.length).toBeGreaterThan(1));expect(f.download).not.toHaveBeenCalled();
 const alert=await screen.findByRole('alert');
 expect(alert).toHaveTextContent('Bạn chưa có quyền xem báo cáo tài chính của CLB này.');
 expect(screen.queryByText('TEST report access revoked')).toBeNull();
 expect(screen.getByRole('button',{name:'Xuất Excel'})).toBeDisabled();
 expect(f.removeChannel).toHaveBeenCalled();
});
it('exports newly verified server totals instead of the earlier cached report',async()=>{
 await open();f.rpc.mockResolvedValue({data:packet(2000),error:null});fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
 await waitFor(()=>expect(f.download).toHaveBeenCalledTimes(2));expect(f.download.mock.calls[0][0][0].revenue).toBe(2000);
});
it('discards a pending export when the same user changes session',async()=>{
 const view=await open(),pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));f.auth={...f.auth,session:{access_token:'TEST_B'}};view.rerender(tree());
 await act(async()=>{pending.resolve({data:packet(9000),error:null});});expect(f.download).not.toHaveBeenCalled();
});
it('discards a pending export when the report period changes',async()=>{
 await open();const pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
 fireEvent.change(screen.getByLabelText('Từ ngày'),{target:{value:'2026-12-02'}});
 await act(async()=>{pending.resolve({data:packet(9000),error:null});});expect(f.download).not.toHaveBeenCalled();
});
it('coalesces double clicks while the authoritative export read is pending',async()=>{
 await open();const pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);const button=screen.getByRole('button',{name:'Xuất Excel'});
 fireEvent.click(button);fireEvent.click(button);expect(f.download).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(2);
 await act(async()=>{pending.resolve({data:packet(2000),error:null});});expect(f.download).toHaveBeenCalledTimes(2);
});
it.each(['role revalidation','unmount'])('does not download a late export after %s',async(reason)=>{
 const view=await open(),pending=deferred();f.rpc.mockReturnValueOnce(pending.promise);fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
 if(reason==='unmount')view.unmount();else{f.auth={...f.auth,rolesLoading:true};view.rerender(tree());expect(screen.getByRole('status')).toHaveTextContent('Đang xác minh quyền CLB');}
 await act(async()=>{pending.resolve({data:packet(9000),error:null});});expect(f.download).not.toHaveBeenCalled();
});
it('groups each download by fresh safe club name and a unique batch even in the same minute',async()=>{
 await open();
 const fresh=packet();
 fresh.clubs[0].name='../Đà Nẵng / A:*?';
 f.rpc.mockResolvedValue({data:fresh,error:null});
 for(let i=0;i<2;i++){
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});
 }
 const names=f.download.mock.calls.map(call=>call[2]);
 expect(names).toHaveLength(4);
 for(const i of [0,2]){
  expect(names[i]).toMatch(/^tai-chinh-clb_2026-12-01_2026-12-12_da-nang-a_[a-f0-9]{12}$/);
  expect(names[i+1]).toBe(names[i].replace('tai-chinh-clb_', 'tai-chinh-clb-ky-luong_'));
 }
 expect(names[0]).not.toBe(names[2]);
});
it('retires the visible report and pending export when hidden, and rechecks access on return',async()=>{
 vi.stubEnv('VITE_FINANCE_RECEIPT_REALTIME_V1','true');
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 try{
  await open();
  const pending=deferred();
  f.rpc.mockReturnValueOnce(pending.promise);
  const button=screen.getByRole('button',{name:'Xuất Excel'});
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-busy','true');
  const before=f.rpc.mock.calls.length;
  visibility.mockReturnValue('hidden');
  fireEvent(document,new Event('visibilitychange'));
  await act(async()=>{pending.resolve({data:packet(9000),error:null});});
  expect(f.download).not.toHaveBeenCalled();
  expect(f.rpc.mock.calls).toHaveLength(before);
  expect(f.removeChannel).toHaveBeenCalled();
  expect(button).toBeDisabled();
  expect(screen.queryAllByText('TEST export')).toHaveLength(0);
  f.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'TEST forbidden'}});
  visibility.mockReturnValue('visible');
  fireEvent(document,new Event('visibilitychange'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bạn chưa có quyền');
  expect(f.rpc.mock.calls.length).toBeGreaterThan(before);
  expect(button).toBeDisabled();
  expect(f.download).not.toHaveBeenCalled();
 }finally{visibility.mockRestore();}
});
