import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {Link,MemoryRouter,Route,Routes} from 'react-router-dom';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rolesLoading:false,owner:true,requests:false,panel:vi.fn(),read:vi.fn(),write:vi.fn(),pendingInput:null as any,clubError:false,clubs:[{id:'club-a',name:'LOCAL TEST A'}],summary:{data:undefined as any,isError:true,isLoading:false,isFetching:false,refetch:vi.fn()}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({loading:false,rolesLoading:f.rolesLoading,isClubOwner:f.owner})}));
const access=vi.hoisted(()=>({loading:false,error:false,facets:[] as string[]}));
vi.mock('@/hooks/useOperationalCapabilities',()=>({useOperationalCapabilities:()=>({...access,hasFacet:(facet:string)=>access.facets.includes(facet)})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{clubExpenses:true,get clubExpenseRequestsV1(){return f.requests;}}}));
vi.mock('@/components/club-expenses/ExpenseRequestsPanel',()=>({ExpenseRequestsPanel:(props:any)=>{f.panel(props);return <button onClick={()=>props.onOpenLedger({expenseId:'receipt-test',incurredAt:'2026-11-30T17:30:00Z'})}>Mở chứng từ TEST</button>;}}));
vi.mock('@/lib/clubExpenses/dataSource',()=>({clubExpensesSource:()=> 'live'}));
vi.mock('@/hooks/clubExpenses/useExpenseClubs',()=>({useExpenseClubs:(_source:unknown,requested:boolean)=>({data:requested?f.clubs:undefined,isLoading:false,isError:f.clubError,refetch:vi.fn()})}));
vi.mock('@/hooks/clubExpenses/useClubExpenses',()=>({useClubExpenses:(...args:unknown[])=>{f.read(...args);return f.summary;},useRecordClubExpense:()=>({isPending:false,mutateAsync:f.write,pendingInput:f.pendingInput,contextKey:'LOCAL_TEST'})}));
import ClubExpenses from './ClubExpenses';
beforeEach(()=>{access.loading=false;access.error=false;access.facets=[];f.rolesLoading=false;f.owner=true;f.requests=false;f.panel.mockReset();f.read.mockReset();f.write.mockReset();f.pendingInput=null;f.clubError=false;f.clubs=[{id:'club-a',name:'LOCAL TEST A'}];f.summary={data:undefined,isError:true,isLoading:false,isFetching:false,refetch:vi.fn()};});
afterEach(()=>{cleanup();vi.useRealTimers();});
const mount=()=>render(<MemoryRouter><ClubExpenses/></MemoryRouter>);
it('opens the exact club and Vietnam month linked from the owner report',()=>{
 f.clubs.push({id:'club-b',name:'LOCAL TEST B'});render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-b&month=2026-10']}><ClubExpenses/></MemoryRouter>);
 expect(f.read).toHaveBeenLastCalledWith('live','club-b','2026-09-30T17:00:00.000Z','2026-10-31T17:00:00.000Z');
});
it('does not substitute another club when the linked club is not currently verified',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-unverified&month=2026-10']}><ClubExpenses/></MemoryRouter>);expect(f.read.mock.calls.at(-1)?.[1]).toBeNull();expect(screen.queryByRole('button',{name:'Ghi chi phí'})).toBeNull();
});
it('applies a new linked month when navigation reuses the mounted ledger page',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-a&month=2026-10']}><Link to='/club/admin/expenses?club=club-a&month=2026-11'>TEST next linked month</Link><ClubExpenses/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'Tháng trước'}));expect(f.read.mock.calls.at(-1)?.[2]).toBe('2026-08-31T17:00:00.000Z');
 fireEvent.click(screen.getByRole('link',{name:'TEST next linked month'}));expect(f.read).toHaveBeenLastCalledWith('live','club-a','2026-10-31T17:00:00.000Z','2026-11-30T17:00:00.000Z');
});
it('rejects an invalid linked month without reading another financial period',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-a&month=2026-13']}><ClubExpenses/></MemoryRouter>);
 expect(f.read.mock.calls.at(-1)?.[1]).toBeNull();expect(screen.getByRole('alert').textContent).toContain('Tháng trong liên kết không hợp lệ');expect(screen.queryByRole('button',{name:'Ghi chi phí'})).toBeNull();
});
it('waits for verified roles on a persisted-session direct route instead of redirecting its owner',()=>{
 f.rolesLoading=true;f.owner=false;
 const page=()=> <MemoryRouter initialEntries={['/club/admin/expenses']}><Routes><Route path='/club/admin/expenses' element={<ClubExpenses/>}/><Route path='/club/admin' element={<p>TEST unauthorized redirect</p>}/></Routes></MemoryRouter>;
 const v=render(page());expect(screen.queryByText('TEST unauthorized redirect')).toBeNull();
 f.rolesLoading=false;f.owner=true;v.rerender(page());expect(screen.getByRole('heading',{name:'Sổ chi phí'})).toBeTruthy();
});
const directExpenseRoute=()=> <MemoryRouter initialEntries={['/club/admin/expenses?club=club-a']}><Routes><Route path='/club/admin/expenses' element={<ClubExpenses/>}/><Route path='/club/admin' element={<p>TEST unauthorized redirect</p>}/></Routes></MemoryRouter>;
it('keeps the accountant direct link while operational membership resolves after base roles',()=>{
 f.owner=false;access.loading=true;
 const view=render(directExpenseRoute());
 expect(screen.queryByText('TEST unauthorized redirect')).toBeNull();
 expect(screen.queryByRole('heading',{name:'Sổ chi phí'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Ghi chi phí'})).toBeNull();
 expect(f.read.mock.calls.at(-1)?.[1]).toBeNull();
 access.loading=false;access.facets=['can_accountant'];view.rerender(directExpenseRoute());
 expect(screen.getByRole('heading',{name:'Sổ chi phí'})).toBeTruthy();
});
it('opens the direct link for verified cashier membership before the nav role arrives',()=>{
 f.owner=false;access.facets=['can_cashier'];render(directExpenseRoute());
 expect(screen.getByRole('heading',{name:'Sổ chi phí'})).toBeTruthy();
});
it('keeps failed membership verification explicit instead of redirecting as unauthorized',()=>{
 f.owner=false;access.error=true;render(directExpenseRoute());
 expect(screen.queryByText('TEST unauthorized redirect')).toBeNull();
 expect(screen.getByRole('alert').textContent).toContain('Chưa xác minh được quyền truy cập sổ chi phí');
 expect(screen.queryByRole('button',{name:'Ghi chi phí'})).toBeNull();
});
it('still redirects a verified non-member without a local role',()=>{
 f.owner=false;render(directExpenseRoute());
 expect(screen.getByText('TEST unauthorized redirect')).toBeTruthy();
});
it('does not turn an accountant capability into membership of another linked club',()=>{
 f.owner=false;access.facets=['can_accountant'];
 render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-b']}><ClubExpenses/></MemoryRouter>);
 expect(screen.getByRole('heading',{name:'Sổ chi phí'})).toBeTruthy();
 expect(f.read.mock.calls.at(-1)?.[1]).toBeNull();
 expect(screen.queryByRole('button',{name:'Ghi chi phí'})).toBeNull();
});
it('leaves the pending request workflow unmounted while its flag is off',()=>{
 mount();expect(f.panel).not.toHaveBeenCalled();expect(screen.queryByRole('button',{name:'Đề nghị chi phí'})).toBeNull();
});
it('opens the receipt in the same club and Vietnam accounting month and focuses its actual ledger row',async()=>{
 f.requests=true;
 f.summary={...f.summary,isError:false,data:{rows:[{id:'receipt-test',category:'misc',amountVnd:10000,paymentStatus:'paid',paymentSource:'cash',description:'LOCAL TEST receipt',incurredAt:'2026-11-30T17:30:00Z'}],totalVnd:10000,paidVnd:10000,unpaidVnd:0}};
 mount();fireEvent.click(screen.getByRole('button',{name:'Đề nghị chi phí'}));
 expect(f.panel.mock.calls.at(-1)?.[0].clubId).toBe('club-a');
 fireEvent.click(screen.getByRole('button',{name:'Mở chứng từ TEST'}));
 expect(f.read).toHaveBeenLastCalledWith('live','club-a','2026-11-30T17:00:00.000Z','2026-12-31T17:00:00.000Z');
 await waitFor(()=>expect(document.activeElement?.getAttribute('data-expense-id')).toBe('receipt-test'));
 expect(screen.queryByRole('button',{name:'Mở chứng từ TEST'})).toBeNull();
});
it('reports a receipt not yet observed in the ledger instead of claiming successful handoff',()=>{
 f.requests=true;f.summary={...f.summary,isError:false,data:{rows:[],totalVnd:0,paidVnd:0,unpaidVnd:0}};
 mount();fireEvent.click(screen.getByRole('button',{name:'Đề nghị chi phí'}));fireEvent.click(screen.getByRole('button',{name:'Mở chứng từ TEST'}));
 expect(screen.getByRole('status').textContent).toContain('Chưa quan sát được chứng từ');
 fireEvent.click(screen.getByRole('button',{name:'Tải lại sổ'}));expect(f.summary.refetch).toHaveBeenCalledTimes(1);
});
it('does not render a failed expense read as verified zero or empty history',()=>{
 mount();expect(screen.getByRole('alert').textContent).toContain('Không xác minh được sổ chi phí');expect(screen.queryByText('Chưa có chi phí trong tháng này.')).toBeNull();expect(screen.getAllByText('Chưa xác minh')).toHaveLength(4);expect((screen.getByRole('button',{name:'Ghi chi phí'}) as HTMLButtonElement).disabled).toBe(true);
});
it('does not claim no memberships when the club list read fails',()=>{
 f.clubError=true;f.clubs=[];mount();expect(screen.getByRole('alert').textContent).toContain('Không tải được danh sách CLB');expect(screen.queryByText(/Bạn chưa có CLB/)).toBeNull();
});
it('queries the Vietnam month using a half-open interval at UTC year rollover',()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-31T17:30:00Z'));mount();expect(f.read).toHaveBeenLastCalledWith('live','club-a','2026-12-31T17:00:00.000Z','2027-01-31T17:00:00.000Z');expect((screen.getByLabelText('Ngày') as HTMLInputElement).value).toBe('2027-01-01');
});
it('drops a selected club when it disappears from current membership evidence',()=>{
 const v=mount();f.clubs=[{id:'club-b',name:'LOCAL TEST B'}];v.rerender(<MemoryRouter><ClubExpenses/></MemoryRouter>);expect(f.read.mock.calls.at(-1)?.[1]).toBe('club-b');
});
const verified=()=>{f.summary={...f.summary,isError:false,data:{rows:[],totalVnd:0,paidVnd:0,unpaidVnd:0}};};
const draft=()=>{fireEvent.change(screen.getByLabelText('Số tiền'),{target:{value:'10000'}});fireEvent.change(screen.getByLabelText('Mô tả'),{target:{value:'LOCAL TEST draft'}});};
it('retains the draft until a confirmed asynchronous receipt and prevents double submit',async()=>{
 verified();let resolve!:(v:unknown)=>void;f.write.mockReturnValue(new Promise(r=>{resolve=r;}));mount();draft();const form=screen.getByLabelText('Số tiền').closest('form')!;fireEvent.submit(form);fireEvent.submit(form);expect(f.write).toHaveBeenCalledTimes(1);expect((screen.getByLabelText('Số tiền') as HTMLInputElement).value).toBe('10000');await act(async()=>{resolve({status:'ok'});});await waitFor(()=>expect((screen.getByLabelText('Số tiền') as HTMLInputElement).value).toBe(''));
});
it('retains entered values and shows an explicit unknown-outcome message on failure',async()=>{
 verified();f.write.mockRejectedValue(Error('Chưa xác minh giao dịch'));mount();draft();fireEvent.submit(screen.getByLabelText('Số tiền').closest('form')!);await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('Chưa xác minh'));expect((screen.getByLabelText('Số tiền') as HTMLInputElement).value).toBe('10000');expect((screen.getByLabelText('Mô tả') as HTMLTextAreaElement).value).toBe('LOCAL TEST draft');
});
it('restores an unresolved journal draft after reload',()=>{
 verified();f.pendingInput={category:'misc',amountVnd:12345,incurredAt:'2026-10-30T12:00:00+07:00',description:'UNCONFIRMED TEST',paymentStatus:'unpaid',paymentSource:null};mount();expect((screen.getByLabelText('Số tiền') as HTMLInputElement).value).toBe('12345');expect((screen.getByLabelText('Ngày') as HTMLInputElement).value).toBe('2026-10-30');expect(screen.getByText(/Có lần ghi chưa xác minh/)).toBeTruthy();
});

it('keeps embedded expenses in the selected club and clears the scope after membership loss', () => {
  f.clubs.push({id:'club-b',name:'LOCAL TEST B'});
  const view = render(<MemoryRouter><ClubExpenses embedded scopedClubId="club-b" /></MemoryRouter>);
  expect(f.read.mock.calls.at(-1)?.[1]).toBe('club-b');

  f.clubs = f.clubs.filter((club) => club.id !== 'club-b');
  view.rerender(<MemoryRouter><ClubExpenses embedded scopedClubId="club-b" /></MemoryRouter>);
  expect(f.read.mock.calls.at(-1)?.[1]).toBeNull();
  expect(screen.queryByRole('button', {name:'Ghi chi phí'})).toBeNull();
});
it.each([['100000',100000],['100.000',100000],['1.000.000',1000000],['-100.000',-100000]])('submits Vietnamese VND %s accurately',async(input,expected)=>{
 verified();f.write.mockResolvedValue({status:'ok'});mount();draft();
 fireEvent.change(screen.getByLabelText('Số tiền'),{target:{value:input}});
 await act(async()=>fireEvent.submit(screen.getByLabelText('Số tiền').closest('form')!));
 expect(f.write.mock.calls[0]?.[0].amountVnd).toBe(expected);
});
it.each(['1e5','10.00','1.5','9007199254740992'])('rejects ambiguous VND %s',async(input)=>{
 verified();mount();draft();fireEvent.change(screen.getByLabelText('Số tiền'),{target:{value:input}});
 await act(async()=>fireEvent.submit(screen.getByLabelText('Số tiền').closest('form')!));
 expect(f.write).not.toHaveBeenCalled();
});
it('shows the posted payment source in Vietnamese on each expense row',()=>{
 verified();
 f.summary.data.rows=['cash','bank',null].map((paymentSource,i)=>({id:String(i),category:'misc',description:'Receipt '+i,amountVnd:10000,incurredAt:'2026-12-27T02:00:00Z',paymentStatus:'paid',paymentSource}));
 mount();
 const row=(i:number)=>screen.getByText('Receipt '+i).parentElement!.textContent;
 expect(row(0)).toContain('Tiền mặt');
 expect(row(1)).toContain('Chuyển khoản');
 expect(row(2)).not.toMatch(/Tiền mặt|Chuyển khoản/);
});

it('opens the exact owner period across months with an exclusive Vietnam end boundary',()=>{
 render(<MemoryRouter initialEntries={['/club/admin/expenses?club=club-a&reportFrom=2026-10-31&reportTo=2026-11-02']}><ClubExpenses/></MemoryRouter>);
 expect(f.read).toHaveBeenLastCalledWith('live','club-a','2026-10-30T17:00:00.000Z','2026-11-02T17:00:00.000Z');
 expect(screen.getByText('2026-10-31 – 2026-11-02')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Tháng sau'})).toBeNull();
 expect(screen.queryByRole('heading',{name:'Ghi chi phí'})).toBeNull();
});
it.each(['club=club-a&reportFrom=2026-02-30&reportTo=2026-03-03','club=club-a&reportFrom=2026-03-03','club=club-a&reportFrom=2026-03-03&reportTo=2026-02-28','reportFrom=2026-03-03&reportTo=2026-03-03','club=club-a&month=2026-03&reportFrom=2026-03-03&reportTo=2026-03-03'])('never substitutes another period or club for %s',query=>{
 render(<MemoryRouter initialEntries={['/club/admin/expenses?'+query]}><ClubExpenses/></MemoryRouter>);
 expect(f.read.mock.calls.every(call=>call[1]===null)).toBe(true);
 expect(screen.getByRole('alert')).toHaveTextContent('Kỳ báo cáo không hợp lệ');
});

it('keeps the complete ledger ID on its own row and distinguishes bank recording from statement matching', () => {
 verified();
 const ids = ['11111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111102'];
 f.summary.data.rows = ids.map((id, i) => ({
  id, category:'misc', description:'Cùng nội dung', amountVnd:53000, incurredAt:'2026-12-27T02:00:00Z',
  paymentStatus:'paid', paymentSource:i === 0 ? 'bank' : 'cash',
 }));
 mount();
 const details = screen.getAllByText('Chi tiết chứng từ');
 expect(details).toHaveLength(2);
 for (const [i, id] of ids.entries()) {
  const row = document.querySelector('[data-expense-id="' + id + '"]')!;
  expect(row.textContent).toContain(id);
  expect(row.textContent).not.toContain(ids[1-i]);
  expect(row.textContent?.includes('sao kê')).toBe(i === 0);
 }
 expect(f.write).not.toHaveBeenCalled();
});
