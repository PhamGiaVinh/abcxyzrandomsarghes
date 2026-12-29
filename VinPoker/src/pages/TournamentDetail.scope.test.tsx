import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {StrictMode} from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({id:'a',actor:'actor',dynamic:false,receipt:vi.fn(),read:vi.fn(),rpc:vi.fn(),signals:[] as AbortSignal[],events:[] as Array<()=>void>,tables:[] as string[]}));
vi.mock('@/components/tournament/seat/buyinReceipt',()=>({fetchBuyinReceipt:h.receipt}));
vi.mock('react-router-dom',()=>({useParams:()=>({id:h.id}),useNavigate:()=>vi.fn(),useSearchParams:()=>[new URLSearchParams()],Link:({children}:{children:React.ReactNode})=><span>{children}</span>}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,values?:{n:number}|string)=>typeof values==='string'?values:key==='tournamentDetail.registrationCount'?`Registrations ${values?.n}`:key})}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.actor?{id:h.actor}:null})}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{get dynamicReentry(){return h.dynamic;}}}));
vi.mock('@/components/TournamentRegisterModal',()=>({TournamentRegisterModal:({open,mode,existingIntentId}:{open:boolean;mode:string;existingIntentId?:string})=>open?<p data-testid="registration-modal" data-mode={mode} data-intent={existingIntentId}/>:null}));
vi.mock('@/components/LivestreamPlayer',()=>({LivestreamPlayer:()=>null}));
vi.mock('@/components/BackButton',()=>({BackButton:()=>null}));
vi.mock('@/components/FomoPrice',()=>({FomoPrice:()=>null}));
vi.mock('@/components/LiveStateBanner',()=>({LiveStateBanner:()=>null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>{const value=Promise.resolve(h.rpc(...args));return Object.assign(value,{abortSignal:()=>value});},from:(table:string)=>{
 const filters:Record<string,unknown>={};const q={select:()=>q,eq:(key:string,value:unknown)=>{filters[key]=value;return q;},in:()=>q,is:(key:string,value:unknown)=>{filters[`is:${key}`]=value;return q;},not:(key:string,op:string)=>{filters[`not:${key}`]=op;return q;},order:()=>q,limit:()=>q,maybeSingle:()=>q,
 abortSignal:(signal:AbortSignal)=>{h.signals.push(signal);return q;},then:(resolve:(v:unknown)=>unknown,reject?:(v:unknown)=>unknown)=>Promise.resolve(h.read(table,filters)).then(resolve,reject)};return q;
},channel:()=>{const channel={on:(_event:unknown,filter:{table:string},callback:()=>void)=>{h.tables.push(filter.table);h.events.push(callback);return channel;},subscribe:()=>channel};return channel;},removeChannel:vi.fn()}}));
import TournamentDetail from './TournamentDetail';
beforeEach(()=>{h.receipt.mockReset().mockResolvedValue(queued);h.id='a';h.actor='actor';h.dynamic=false;h.signals=[];h.events=[];h.tables=[];h.rpc.mockReset().mockImplementation(async(name:string)=>name==='get_my_open_buyin_intent_v1'?{data:{player_id:h.actor,tournament_id:h.id,intent_id:null},error:null}:({data:{ok:true,tournament_id:h.id,registration_count:8,source:'canonical_registration_v1'},error:null}));h.read.mockReset().mockImplementation(async(table:string,filters:Record<string,unknown>)=>({data:table==='tournaments'?{id:filters.id,name:`Tour ${filters.id}`,status:'upcoming',buy_in:100000,starting_stack:20000,start_time:'2026-10-21T10:00:00+07:00'}:null,count:0,error:null}));});
afterEach(()=>{cleanup();vi.useRealTimers();});
it('does not replace the current tournament with a late prior tournament',async()=>{
 const normal=h.read.getMockImplementation()!;let resolve!:(v:unknown)=>void;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournaments'&&filters.id==='a'?new Promise(r=>{resolve=r;}):normal(table,filters));
 const view=render(<TournamentDetail/>);await waitFor(()=>expect(h.read).toHaveBeenCalled());
 h.id='b';view.rerender(<TournamentDetail/>);await screen.findByRole('heading',{name:'Tour b'});
 await act(async()=>{resolve({data:{id:'a',name:'Old private a',status:'upcoming',start_time:'2026-10-21'},error:null});});
 expect(screen.getByRole('heading',{name:'Tour b'})).toBeTruthy();expect(screen.queryByText('Old private a')).toBeNull();
});
it('shows read failure instead of claiming a tournament does not exist and can retry',async()=>{
 h.read.mockResolvedValueOnce({data:null,error:{message:'503'}});render(<TournamentDetail/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được thông tin giải');
 expect(screen.queryByText('tournamentDetail.notFound')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));await screen.findByRole('heading',{name:'Tour a'});
});
it('removes prior account registration status immediately on logout',async()=>{
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournament_registrations'?Promise.resolve({data:{id:'reg',status:'confirmed'},error:null}):normal(table,filters));
 const view=render(<TournamentDetail/>);await screen.findByRole('button',{name:/registeredCheckin/});
 h.actor='';view.rerender(<TournamentDetail/>);
 await screen.findByRole('button',{name:'tournamentDetailPage.registerTournament'});
 expect(screen.queryByRole('button',{name:/registeredCheckin/})).toBeNull();
});
it('does not substitute zero for an unavailable registration count',async()=>{
 h.rpc.mockResolvedValueOnce({data:{ok:true,tournament_id:'a',registration_count:null,source:'canonical_registration_v1'},error:null});
 render(<TournamentDetail/>);await screen.findByRole('alert');
 expect(screen.queryByRole('button',{name:'tournamentDetailPage.registerTournament'})).toBeNull();
});
it('shows the server aggregate8 even when the legacy count/manual counter are zero',async()=>{
 render(<TournamentDetail/>);await screen.findByText('Registrations 8');
 expect(h.rpc).toHaveBeenCalledWith('get_public_tournament_registration_summary_v1',{p_tournament_id:'a'});
 expect(h.read.mock.calls.some(([table])=>table==='stack_registrations')).toBe(false);
});
it.each([null,{ok:true,tournament_id:'other',registration_count:8,source:'canonical_registration_v1'},
 {ok:true,tournament_id:'a',registration_count:-1,source:'canonical_registration_v1'},
 {ok:true,tournament_id:'a',registration_count:1.5,source:'canonical_registration_v1'},
 {ok:true,tournament_id:'a',registration_count:8,source:'unknown'}])('rejects an unverified aggregate %j without falling back to legacy zero',async(data)=>{
 h.rpc.mockResolvedValueOnce({data,error:null});render(<TournamentDetail/>);await screen.findByRole('alert');
 expect(screen.queryByText('Registrations 0')).toBeNull();
});
it('shows an unavailable aggregate RPC as a read error, not zero',async()=>{
 h.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'missing RPC'}});
 render(<TournamentDetail/>);await screen.findByRole('alert');expect(screen.queryByText('Registrations 0')).toBeNull();
});
it('does not offer a new registration when its existing registration read fails',async()=>{
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournament_registrations'?Promise.resolve({data:null,error:{message:'503'}}):normal(table,filters));
 render(<TournamentDetail/>);await screen.findByRole('alert');
 expect(screen.queryByRole('button',{name:'tournamentDetailPage.registerTournament'})).toBeNull();
});
it('shows not-found only after a successful absent tournament response',async()=>{
 h.read.mockResolvedValueOnce({data:null,error:null});render(<TournamentDetail/>);
 await screen.findByText('tournamentDetail.notFound');expect(screen.queryByRole('alert')).toBeNull();expect(h.read).toHaveBeenCalledTimes(1);
});
it('bounds hanging reads, aborts transport and ignores a late result',async()=>{
 vi.useFakeTimers();let resolve!:(value:unknown)=>void;
 h.read.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 render(<TournamentDetail/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
 expect(screen.getByRole('alert')).toHaveTextContent('Không tải được thông tin giải');
 expect(h.signals[0]?.aborted).toBe(true);
 await act(async()=>{resolve({data:{id:'a',name:'Late tour'},error:null});});
 expect(screen.queryByRole('heading',{name:'Late tour'})).toBeNull();
});
it('coalesces realtime bursts behind the current canonical read',async()=>{
 let resolve!:(value:unknown)=>void;h.read.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 render(<TournamentDetail/>);await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(1));
 await act(async()=>{h.events[1]();h.events[1]();h.events[1]();});
 expect(h.read).toHaveBeenCalledTimes(1);
 await act(async()=>{resolve({data:{id:'a',name:'Initial a',status:'upcoming',start_time:'2026-10-21'},error:null});});
 await screen.findByRole('heading',{name:'Tour a'});
 expect(h.read.mock.calls.filter(([table])=>table==='tournaments')).toHaveLength(2);
});
it('recovers correctly through StrictMode effect cleanup and setup',async()=>{
 render(<StrictMode><TournamentDetail/></StrictMode>);
 await screen.findByRole('heading',{name:'Tour a'});
});
it('does not require an unused private legacy registration lookup',async()=>{
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='stack_registrations'&&filters.user_id?Promise.resolve({data:null,error:{message:'legacy unavailable'}}):normal(table,filters));
 render(<TournamentDetail/>);await screen.findByRole('button',{name:'tournamentDetailPage.registerTournament'});
 expect(h.read.mock.calls.some(([table,filters])=>table==='stack_registrations'&&filters.user_id)).toBe(false);
});
const queued = {registration_id:'reg',status:'pending',payment_state:'unverified',total_pay:560000,received_amount:null,receipt_code:null};
const paid = {...queued,payment_state:'paid_waiting_seat',received_amount:510000,total_pay:510000,remaining_amount:0};
function pendingRegistration(used_free_rake?:boolean){
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournament_registrations'
  ?Promise.resolve({data:{id:'reg',status:'pending',used_free_rake},error:null}):normal(table,filters));
}
it.each([50000,0])('shows only outstanding server surplus while waiting for a seat (%s)',async unallocated=>{
 pendingRegistration();
 h.receipt.mockResolvedValue({...paid,funding:{intent_id:'intent',received:560000,applied:510000,unallocated,
  returned_unallocated_amount:50000-unallocated,refunded_amount:0,net_received:510000+unallocated,net_applied:510000}});
 render(<TournamentDetail/>);
 await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
 expect(screen.getByText(/tournamentRegister.fundingApplied/)).toHaveTextContent(/510\.000\s*₫/);
 const line=screen.queryByText(/tournamentRegister.fundingSurplus/);
 if(unallocated)expect(line).toHaveTextContent(/50\.000\s*₫/);
 else expect(line).toBeNull();
});
it.each([true,false])('shows the committed waiver %s for a funded waiting registration',async awarded=>{
 pendingRegistration(awarded);
 h.receipt.mockResolvedValue({...paid,funding:{intent_id:'intent',unallocated:0}});
 render(<TournamentDetail/>);
 await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
 expect(screen.getByText(awarded?'tournamentRegister.quoteRakeWaived':'tournamentRegister.quoteRakeNotWaived')).toBeTruthy();
 expect(screen.getAllByText(/quoteRake/)).toHaveLength(1);
});
it('does not infer a waiver from a legacy payment',async()=>{
 pendingRegistration(false);h.receipt.mockResolvedValue(paid);
 render(<TournamentDetail/>);
 await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
 expect(screen.queryByText(/quoteRake/)).toBeNull();
 expect(screen.queryByText(/tournamentRegister.fundingApplied/)).toBeNull();
});
it('shows the server-paid waiting seat instead of offering a second payment for a pending row',async()=>{
 pendingRegistration();h.receipt.mockResolvedValue(paid);
 render(<TournamentDetail/>);
 expect(await screen.findByText(/Đã đăng ký.*chờ xếp ghế/)).toBeTruthy();
 expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg'});
 expect(screen.queryByRole('button',{name:/continuePayment|Hàng chờ đăng ký/})).toBeNull();
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it.each([queued,{...queued,payment_state:'partial',received_amount:510000,remaining_amount:50000}])('keeps a waiting request accessible after a fresh receipt read ($payment_state)',async receipt=>{
 pendingRegistration();h.receipt.mockResolvedValue(receipt);render(<TournamentDetail/>);
 fireEvent.click(await screen.findByRole('button',{name:/Hàng chờ đăng ký/}));
 expect(await screen.findByTestId('registration-modal')).toHaveAttribute('data-mode','register');
 expect(h.receipt).toHaveBeenCalledTimes(2);
});
it('rechecks on click when a cashier has already settled the displayed request',async()=>{
 pendingRegistration();h.receipt.mockResolvedValueOnce(queued).mockResolvedValueOnce(paid);
 render(<TournamentDetail/>);fireEvent.click(await screen.findByRole('button',{name:/Hàng chờ đăng ký/}));
 await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it('refreshes the registration badge only after retrying the same receipt',async()=>{
 pendingRegistration();
 h.receipt.mockResolvedValueOnce(null).mockResolvedValueOnce({...paid,registration_id:'other'}).mockResolvedValueOnce(paid);
 const refresh=vi.fn();
 window.addEventListener('vinpoker:registration-changed',refresh);
 try{
  render(<TournamentDetail/>);
  fireEvent.click(await screen.findByRole('button',{name:/Thử tải lại phiếu/}));
  const retry=await screen.findByRole('button',{name:/Thử tải lại phiếu/});
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('registration-modal')).toBeNull();
 }finally{window.removeEventListener('vinpoker:registration-changed',refresh);}
});
it('keeps an unreadable receipt out of the payment dialog and retries the read',async()=>{
 pendingRegistration();h.receipt.mockResolvedValueOnce(null).mockResolvedValueOnce(paid);
 render(<TournamentDetail/>);fireEvent.click(await screen.findByRole('button',{name:/Thử tải lại phiếu/}));
 await screen.findByText(/Đã đăng ký.*chờ xếp ghế/);
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it.each([{...paid,registration_id:'other'}, {...queued,payment_state:undefined}, {...paid,status:'cancelled'}])('never opens a payment for an inconsistent receipt',async receipt=>{
 pendingRegistration();h.receipt.mockResolvedValue(receipt);render(<TournamentDetail/>);
 await screen.findByRole('alert');expect(screen.queryByTestId('registration-modal')).toBeNull();
 expect(screen.queryByRole('button',{name:/Hàng chờ đăng ký|continuePayment/})).toBeNull();
});
it('shows the refund instead of inviting another payment',async()=>{
 pendingRegistration();h.receipt.mockResolvedValue({...paid,payment_state:'refunded'});render(<TournamentDetail/>);
 expect(await screen.findByRole('button',{name:'Đã hoàn tiền'})).toBeDisabled();
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it('does not reopen a previous account payment after logout during a click',async()=>{
 let resolve!:(v:unknown)=>void;
 pendingRegistration();h.receipt.mockResolvedValueOnce(queued).mockReturnValueOnce(new Promise(r=>{resolve=r;}));
 const view=render(<TournamentDetail/>);fireEvent.click(await screen.findByRole('button',{name:/Hàng chờ đăng ký/}));
 h.actor='';view.rerender(<TournamentDetail/>);
 await act(async()=>resolve(queued));
 await screen.findByRole('button',{name:'tournamentDetailPage.registerTournament'});
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it('refreshes canonical registration status after a cashier confirmation notification',async()=>{
 const normal=h.read.getMockImplementation()!;let status='pending';
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournament_registrations'?Promise.resolve({data:{id:'reg',status},error:null}):normal(table,filters));
 render(<TournamentDetail/>);await screen.findByRole('button',{name:/Hàng chờ đăng ký/});
 const index=h.tables.indexOf('tournament_registrations');expect(index).toBeGreaterThanOrEqual(0);
 status='confirmed';await act(async()=>{h.events[index]();});
 await screen.findByRole('button',{name:/registeredCheckin/});expect(screen.queryByRole('button',{name:/Hàng chờ đăng ký/})).toBeNull();
});
function reentryState(tour:Record<string,unknown>,pending=false){
 h.dynamic=true;const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation(async(table:string,filters:Record<string,unknown>)=>{
  if(table==='tournaments'){const result=await normal(table,filters);return {...result,data:{...result.data,...tour}};}
  if(table==='tournament_registrations')return {data:filters['not:source_entry_id']?(pending?{id:'pending-reentry',status:'pending'}:null):{id:'initial',status:'confirmed'},error:null};
  if(table==='tournament_entries')return {data:{status:'busted'},error:null};
  return normal(table,filters);
 });
}
it.each([{registration_closed_at:'2026-10-21T12:00:00+07:00'},{live_status:'finished'},{status:'completed'},{status:'cancelled'},{current_level:7,late_reg_close_level:6}])('does not offer new reentry after server-recognized closure %j',async(tour)=>{
 reentryState(tour);render(<TournamentDetail/>);
 expect(await screen.findByRole('status')).toHaveTextContent('Cửa mua lại đã đóng');
 expect(screen.queryByRole('button',{name:'Mua lại'})).toBeNull();
 expect(screen.queryByRole('button',{name:/registeredCheckin/})).toBeNull();
});
it('keeps an existing pending reentry visible but blocks payment bootstrap after closure',async()=>{
 reentryState({registration_closed_at:'2026-10-21T12:00:00+07:00'},true);render(<TournamentDetail/>);
 expect(await screen.findByRole('status')).toHaveTextContent('Yêu cầu mua lại đang chờ');
 expect(screen.queryByRole('button',{name:/Tiếp tục thanh toán/})).toBeNull();
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it('preserves open-window reentry and opens the existing modal in reentry mode',async()=>{
 reentryState({current_level:6,late_reg_close_level:6});render(<TournamentDetail/>);
 fireEvent.click(await screen.findByRole('button',{name:'Mua lại'}));
 expect(screen.getByTestId('registration-modal')).toHaveAttribute('data-mode','reentry');
});
it('preserves the existing pending reentry payment bootstrap while the window is open',async()=>{
 reentryState({current_level:2,late_reg_close_level:6},true);render(<TournamentDetail/>);
 fireEvent.click(await screen.findByRole('button',{name:/Tiếp tục thanh toán \(mua lại\)/}));
 expect(screen.getByTestId('registration-modal')).toHaveAttribute('data-mode','reentry');
});

it('refreshes the receipt when payment arrives without changing the pending registration id or status',async()=>{
 pendingRegistration();h.receipt.mockResolvedValueOnce(queued).mockResolvedValue(paid);
 render(<TournamentDetail/>);await screen.findByRole('button',{name:/Hàng chờ đăng ký/});
 await act(async()=>{h.events[h.tables.indexOf('tournament_registrations')]();});
 expect(await screen.findByRole('button',{name:/Đã đăng ký.*chờ xếp ghế/})).toBeDisabled();
 expect(screen.queryByTestId('registration-modal')).toBeNull();
});
it.each([true,false])('only invites new players to claim a promotion (registered=%s)',async(registered)=>{
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation(async(table:string,filters:Record<string,unknown>)=>{
  const value=await normal(table,filters);
  if(table==='tournaments')Object.assign(value.data,{free_rake_enabled:true,free_rake_slots:20,free_rake_used:1,rake_amount:50000});
  return value;
 });
 if(registered){pendingRegistration();h.receipt.mockResolvedValue(paid);}
 render(<TournamentDetail/>);await screen.findByRole('heading',{name:'Tour a'});
 expect(!!screen.queryByText('tournamentDetailPage.freeServicePromo')).toBe(!registered);
});

const requestId='33333333-3333-4333-8333-333333333333';
function mockOpenRequest(data:unknown,error:unknown=null){
 const prior=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation((name:string,...args:unknown[])=>name==='get_my_open_buyin_intent_v1'?Promise.resolve({data,error}):prior(name,...args));
}
it.each([true,false])('resumes only the caller’s open intent before a registration exists (reentry %s)',async(dynamic)=>{
 h.dynamic=dynamic;
 mockOpenRequest({player_id:h.actor,tournament_id:h.id,intent_id:requestId});
 render(<TournamentDetail/>);
 fireEvent.click(await screen.findByRole('button',{name:/Hàng chờ đăng ký/}));
 expect(h.rpc).toHaveBeenCalledWith('get_my_open_buyin_intent_v1',{p_tournament_id:'a'});
 expect(screen.getByTestId('registration-modal')).toHaveAttribute('data-intent',requestId);
 expect(screen.queryByRole('button',{name:'tournamentDetailPage.registerTournament'})).toBeNull();
});
it.each([null,{player_id:'other',tournament_id:'a',intent_id:requestId},{player_id:'actor',tournament_id:'b',intent_id:requestId},{player_id:'actor',tournament_id:'a',intent_id:'bad'}])('fails closed on an unavailable or mismatched intent %j',async data=>{
 mockOpenRequest(data);render(<TournamentDetail/>);await screen.findByRole('alert');
 expect(screen.queryByRole('button',{name:'tournamentDetailPage.registerTournament'})).toBeNull();
});

vi.mock('@/components/tournament/seat/SeatReceiptDialog',()=>({
 SeatReceiptDialog:({open,receipt}:{open:boolean;receipt:{receiptCode:string}})=>open?<div role="dialog">{receipt.receiptCode}</div>:null
}));
function renderConfirmedRegistration(){
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation((table:string,filters:Record<string,unknown>)=>table==='tournament_registrations'?Promise.resolve({data:{id:'reg',status:'confirmed'},error:null}):normal(table,filters));
 return render(<TournamentDetail/>);
}
const confirmedSeat={registration_id:'reg',receipt_code:'TEST-ABC',status:'confirmed',payment_state:'confirmed',table_number:1,seat_number:3};
it('reads only the current confirmed receipt on demand and closes it on logout',async()=>{
 h.receipt.mockResolvedValue(confirmedSeat);
 const view=renderConfirmedRegistration();
 const button=await screen.findByRole('button',{name:/registeredCheckin/});
 expect(h.receipt).not.toHaveBeenCalled();
 fireEvent.click(button);
 expect(await screen.findByRole('dialog')).toHaveTextContent('TEST-ABC');
 expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg'});
 h.actor='';view.rerender(<TournamentDetail/>);
 expect(screen.queryByRole('dialog')).toBeNull();
});
it.each([null,{...confirmedSeat,registration_id:'other'},{...confirmedSeat,payment_state:'refunded'},{...confirmedSeat,receipt_code:null}])('rejects unavailable or mismatched seat proof %# and allows a fresh read',async bad=>{
 h.receipt.mockResolvedValueOnce(bad).mockResolvedValueOnce(confirmedSeat);
 renderConfirmedRegistration();
 fireEvent.click(await screen.findByRole('button',{name:/registeredCheckin/}));
 expect(await screen.findByRole('alert')).toHaveTextContent('tournamentDetailPage.seatReceiptUnavailable');
 expect(screen.queryByRole('dialog')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:/registeredCheckin/}));
 expect(await screen.findByRole('dialog')).toHaveTextContent('TEST-ABC');
});

function renderReentrySeat(registrationId:string|null, seatId='current-seat', confirmed=true){
 h.dynamic=true;
 const normal=h.read.getMockImplementation()!;
 h.read.mockImplementation(async(table:string,filters:Record<string,unknown>)=>{
  if(table==='tournament_entries' && registrationId==='missing-entry')return {data:null,error:null};
  if(table==='tournament_entries')return {data:{entry_no:2,status:'active',registration_id:registrationId,seat_id:'current-seat'},error:null};
  if(table==='tournament_seats')return {data:{id:seatId,entry_number:2},error:null};
  if(table==='tournament_registrations'){
   if(filters.id==='second' && filters.player_id==='actor' && filters.tournament_id==='a' && filters.status==='confirmed')
    return {data:confirmed?{id:'second',status:'confirmed'}:null,error:null};
   return {data:filters['not:source_entry_id']?null:{id:'reg',status:'confirmed'},error:null};
  }
  return normal(table,filters);
 });
 h.receipt.mockResolvedValue({...confirmedSeat,registration_id:'second',receipt_code:'SECOND'});
 render(<TournamentDetail/>);
}
it('opens the paid re-entry receipt for the current seat instead of the initial receipt',async()=>{
 renderReentrySeat('second');
 fireEvent.click(await screen.findByRole('button',{name:/registeredCheckin/}));
 expect(h.receipt).toHaveBeenCalledWith({registrationId:'second'});
 expect(await screen.findByRole('dialog')).toHaveTextContent('SECOND');
});
it.each([['missing-entry','current-seat',true],[null,'current-seat',true],['second','previous-seat',true],['second','current-seat',false]] as const)('never offers a stale ticket on inconsistent re-entry %s %s %s',async(id,seat,confirmed)=>{
 renderReentrySeat(id,seat,confirmed);
 expect(await screen.findByRole('alert')).toHaveTextContent('tournamentDetailPage.seatReceiptUnavailable');
 expect(screen.queryByRole('button',{name:/registeredCheckin/})).toBeNull();
 expect(h.receipt).not.toHaveBeenCalled();
});
