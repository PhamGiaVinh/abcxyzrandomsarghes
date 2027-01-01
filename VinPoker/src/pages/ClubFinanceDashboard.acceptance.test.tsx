import i18n from '@/i18n';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
type SummaryFixture = Record<string, unknown> & {cost: Record<string, number>;net: number};
const f=vi.hoisted(()=>({updatedAt:undefined as number|undefined,read:vi.fn(),reload:vi.fn(),error:null as string|null,export:vi.fn(),loading:false,rolesLoading:false,admin:false,summary:null as SummaryFixture | null}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({isAdmin:f.admin,isClubAdmin:false,isClubOwner:true,rolesLoading:f.rolesLoading})}));
vi.mock('@/hooks/useClubFinanceSummary',()=>({useClubFinanceSummary:(q:unknown)=>{f.read(q);return{updatedAt:f.updatedAt,loading:f.loading,error:f.error,clubs:[],summary:f.summary,reload:f.reload};}}));
vi.mock('@/lib/exportExcel',()=>({exportToExcel:(...args:unknown[])=>f.export(...args)}));
vi.mock('recharts',()=>({ResponsiveContainer:()=>null,AreaChart:()=>null,Area:()=>null,XAxis:()=>null,YAxis:()=>null,CartesianGrid:()=>null,Tooltip:()=>null,PieChart:()=>null,Pie:()=>null,Cell:()=>null,BarChart:()=>null,Bar:()=>null}));
import ClubFinanceDashboard from './ClubFinanceDashboard';
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T17:30:00Z'));f.updatedAt=Date.now();f.error=null;f.reload.mockClear();f.read.mockReset();f.export.mockReset();f.summary=null;f.loading=false;f.rolesLoading=false;f.admin=false;});
afterEach(()=>{cleanup();vi.useRealTimers();});
const mount=()=>render(<MemoryRouter><ClubFinanceDashboard/></MemoryRouter>);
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
it('exports recorded total costs and dealer net entitlement with accurate headers',()=>{
 f.admin=true;
 f.summary={revenue:{total:200000,stakingFees:0,payoutFees:0,rake:200000,serviceFee:0,fnb:0},cost:{payrollNet:100000,fnbCogs:0,compCogs:0},net:50000,
 statusTotals:{},unpaidTotal:100000,reconciledTotal:0,aging:{d0_30:100000,d31_60:0,d61_90:0,d90p:0},trend:[],
 perClub:[{clubId:'club',name:'TEST',revenue:200000,cost:150000,net:50000}],perPeriod:[{id:'period',clubId:'club',clubName:'TEST',periodKey:'11/2026',gross:100000,net:100000,status:'locked'}]};
 const view=mount();fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));
 expect(f.export).toHaveBeenCalledTimes(1);const [rows,columns]=f.export.mock.calls[0];
 expect(columns.map((c:{header:string})=>c.header)).toContain('CHI PHÍ ĐÃ GHI NHẬN (₫)');
 expect(columns.map((c:{header:string})=>c.header)).toContain('CÒN LẠI SAU CHI PHÍ (₫)');
 expect(columns.find((c:{header:string})=>c.header==='CHI PHÍ ĐÃ GHI NHẬN (₫)').get(rows[0])).toBe(150000);
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel kỳ lương'}));
 expect(f.export).toHaveBeenCalledTimes(2);
 expect(f.export.mock.calls[1][1].map((c:{header:string})=>c.header)).toContain('LƯƠNG NET (₫)');
 expect(within(screen.getByRole('row',{name:/TỔNG/})).getByText('150.000 ₫')).toBeTruthy();
 f.loading=true;view.rerender(<MemoryRouter><ClubFinanceDashboard/></MemoryRouter>);
 expect(screen.getByText('Còn lại sau chi phí')).toBeTruthy();expect((screen.getByRole('button',{name:'Xuất Excel'}) as HTMLButtonElement).disabled).toBe(true);
 expect(screen.getByRole('button',{name:'Xuất Excel kỳ lương'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));expect(f.export).toHaveBeenCalledTimes(2);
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
it('shows current dealer PT separately and exports a current balance file without adding it to booked costs',()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707}};
 mount();fireEvent.change(screen.getByLabelText('Từ ngày'),{target:{value:'2026-09-01'}});fireEvent.change(screen.getByLabelText('Đến ngày'),{target:{value:'2026-09-30'}});
 expect(screen.getByRole('heading',{name:'Lương dealer PT chưa trả · hiện tại'})).toBeTruthy();expect(screen.getByText('Lương ghi nhận chưa trả')).toBeTruthy();expect(screen.getByText('các kỳ trong báo cáo')).toBeTruthy();expect(screen.getByText('3.707 ₫')).toBeTruthy();expect(screen.getByText(/chi phí PT được ghi nhận khi trả/)).toBeTruthy();
 fireEvent.click(screen.getByText('Lương tạm tính và số dư hiện tại'));
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel PT hiện tại'}));expect(f.export).toHaveBeenCalledTimes(1);
 const [rows,columns,filename]=f.export.mock.calls[0];expect(filename).toBe('tai-chinh-clb-luong-dealer-pt-hien-tai');expect(columns.find((c:{header:string})=>c.header==='TỔNG PT DEALER CHƯA TRẢ (₫)').get(rows[0])).toBe(3707);expect(columns.map((c:{header:string})=>c.header)).not.toContain('CHI PHÍ ĐÃ GHI NHẬN (₫)');expect(f.summary.cost.payrollNet).toBe(100000);expect(f.summary.net).toBe(-100000);
});
it('marks missing dealer PT evidence unavailable and does not export a fabricated zero balance',()=>{
 f.summary=dealerSummary();mount();expect(screen.getByText('Chưa có dữ liệu lương dealer PT đã xác minh.')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));expect(f.export).toHaveBeenCalledTimes(1);
});

it('labels FT as a current policy estimate and exports it separately from PT and booked P&L',()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},dealerFtLive:{scope:'current_month_provisional',asOf:'2026-11-01T01:40:00Z',period:'2026-11',gross:461538,net:413077}};
 mount();expect(screen.getByRole('heading',{name:'Dealer FT dự tính · kỳ hiện tại chưa ghi nhận'})).toBeTruthy();expect(screen.getByText('413.077 ₫')).toBeTruthy();expect(screen.getByText(/Ca đang mở dự tính theo giờ chuẩn/)).toBeTruthy();fireEvent.click(screen.getByText('Lương tạm tính và số dư hiện tại'));fireEvent.click(screen.getByRole('button',{name:'Xuất Excel FT dự tính'}));expect(f.export).toHaveBeenCalledTimes(1);
 const [rows,columns,filename]=f.export.mock.calls[0];expect(screen.getByText(/chỉ gồm dealer chưa được ghi nhận trong kỳ/)).toBeTruthy();expect(columns.find((c:{header:string})=>c.header==='CƠ SỞ DỰ TÍNH').get(rows[0])).toContain('chỉ dealer chưa được ghi nhận trong kỳ');expect(filename).toBe('tai-chinh-clb-du-tinh-dealer-ft-hien-tai');expect(columns.find((c:{header:string})=>c.header==='DEALER FT NET DỰ TÍNH (₫)').get(rows[0])).toBe(413077);expect(columns.find((c:{header:string})=>c.header==='KỲ DỰ TÍNH').get(rows[0])).toBe('2026-11');expect(f.summary.cost.payrollNet).toBe(100000);expect(f.summary.net).toBe(-100000);
});
it('marks missing FT policy estimates unavailable rather than exporting a zero',()=>{f.summary=dealerSummary();mount();expect(screen.getByText('Chưa có dữ liệu dự tính dealer FT đã xác minh.')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Xuất Excel'}));expect(f.export).toHaveBeenCalledTimes(1);});
it('waits for delayed club roles before deciding report access',()=>{
 f.rolesLoading=true;mount();expect(screen.getByRole('status')).toHaveTextContent('Đang xác minh quyền CLB');
});
it('opens the exact club and business date linked from the owner digest',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/finance?club=club-test&from=2026-10-12&to=2026-10-12']}><ClubFinanceDashboard/></MemoryRouter>);
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-12',to:'2026-10-12',clubFilter:'club-test'});
 fireEvent.click(screen.getByRole('button',{name:'7 ngày'}));
 expect(f.read).toHaveBeenLastCalledWith({from:'2026-10-26',to:'2026-11-01',clubFilter:'club-test'});
});

it('offers a safe recovery after load failure and hides technical detail and placeholders',()=>{
 f.error='PRIVATE SQL DETAIL';
 const {container}=mount();
 expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('financeRead.unavailable'));
 expect(container.textContent).not.toContain('PRIVATE SQL DETAIL');
 expect(container.querySelector('.animate-pulse')).toBeNull();
 expect(screen.getByRole('button',{name:'Xuất Excel'})).toBeDisabled();
 fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));
 expect(f.reload).toHaveBeenCalledTimes(1);
});
it('opens the date fields on invalid dates and shows a correction instead of retrying the same range',()=>{
 f.error='FINANCE_SUMMARY_INVALID: calendar range';
 mount();
 expect(screen.getByRole('alert')).toHaveTextContent('Ngày bắt đầu');
 expect(screen.getByLabelText('Từ ngày').closest('details')).toHaveAttribute('open');
 expect(within(screen.getByRole('alert')).queryByRole('button')).toBeNull();
});
it.each(['vi','en','ja','ko','th','zh-CN'])('localizes the report controls and date shortcuts in %s',async language=>{
 try {
  await i18n.changeLanguage(language);
  mount();
  const t=i18n.getFixedT(language);
  for(const key of ['filters','export','edit','days','from','to'])expect(i18n.getResource(language,'translation','financeFilters.'+key)).toBeTruthy();
  expect(screen.getByRole('region',{name:t('financeFilters.filters')})).toBeVisible();
  expect(screen.getByRole('button',{name:t('financeFilters.export')})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:t('financeFilters.days',{n:7})}));
  expect(f.read).toHaveBeenLastCalledWith({clubFilter:'all',from:'2026-10-26',to:'2026-11-01'});
 } finally {cleanup();await i18n.changeLanguage('vi');}
});

it('translates live details without changing recorded figures, period or payroll status on language change',async()=>{
 f.summary={...dealerSummary(),fnbAvailable:true,
  dealerFtLive:{period:'2026-11',gross:480000,net:413077},
  dealerLive:{ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707},
  staffLive:{ftPeriod:'2026-11',ftProvisionalGross:990000,ftProvisionalNet:890000,ptUnpaidBalance:50123},
  perClub:[{clubId:'a',name:'CLB A',cost:100000,revenue:0,net:-100000}],
  perPeriod:[{id:'p',clubId:'a',clubName:'CLB A',periodKey:'2026-10',gross:110000,net:100000,status:'approved'}],
  statusTotals:{approved:100000}};
 const {container}=mount();
 const query=f.read.mock.calls.at(-1)?.[0];
 const labels=['payroll','openPay','staffTitle','ftTitle','ptTitle','revenueMix','events','food','payState','aging','byClub','periods','approved'];
 try {
  for(const language of ['en','ja','ko','zh-CN','th','vi']){
   await act(async()=>{await i18n.changeLanguage(language)});
   for(const label of labels) {
    const expected=i18n.getResource(language,'translation','financeDetails.'+label);
    expect(expected,label+' in '+language).toBeTruthy();
    expect(container.textContent).toContain(expected);
   }
   expect(container.textContent).not.toContain('{{');
   if(language!=='vi')expect(container.textContent).not.toMatch(/Chưa chốt|Lương dealer|Chi phí lương|Đã duyệt|giá vốn|Giải đấu/);
   expect(screen.getByText('413.077 ₫')).toBeTruthy();
   expect(screen.getByText('3.707 ₫')).toBeTruthy();
   expect(container.textContent).toContain('2026-11');
   expect(f.read).toHaveBeenLastCalledWith(query);
   expect(f.summary.net).toBe(-100000);
   expect(f.export).not.toHaveBeenCalled();
  }
 } finally {cleanup(); await i18n.changeLanguage('vi');}
});

it('keeps signed payroll figures visible without a chart hover or plotting a negative slice',()=>{
 f.summary={...dealerSummary(),statusTotals:{approved:987000,reconciled:-10000}};
 mount();
 const legend=screen.getByRole('list',{name:'Trạng thái bảng lương'});
 expect(within(legend).getByText('987.000 ₫')).toBeVisible();
 expect(within(legend).getByText('-10.000 ₫')).toBeVisible();
 expect(within(legend).getAllByRole('listitem')).toHaveLength(2);
});

it.each([undefined, -1, 15000, 16000])('blocks Excel for unverified snapshot age %s',age=>{
 f.summary=dealerSummary();
 f.updatedAt=age===undefined?undefined:Date.now()-age;
 mount();
 const button=screen.getByRole('button',{name:'Xuất Excel'});
 expect(button).toBeDisabled();
 fireEvent.click(button);
 expect(f.export).not.toHaveBeenCalled();
});
it('checks freshness at click even before the stale timer can render',()=>{
 f.summary=dealerSummary();
 mount();
 const button=screen.getByRole('button',{name:'Xuất Excel'});
 expect(button).toBeEnabled();
 vi.setSystemTime(Date.now()+15000);
 fireEvent.click(button);
 expect(f.export).not.toHaveBeenCalled();
});
it('disables Excel at expiry and immediately on disconnect',()=>{
 vi.useRealTimers();
 vi.useFakeTimers();
 f.updatedAt=Date.now();
 f.summary=dealerSummary();
 const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(true);
 const view=mount();
 try{
  const button=screen.getByRole('button',{name:'Xuất Excel'});
  expect(button).toBeEnabled();
  online.mockReturnValue(false);
  fireEvent(window,new Event('offline'));
  expect(button).toBeDisabled();
  online.mockReturnValue(true);
  fireEvent(window,new Event('online'));
  act(()=>vi.advanceTimersByTime(15000));
  expect(button).toBeDisabled();
 }finally{view.unmount();online.mockRestore()}
});

it('rejects stale dealer downloads on click even before the freshness timer renders',()=>{
 f.summary={...dealerSummary(),dealerLive:{scope:'current_outstanding',asOf:'2026-11-01T01:40:00Z',ptActiveUnfinalizedBalance:1207,ptFinalizedUnpaidBalance:2500,ptTotalUnpaid:3707}};
 mount();
 fireEvent.click(screen.getByText('Lương tạm tính và số dư hiện tại'));
 const pt=screen.getByRole('button',{name:'Xuất Excel PT hiện tại'});
 expect(pt).toBeEnabled();
 expect(screen.queryByRole('button',{name:'Xuất Excel FT dự tính'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Xuất Excel kỳ lương'})).toBeNull();
 vi.setSystemTime(Date.now()+15000);
 fireEvent.click(pt);
 expect(f.export).not.toHaveBeenCalled();
});

it('identifies identical payroll months by club and lets the owner drill into the exported scope',()=>{
 const perClub=['A','B'].map(clubId=>({clubId,name:'CLB '+clubId,revenue:0,cost:50000,net:-50000}));
 const perPeriod=perClub.map(c=>({id:'p'+c.clubId,clubId:c.clubId,clubName:c.name,periodKey:'2026-10',gross:55000,net:50000,status:'approved'}));
 f.summary={...dealerSummary(),perClub,perPeriod};
 mount();
 const rows=screen.getAllByText('2026-10').map(cell=>cell.closest('tr')!);
 expect(rows.map(row=>row.cells[0].textContent)).toEqual(['CLB A','CLB B']);
 fireEvent.click(screen.getByRole('button',{name:'Xuất Excel kỳ lương'}));
 expect(f.export.mock.calls[0][0].map((row:{clubName:string})=>row.clubName)).toEqual(['CLB A','CLB B']);
 fireEvent.click(screen.getByRole('button',{name:'CLB B'}));
 expect(f.read).toHaveBeenLastCalledWith({clubFilter:'B',from:'2026-10-03',to:'2026-11-01'});
});
