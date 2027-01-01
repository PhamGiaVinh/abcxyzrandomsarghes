import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({read:vi.fn(),verify:vi.fn(),export:vi.fn(),save:vi.fn(),allocation:vi.fn(),loading:false,rolesLoading:false,admin:false,summary:null as any}));
vi.mock('@/components/accountant/AccountantWageAllocation',()=>({default:(props:any)=>{f.allocation(props);return <section aria-label="Phân bổ chi phí nhân sự">TEST saved allocation</section>;}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({isAdmin:f.admin,isClubAdmin:false,isClubOwner:true,rolesLoading:f.rolesLoading})}));
vi.mock('@/hooks/useClubFinanceSummary',()=>({useClubFinanceSummary:(q:unknown)=>{f.read(q);return{loading:f.loading,error:null,clubs:[],summary:f.summary,reload:vi.fn(),readForExport:f.verify};}}));
vi.mock('@/lib/exportExcel',()=>({createExcelWorkbook:(name:string)=>({
 addSheet:(rows:unknown,columns:unknown,sheet:string)=>f.export(rows,columns,name,sheet),
 save:()=>f.save(name),
})}));
vi.mock('recharts',()=>({ResponsiveContainer:()=>null,AreaChart:()=>null,Area:()=>null,XAxis:()=>null,YAxis:()=>null,CartesianGrid:()=>null,Tooltip:()=>null,PieChart:()=>null,Pie:()=>null,Cell:()=>null,BarChart:()=>null,Bar:()=>null}));
import ClubFinanceDashboard from './ClubFinanceDashboard';
beforeEach(()=>{f.verify.mockReset().mockImplementation(async()=>({summary:f.summary,clubs:[{id:'club-a',name:'Verified club'}]}));vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T17:30:00Z'));f.read.mockReset();f.export.mockReset();f.save.mockReset();f.allocation.mockReset();f.summary=null;f.loading=false;f.rolesLoading=false;f.admin=false;});
afterEach(()=>{cleanup();vi.useRealTimers();});
const mount=()=>render(<MemoryRouter><ClubFinanceDashboard/></MemoryRouter>);
it('opens the existing saved allocation for the same single club and whole calendar month without subtracting it again',()=>{
 f.summary={revenue:{total:220000,stakingFees:0,payoutFees:0,rake:20000,serviceFee:0,fnb:200000},cost:{payrollNet:500000,fnbCogs:90000,compCogs:0,clubExpenses:0},net:-370000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-test&from=2026-12-01&to=2026-12-31']}><ClubFinanceDashboard/></MemoryRouter>);
 expect(screen.getByRole('region',{name:'Phân bổ chi phí nhân sự'})).toBeVisible();expect(f.allocation).toHaveBeenLastCalledWith({clubId:'club-test',from:'2026-12-01'});
 expect(screen.getByText(/-370[.,]000/)).toBeVisible();
});
it.each(['club=club-test&from=2026-12-01&to=2026-12-09','club=all&from=2026-12-01&to=2026-12-31','club=club-test&from=2026-12-02&to=2026-12-31'])('does not substitute a monthly or multi-club allocation for report scope %s',query=>{
 f.summary={revenue:{total:0,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:0},cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:0,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 render(<MemoryRouter initialEntries={['/club/admin/finance?'+query]}><ClubFinanceDashboard/></MemoryRouter>);expect(f.allocation).not.toHaveBeenCalled();
});
it('shows server operating expenses and opens the same club and stated ledger month',()=>{
 f.summary={revenue:{total:0,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:0},cost:{payrollNet:0,fnbCogs:0,compCogs:0,clubExpenses:50000},net:-50000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-test&from=2026-10-12&to=2026-10-12']}><ClubFinanceDashboard/></MemoryRouter>);
 const section=screen.getByRole('region',{name:'Chi phí vận hành đã ghi nhận'});expect(within(section).getByText(/50[.,]000/)).toBeTruthy();
 expect(within(section).getByRole('link',{name:'Xem đúng kỳ báo cáo'}).getAttribute('href')).toBe('/club/admin/expenses?club=club-test&reportFrom=2026-10-12&reportTo=2026-10-12');
 expect(within(section).getByRole('link',{name:'Sổ chi phí tháng 2026-10'}).getAttribute('href')).toBe('/club/admin/expenses?club=club-test&month=2026-10');
 expect(within(section).getByText(/Đề nghị chưa ghi chi chưa cộng vào số này/)).toBeTruthy();
});
it('does not render a missing operating expense field as verified zero',()=>{
 f.summary={revenue:{total:0,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:0},cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:0,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 mount();const section=screen.getByRole('region',{name:'Chi phí vận hành đã ghi nhận'});expect(within(section).getByText('Chưa có dữ liệu chi phí vận hành đã xác minh.')).toBeTruthy();
});
it('explains provisional tournament fees beside the revenue total',()=>{
 f.summary={
  revenue:{total:70000,rake:50000,serviceFee:20000,stakingFees:0,payoutFees:0,fnb:0},
  cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:70000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,
  aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perPeriod:[],perClub:[]
 };
 mount();
 const card=within(screen.getByText('Doanh thu ghi nhận').parentElement!);
 expect(card.getByText('70.000 ₫')).toBeVisible();
 expect(card.getByText('Với giải chưa chốt, rake và phí dịch vụ vẫn là số tạm tính.')).toBeVisible();
 expect(screen.queryByText(/doanh thu thật|chưa gồm khoản tạm tính/i)).toBeNull();
});
it('states the cost-bar denominator, displayed clubs and exact report period without changing signed costs',()=>{
 f.summary={revenue:{total:0,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:0},cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:-50000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perPeriod:[],perClub:[{clubId:'a',name:'CLB TEST A',cost:-50000,revenue:0,net:50000},{clubId:'b',name:'CLB TEST B',cost:100000,revenue:0,net:-100000}]};
 render(<MemoryRouter initialEntries={['/club/admin/finance?from=2026-10-01&to=2026-10-14']}><ClubFinanceDashboard/></MemoryRouter>);
 const region=screen.getByRole('region',{name:'Chi phí đã ghi nhận theo CLB'});
 expect(within(region).getByText('Kỳ 2026-10-01 – 2026-10-14 · UTC+7')).toBeVisible();
 expect(within(region).getByText(/Mốc 100%: 100[.,]000/)).toBeVisible();expect(within(region).getByText(/2 CLB đang hiển thị/)).toBeVisible();
 expect(within(region).getByText('CLB TEST A')).toBeVisible();expect(within(region).getByText(/-50[.,]000/)).toBeVisible();expect(within(region).getByText('CLB TEST B')).toBeVisible();
});
it('does not invent a money denominator when all displayed costs are zero',()=>{
 f.summary={revenue:{total:1000,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:1000},cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:1000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perPeriod:[],perClub:[{clubId:'a',name:'CLB TEST A',cost:0,revenue:1000,net:1000}]};
 mount();const region=screen.getByRole('region',{name:'Chi phí đã ghi nhận theo CLB'});expect(within(region).getByText('Không có chi phí khác 0 để so chiều dài thanh.')).toBeVisible();expect(within(region).queryByText(/Mốc 100%/)).toBeNull();
});
it.each([0,-500])('does not label an undefined margin as zero when revenue is %s',revenue=>{
 f.summary={fnbAvailable:true,revenue:{total:revenue,stakingFees:0,payoutFees:0,rake:revenue,serviceFee:0,fnb:0},
 cost:{payrollNet:100000,fnbCogs:0,compCogs:0},net:revenue-100000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,
 aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 mount();expect(screen.queryByText(/biên 0%/)).toBeNull();
 expect(screen.getByText(/Chưa xác định biên/)).toBeTruthy();
});
it('opens a thirty-day inclusive report ending on the Vietnam business date',()=>{
 mount();expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-03',to:'2026-11-01',clubFilter:'all'});
});
it('selects current month from the first Vietnam calendar day rather than the browser month',()=>{
 mount();fireEvent.click(screen.getByRole('button',{name:'Tháng này'}));
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-11-01',to:'2026-11-01',clubFilter:'all'});
});
it('selects exactly seven inclusive calendar dates',()=>{
 mount();fireEvent.click(screen.getByRole('button',{name:'7 ngày'}));
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-26',to:'2026-11-01',clubFilter:'all'});
});
it.each([['2026-12-31T17:30:00Z','2027-01-01'],['2028-02-29T17:30:00Z','2028-03-01']])('selects the Vietnam month across year/leap boundaries %s',(instant,day)=>{
 vi.setSystemTime(new Date(instant));mount();fireEvent.click(screen.getByRole('button',{name:'Tháng này'}));
 expect(f.read).toHaveBeenLastCalledWith({from:day,to:day,clubFilter:'all'});
});
it('does not export unverified data',()=>{
 mount();expect((screen.getByRole('button',{name:'Xuất Excel'}) as HTMLButtonElement).disabled).toBe(true);expect(f.export).not.toHaveBeenCalled();
});
it('shows server unclassified rake separately from known source channels',()=>{
 f.summary={revenue:{total:60000,stakingFees:0,payoutFees:0,rake:50000,serviceFee:10000,fnb:0,
 rakeOnline:0,rakeOffline:0,rakeReentry:0,rakeUnclassified:50000},
 cost:{payrollNet:0,fnbCogs:0,compCogs:0},net:60000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,
 aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 mount();expect(screen.getByText('• Chưa phân loại')).toBeVisible();
 expect(screen.getAllByText('50.000 ₫').length).toBeGreaterThan(0);
});
it('exports recorded total costs and dealer net entitlement with accurate headers',async()=>{
 f.admin=true;
 f.summary={revenue:{total:200000,stakingFees:0,payoutFees:0,rake:200000,serviceFee:0,fnb:0},cost:{payrollNet:100000,fnbCogs:0,compCogs:0},net:50000,
 statusTotals:{},unpaidTotal:100000,reconciledTotal:0,aging:{d0_30:100000,d31_60:0,d61_90:0,d90p:0},trend:[],
 perClub:[{clubId:'club',name:'TEST',revenue:200000,cost:150000,net:50000}],perPeriod:[{id:'period',clubId:'club',clubName:'TEST',periodKey:'11/2026',gross:100000,net:100000,status:'locked'}]};
 const view=mount();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});
 expect(f.export).toHaveBeenCalledTimes(2);const [rows,columns]=f.export.mock.calls[0];
 expect(columns.map((c:any)=>c.header)).toContain('CHI PHÍ ĐÃ GHI NHẬN (₫)');
 expect(columns.map((c:any)=>c.header)).toContain('CÒN LẠI SAU CHI PHÍ (₫)');
 expect(columns.find((c:any)=>c.header==='CHI PHÍ ĐÃ GHI NHẬN (₫)').get(rows[0])).toBe(150000);
 expect(f.export.mock.calls[1][1].map((c:any)=>c.header)).toContain('LƯƠNG NET (₫)');
 expect(within(screen.getByRole('row',{name:/TỔNG/})).getByText('150.000 ₫')).toBeTruthy();
 f.loading=true;view.rerender(<MemoryRouter><ClubFinanceDashboard/></MemoryRouter>);
 expect(screen.getByText('Còn lại sau chi phí')).toBeTruthy();expect((screen.getByRole('button',{name:'Xuất Excel'}) as HTMLButtonElement).disabled).toBe(true);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});expect(f.export).toHaveBeenCalledTimes(2);
});

it.each([0,-500])('shows verified F&B zero/refund movement %s and COMP costs without a UI flag',(fnb)=>{
 f.summary={fnbAvailable:true,revenue:{total:fnb,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb},cost:{payrollNet:0,fnbCogs:-100,compCogs:75},net:fnb+25,
 statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]};
 mount();expect(screen.getByText('F&B (Đồ ăn / thức uống)')).toBeTruthy();expect(screen.getByText('Giá vốn COMP (miễn phí)')).toBeTruthy();
 expect(screen.queryByText(/chưa tích hợp/)).toBeNull();expect(screen.queryByText(/F&B KHÔNG tính/)).toBeNull();
});

it.each([['default','2026-10-03'],['7 ngày','2026-10-26'],['Tháng này','2026-11-01']] as const)('advances the live %s preset after Vietnam midnight',async(preset,from)=>{
 vi.useRealTimers();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-31T16:59:59Z'));
 const view=mount();try{
  if(preset!=='default')fireEvent.click(screen.getByRole('button',{name:preset}));
  await act(async()=>vi.advanceTimersByTimeAsync(5001));
  expect(f.read).toHaveBeenLastCalledWith({from,to:'2026-11-01',clubFilter:'all'});
 }finally{view.unmount();}
});
it('keeps an explicitly selected historical range unchanged after Vietnam midnight',async()=>{
 vi.useRealTimers();vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-31T16:59:59Z'));const view=mount();try{
  fireEvent.change(screen.getByLabelText('Từ ngày'),{target:{value:'2026-10-15'}});fireEvent.change(screen.getByLabelText('Đến ngày'),{target:{value:'2026-10-20'}});
  await act(async()=>vi.advanceTimersByTimeAsync(5001));expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-15',to:'2026-10-20',clubFilter:'all'});
 }finally{view.unmount();}
});

const dealerSummary=()=>({revenue:{total:0,stakingFees:0,payoutFees:0,rake:0,serviceFee:0,fnb:0},cost:{payrollNet:100000,fnbCogs:0,compCogs:0},net:-100000,statusTotals:{},unpaidTotal:0,reconciledTotal:0,aging:{d0_30:0,d31_60:0,d61_90:0,d90p:0},trend:[],perClub:[],perPeriod:[]});
it('shows current dealer PT separately and exports a current balance file without adding it to booked costs',async()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707}};
 mount();fireEvent.change(screen.getByLabelText('Từ ngày'),{target:{value:'2026-09-01'}});fireEvent.change(screen.getByLabelText('Đến ngày'),{target:{value:'2026-09-30'}});
 expect(screen.getByRole('heading',{name:'Lương dealer PT chưa trả · hiện tại'})).toBeTruthy();expect(screen.getByText('Lương ghi nhận chưa trả')).toBeTruthy();expect(screen.getByText('các kỳ trong báo cáo')).toBeTruthy();expect(screen.getByText('3.707 ₫')).toBeTruthy();expect(screen.getByText(/chi phí PT được ghi nhận khi trả/)).toBeTruthy();
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});expect(f.export).toHaveBeenCalledTimes(3);
 const [rows,columns,filename]=f.export.mock.calls[2];expect(filename).toMatch(/^tai-chinh-clb_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_tat-ca-clb_[a-f0-9]{12}$/);expect(columns.find((c:any)=>c.header==='TỔNG PT DEALER CHƯA TRẢ (₫)').get(rows[0])).toBe(3707);expect(columns.map((c:any)=>c.header)).not.toContain('CHI PHÍ ĐÃ GHI NHẬN (₫)');expect(f.summary.cost.payrollNet).toBe(100000);expect(f.summary.net).toBe(-100000);
});
it('marks missing dealer PT evidence unavailable and does not export a fabricated zero balance',async()=>{
 f.summary=dealerSummary();mount();expect(screen.getByText('Chưa có dữ liệu lương dealer PT đã xác minh.')).toBeTruthy();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});expect(f.export).toHaveBeenCalledTimes(2);
});

it('labels both dealer exports with the club name from the verified read',async()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},dealerFtLive:{scope:'current_month_provisional',asOf:'2026-11-01T01:40:00Z',period:'2026-11',gross:461538,net:413077}};
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-a']}><ClubFinanceDashboard/></MemoryRouter>);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});
 expect(f.export).toHaveBeenCalledTimes(4);
 for(const [rows] of f.export.mock.calls.slice(2))expect(rows[0].clubScope).toBe('Verified club');
});
it('labels FT as a current policy estimate and exports it separately from PT and booked P&L',async()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},dealerFtLive:{scope:'current_month_provisional',asOf:'2026-11-01T01:40:00Z',period:'2026-11',gross:461538,net:413077}};
 mount();expect(screen.getByRole('heading',{name:'Dealer FT dự tính · kỳ hiện tại chưa ghi nhận'})).toBeTruthy();expect(screen.getByText('413.077 ₫')).toBeTruthy();expect(screen.getByText(/Ca đang mở dự tính theo giờ chuẩn/)).toBeTruthy();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});expect(f.export).toHaveBeenCalledTimes(4);
 const [rows,columns,filename]=f.export.mock.calls[3];expect(screen.getByText(/chỉ gồm dealer chưa được ghi nhận trong kỳ/)).toBeTruthy();expect(columns.find((c:any)=>c.header==='CƠ SỞ DỰ TÍNH').get(rows[0])).toContain('chỉ dealer chưa được ghi nhận trong kỳ');expect(filename).toMatch(/^tai-chinh-clb_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_tat-ca-clb_[a-f0-9]{12}$/);expect(columns.find((c:any)=>c.header==='DEALER FT NET DỰ TÍNH (₫)').get(rows[0])).toBe(413077);expect(columns.find((c:any)=>c.header==='KỲ DỰ TÍNH').get(rows[0])).toBe('2026-11');expect(f.summary.cost.payrollNet).toBe(100000);expect(f.summary.net).toBe(-100000);
});
it('marks missing FT policy estimates unavailable rather than exporting a zero',async()=>{f.summary=dealerSummary();mount();expect(screen.getByText('Chưa có dữ liệu dự tính dealer FT đã xác minh.')).toBeTruthy();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});expect(f.export).toHaveBeenCalledTimes(2);});
it('waits for delayed club roles before deciding report access',()=>{
 f.rolesLoading=true;mount();expect(screen.getByRole('status')).toHaveTextContent('Đang xác minh quyền CLB');
});
it('opens the exact club and business date linked from the owner digest',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-test&from=2026-10-12&to=2026-10-12']}><ClubFinanceDashboard/></MemoryRouter>);
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-12',to:'2026-10-12',clubFilter:'club-test'});
 fireEvent.click(screen.getByRole('button',{name:'7 ngày'}));
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-26',to:'2026-11-01',clubFilter:'club-test'});
});
it('groups four verified worksheets per click and separates successive downloads',async()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},dealerFtLive:{scope:'current_month_provisional',asOf:'2026-11-01T01:40:00Z',period:'2026-11',gross:461538,net:413077}};
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-a']}><ClubFinanceDashboard/></MemoryRouter>);
 for(let i=0;i<2;i++) await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});
 expect(f.export).toHaveBeenCalledTimes(8);
 expect(f.save).toHaveBeenCalledTimes(2);
 expect(f.export.mock.calls.slice(0,4).map(c=>c[3])).toEqual(['TỔNG HỢP THEO CLB','THEO KỲ LƯƠNG DEALER','PT DEALER HIỆN TẠI','DEALER FT DỰ TÍNH']);
 const ids=f.export.mock.calls.map(([, ,name])=>{
   expect(name).toMatch(/_verified-club_[a-f0-9]{12}$/);
   return name.slice(-12);
 });
 expect(new Set(ids.slice(0,4)).size).toBe(1);
 expect(new Set(ids.slice(4)).size).toBe(1);
 expect(ids[0]).not.toBe(ids[4]);
});

it('blocks duplicate downloads, discards a denied read and retries with newly verified costs',async()=>{
 f.summary=dealerSummary();
 let deny!:(value:null)=>void;
 f.verify.mockReturnValueOnce(new Promise(resolve=>{deny=resolve;}));
 mount();
 const button=screen.getByRole('button',{name:'Xuất Excel'});
 fireEvent.click(button);fireEvent.click(button);
 expect(f.verify).toHaveBeenCalledTimes(1);
 await act(async()=>{deny(null);});
 expect(f.export).not.toHaveBeenCalled();expect(f.save).not.toHaveBeenCalled();
 const club={clubId:'club-a',name:'Verified club',revenue:30000,cost:19000,net:11000};
 f.verify.mockResolvedValueOnce({summary:{...dealerSummary(),perClub:[club]},clubs:[{id:club.clubId,name:club.name}]});
 await act(async()=>{fireEvent.click(button);});
 expect(f.verify).toHaveBeenCalledTimes(2);
 expect(f.export.mock.calls[0][0]).toEqual([{...club,_stt:1}]);
});

it.each([[0,0,0],[0,30000,0],[0,0,30000],[-100000,-30000,0]])(
 'exports verified F&B amounts for the period (%i, %i, %i) without adding a club',
 async(fnb,fnbCogs,compCogs)=>{
  const base=dealerSummary();
  f.summary={...base,fnbAvailable:true,revenue:{...base.revenue,fnb:999}};
  const summary={...base,fnbAvailable:true,revenue:{...base.revenue,fnb},cost:{...base.cost,fnbCogs,compCogs}};
  f.verify.mockResolvedValueOnce({summary,clubs:[{id:'club-a',name:'Verified club'}]});
  mount();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));});
  expect(f.export.mock.calls[0][0]).toEqual([]);
  const sheet=f.export.mock.calls.find(c=>c[3]==='F&B THEO KỲ');
  expect(sheet).toBeDefined();
  const [rows,columns]=sheet!;
  expect(columns.map((c:any)=>c.get(rows[0]))).toEqual([
   'Tất cả CLB được quyền xem','2026-10-03','2026-11-01',fnb,fnbCogs,compCogs,
  ]);
 });
