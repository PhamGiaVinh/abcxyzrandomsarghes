import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({auth:{user:{id:'actor-a'} as {id:string}|null,loading:false,authError:null},from:vi.fn(),receipt:vi.fn()}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>h.auth}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>h.from(table)}}));
vi.mock('@/components/tournament/seat/buyinReceipt',()=>({fetchBuyinReceipt:(args:unknown)=>h.receipt(args),toSeatReceiptData:(v:unknown)=>v}));
vi.mock('@/components/tournament/seat/SeatReceiptDialog',()=>({SeatReceiptDialog:()=>null}));
import {RegisteredBadge} from './RegisteredBadge';
const registration={id:'reg-a',status:'pending',tournament_id:'tour-a'};
function queryFor(table:string,result:(actor:string)=>Promise<unknown>){
 let actor='';const q:Record<string,unknown>={};
 for(const method of ['select','in','order','limit','abortSignal'])q[method]=()=>q;
 q.eq=(key:string,value:string)=>{if(key==='player_id')actor=value;return q;};
 q.then=(resolve:(v:unknown)=>unknown,reject:(e:unknown)=>unknown)=>result(actor).then(resolve,reject);
 return q;
}
beforeEach(()=>{vi.clearAllMocks();h.auth={user:{id:'actor-a'},loading:false,authError:null};h.receipt.mockResolvedValue(null);
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({data:table==='tournament_registrations'?[registration]:[{id:'tour-a',name:'PRIVATE A TOUR',status:'active'}],error:null})));
});
afterEach(()=>{cleanup();vi.useRealTimers();});
it.each([
 {payment_state:'partial',received_amount:0,remaining_amount:12000,label:'Hàng chờ đăng ký'},
 {payment_state:'partial',received_amount:6000,remaining_amount:6000,label:'Hàng chờ đăng ký'},
 {payment_state:'paid_waiting_seat',received_amount:12000,remaining_amount:0,label:'Đã đăng ký'},
 {payment_state:'confirmed',received_amount:12000,remaining_amount:0,label:'Đã đăng ký'},
])('labels the mobile registration from server payment state $payment_state ($received_amount received)',async(snapshot)=>{
 h.receipt.mockResolvedValue({status:snapshot.payment_state==='confirmed'?'confirmed':'pending',receipt_code:null,...snapshot});
 render(<RegisteredBadge/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg-a'}));
 await waitFor(()=>expect(badge).toHaveTextContent(snapshot.label));
 if(snapshot.payment_state==='partial')expect(badge).not.toHaveTextContent('Đã đăng ký');
});
it('shows a pending request in the queue when the server has no buy-in movements yet',async()=>{
 h.receipt.mockResolvedValue({status:'pending',payment_state:'unverified',received_amount:null,remaining_amount:null,total_pay:150000,receipt_code:null});
 render(<RegisteredBadge/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(badge).toHaveTextContent('Hàng chờ đăng ký'));
 fireEvent.click(badge);
 expect(await screen.findByText(/Chưa xác minh được thanh toán/)).toBeInTheDocument();
 expect(screen.queryByText('Đã đăng ký')).not.toBeInTheDocument();
});
it('does not call an unavailable payment snapshot paid or unpaid',async()=>{
 render(<RegisteredBadge/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg-a'}));
 await waitFor(()=>expect(badge).toHaveTextContent('Chưa xác minh đăng ký'));
 expect(badge).not.toHaveTextContent('Đã đăng ký');
 expect(badge).not.toHaveTextContent('Hàng chờ đăng ký');
});
it('keeps the DM inline registration error and verified receipt control out of the floating layer',async()=>{
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({data:null,error:{code:'503'}})));
 const view=render(<RegisteredBadge placement="inline"/>);
 expect(await screen.findByRole('alert')).not.toHaveClass('fixed');
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({data:table==='tournament_registrations'?[registration]:[{id:'tour-a',name:'PRIVATE A TOUR',status:'active'}],error:null})));
 fireEvent.click(screen.getByRole('button',{name:'Thử tải lại đăng ký'}));
 expect(await screen.findByRole('button',{name:'Xem phiếu đăng ký'})).not.toHaveClass('fixed');
 view.rerender(<RegisteredBadge/>);
 expect(screen.getByRole('button',{name:'Xem phiếu đăng ký'})).toHaveClass('fixed');
});
it('never shows an old actor registration when its read finishes after switching accounts',async()=>{
 let finish!:(v:unknown)=>void;
 h.from.mockImplementation((table:string)=>queryFor(table,actor=>table==='tournament_registrations'
  ?actor==='actor-a'?new Promise(resolve=>{finish=resolve;}):Promise.resolve({data:[],error:null})
  :Promise.resolve({data:[{id:'tour-a',name:'PRIVATE A TOUR',status:'active'}],error:null})));
 const view=render(<RegisteredBadge/>);await waitFor(()=>expect(finish).toBeTypeOf('function'));
 h.auth.user={id:'actor-b'};view.rerender(<RegisteredBadge/>);await act(async()=>{});
 await act(async()=>finish({data:[registration],error:null}));
 expect(screen.queryByRole('button',{name:'Xem phiếu đăng ký'})).not.toBeInTheDocument();
});
it('does not infer an active registration when tournament metadata failed',async()=>{
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>table==='tournaments'?{data:null,error:{code:'503'}}:{data:[registration],error:null}));
 render(<RegisteredBadge/>);expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được');
 expect(screen.queryByRole('button',{name:'Xem phiếu đăng ký'})).not.toBeInTheDocument();
});
it('shows receipt lookup failure as unverified, not as waiting for payment',async()=>{
 render(<RegisteredBadge/>);fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được phiếu');
 expect(screen.queryByText(/Đang chờ xác nhận chuyển khoản/)).not.toBeInTheDocument();
});
it('recovers failed metadata through an explicit read retry',async()=>{
 let failing=true;
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>table==='tournaments'&&failing
  ?{data:null,error:{code:'503'}}:{data:table==='tournament_registrations'?[registration]:[{id:'tour-a',name:'PRIVATE A TOUR',status:'active'}],error:null}));
 render(<RegisteredBadge/>);await screen.findByRole('alert');failing=false;
 fireEvent.click(screen.getByRole('button',{name:'Thử tải lại đăng ký'}));
 expect(await screen.findByRole('button',{name:'Xem phiếu đăng ký'})).toBeInTheDocument();expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
it('recovers an unavailable receipt without inferring a payment until the read succeeds',async()=>{
 h.receipt.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({status:'pending',payment_state:'partial',receipt_code:null});
 render(<RegisteredBadge/>);fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));await screen.findByRole('alert');
 fireEvent.click(screen.getByRole('button',{name:'Thử tải lại phiếu'}));
 expect(await screen.findByText(/Chưa thanh toán đủ/)).toBeInTheDocument();
 expect(h.receipt).toHaveBeenCalledTimes(3);expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
it('refreshes server payment state when reopening the receipt after payment',async()=>{
 h.receipt.mockResolvedValueOnce({status:'pending',payment_state:'partial',receipt_code:null})
  .mockResolvedValueOnce({status:'pending',payment_state:'paid_waiting_seat',receipt_code:null});
 render(<RegisteredBadge/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(badge).toHaveTextContent('Hàng chờ đăng ký'));
 fireEvent.click(badge);
 await waitFor(()=>expect(badge).toHaveTextContent('Đã đăng ký'));
 expect(await screen.findByText(/Đã nhận đủ thanh toán/)).toBeInTheDocument();
 expect(h.receipt).toHaveBeenCalledTimes(2);
});
it.each(['logout','loading'])('hides the previous account registration immediately on %s',async(change)=>{
 const view=render(<RegisteredBadge/>);await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 if(change==='logout')h.auth.user=null;else h.auth.loading=true;
 view.rerender(<RegisteredBadge/>);expect(screen.queryByRole('button',{name:'Xem phiếu đăng ký'})).not.toBeInTheDocument();
});
it('bounds a hung registration read and aborts the SDK transport',async()=>{
 vi.useFakeTimers();const signals:AbortSignal[]=[];
 h.from.mockImplementation((table:string)=>{const q=queryFor(table,()=>new Promise(()=>{}));q.abortSignal=(signal:AbortSignal)=>{signals.push(signal);return q;};return q;});
 render(<RegisteredBadge/>);await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
 expect(screen.getByRole('alert')).toHaveTextContent('Không tải được');expect(signals).toHaveLength(1);expect(signals[0].aborted).toBe(true);
});

it('refreshes a cashier handoff when the player returns without reopening the receipt', async () => {
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const receipt={registration_id:'reg-a',status:'pending',receipt_code:null,total_pay:12000};
 try {
  h.receipt.mockResolvedValueOnce({...receipt,payment_state:'partial',received_amount:4000,remaining_amount:8000})
    .mockResolvedValue({...receipt,payment_state:'paid_waiting_seat',received_amount:12000,remaining_amount:0});
  render(<RegisteredBadge/>);
  await screen.findByText('Hàng chờ đăng ký');
  visibility.mockReturnValue('hidden');
  fireEvent(document,new Event('visibilitychange'));
  fireEvent(window,new Event('vinpoker:registration-changed'));
  expect(screen.queryByRole('button',{name:'Xem phiếu đăng ký'})).toBeNull();
  expect(h.receipt).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  fireEvent(document,new Event('visibilitychange'));
  await screen.findByText('Đã đăng ký');
  expect(h.receipt).toHaveBeenCalledTimes(2);
  expect(h.receipt).toHaveBeenLastCalledWith({registrationId:'reg-a'});
 } finally {visibility.mockRestore();}
});
it('drops a late cashier handoff receipt on cached page restore',async()=>{
 let old!:(v:unknown)=>void;
 h.receipt.mockReturnValueOnce(new Promise(r=>{old=r;})).mockResolvedValue({registration_id:'reg-a',status:'pending',payment_state:'partial',receipt_code:null});
 render(<RegisteredBadge/>);
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledTimes(1));
 fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));
 await screen.findByText('Hàng chờ đăng ký');
 await act(async()=>old({registration_id:'reg-a',status:'pending',payment_state:'paid_waiting_seat',receipt_code:null}));
 expect(screen.queryByText('Đã đăng ký')).toBeNull();
 expect(h.receipt).toHaveBeenCalledTimes(2);
});

it('rejects delayed paid receipts after a tournament switch and scopes before the limit',async()=>{
 const calls:string[]=[];
 const newer={...registration,id:'reg-b',tournament_id:'tour-b'};
 h.from.mockImplementation((table:string)=>{
  const q=queryFor(table,async()=>({data:table==='tournament_registrations'?[newer,registration]:[
   {id:'tour-a',name:'A',status:'active'},{id:'tour-b',name:'B',status:'active'}
  ],error:null}));
  const eq=q.eq as (key:string,value:string)=>unknown;
  q.eq=(key:string,value:string)=>{if(key==='tournament_id')calls.push(value);return eq(key,value);};
  q.limit=()=>{calls.push('limit');return q;};
  return q;
 });
 let finish!:(v:unknown)=>void;
 h.receipt.mockReturnValueOnce(new Promise(r=>{finish=r;})).mockResolvedValue({registration_id:'reg-b',status:'pending',payment_state:'partial',receipt_code:null});
 const view=render(<RegisteredBadge tournamentId="tour-a"/>);
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg-a'}));
 view.rerender(<RegisteredBadge tournamentId="tour-b"/>);
 await screen.findByText('Hàng chờ đăng ký');
 await act(async()=>finish({registration_id:'reg-a',status:'pending',payment_state:'paid_waiting_seat',receipt_code:null}));
 expect(calls).toEqual(['tour-a','limit','tour-b','limit']);
 expect(h.receipt).toHaveBeenLastCalledWith({registrationId:'reg-b'});
 expect(screen.queryByText('Đã đăng ký')).toBeNull();
});

it('shows the waiver on return only for the matching settled registration',async()=>{
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({
   data:table==='tournament_registrations'?[{...registration,used_free_rake:true}]:[{id:'tour-a',name:'Tour A',status:'active'}],error:null
 })));
 const settled={status:'pending',registration_id:'reg-a',payment_state:'paid_waiting_seat',total_pay:12000,received_amount:12000,remaining_amount:0,receipt_code:null};
 h.receipt.mockResolvedValue(settled);
 render(<RegisteredBadge tournamentId="tour-a"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 expect(await screen.findByText('Đã miễn rake')).toBeVisible();
 expect(screen.getByRole('dialog')).toHaveTextContent('12.000');
 h.receipt.mockResolvedValue({...settled,registration_id:'reg-b',total_pay:34000,received_amount:34000});
 fireEvent(document,new Event('visibilitychange'));
 expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được phiếu');
 expect(screen.queryByText('Đã miễn rake')).toBeNull();
 expect(screen.queryByText('Đã thanh toán cho lượt này')).toBeNull();
});

it('keeps the pending reference on return separate from proof of payment',async()=>{
 const quote={registration_id:'reg-a',status:'pending',payment_state:'unverified',received_amount:null,remaining_amount:null,total_pay:870000,receipt_code:null,reference_code:'QUAY-TEST'};
 h.receipt.mockResolvedValue(quote);
 render(<RegisteredBadge tournamentId="tour-a"/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(badge).toHaveTextContent('Hàng chờ đăng ký'));
 fireEvent.click(badge);
 expect(await screen.findByText('QUAY-TEST')).toBeVisible();
 expect(screen.getByRole('dialog')).toHaveTextContent('870.000');
 expect(screen.queryByText('Đã đăng ký')).toBeNull();
 h.receipt.mockResolvedValue({...quote,registration_id:'reg-b',reference_code:'OTHER'});
 fireEvent(document,new Event('visibilitychange'));
 expect(await screen.findByRole('alert')).toBeVisible();
 expect(screen.queryByText(/QUAY-TEST|OTHER|870.000/)).toBeNull();
});

it('shows a partial handoff with server amounts and hides inconsistent balances',async()=>{
 const snapshot={registration_id:'reg-a',status:'pending',payment_state:'partial',total_pay:100000,
   received_amount:40000,remaining_amount:60000,receipt_code:null,reference_code:'PARTIAL-TEST'};
 h.receipt.mockResolvedValue(snapshot);
 render(<RegisteredBadge tournamentId="tour-a"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 expect(await screen.findByText('PARTIAL-TEST')).toBeVisible();
 const dialog=screen.getByRole('dialog');
 expect(dialog).toHaveTextContent(/Đã nhận\s*40\.000/);
 expect(dialog).toHaveTextContent(/Còn thiếu\s*60\.000/);
 expect(dialog).toHaveTextContent('Hàng chờ đăng ký');
 expect(dialog).not.toHaveTextContent('Đã đăng ký');
 h.receipt.mockResolvedValue({...snapshot,remaining_amount:10000});
 fireEvent(document,new Event('visibilitychange'));
 await screen.findByText(/Chưa thanh toán đủ/);
 expect(screen.queryByText(/40\.000|60\.000|10\.000/)).toBeNull();
});

it('refreshes a foreground payment only while the queue dialog is open and stops after settlement',async()=>{
 const pending={registration_id:'reg-a',status:'pending',payment_state:'partial',total_pay:100000,
   received_amount:40000,remaining_amount:60000,receipt_code:null};
 h.receipt.mockResolvedValue(pending);
 render(<RegisteredBadge tournamentId="tour-a"/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(badge).toHaveTextContent('Hàng chờ đăng ký'));
 vi.useFakeTimers();
 const tick=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
 await tick(30000);
 expect(h.receipt).toHaveBeenCalledTimes(1);
 await act(async()=>{fireEvent.click(badge);});
 expect(h.receipt).toHaveBeenCalledTimes(2);
 h.receipt.mockResolvedValue({...pending,payment_state:'paid_waiting_seat',received_amount:100000,remaining_amount:0});
 await tick(15000);
 expect(screen.getByRole('dialog')).toHaveTextContent('Đã nhận đủ thanh toán');
 expect(screen.getByRole('dialog')).not.toHaveTextContent('Còn thiếu');
 await tick(45000);
 expect(h.receipt).toHaveBeenCalledTimes(3);
});
it('checks a paid seat on demand without fetching a different registration',async()=>{
 const waiting={registration_id:'reg-a',status:'pending',payment_state:'paid_waiting_seat',
   received_amount:100000,total_pay:100000,remaining_amount:0,receipt_code:null};
 h.receipt.mockResolvedValue(waiting);
 render(<RegisteredBadge tournamentId="tour-a"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 const check=await screen.findByRole('button',{name:'Kiểm tra ghế'});
 const calls=h.receipt.mock.calls.length;
 h.receipt.mockResolvedValue({...waiting,status:'confirmed',payment_state:'confirmed',receipt_code:'TEST-ONLY'});
 fireEvent.click(check);
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledTimes(calls+1));
 expect(h.receipt).toHaveBeenLastCalledWith({registrationId:'reg-a'});
 await waitFor(()=>expect(screen.queryByText(/Đã nhận đủ thanh toán/)).toBeNull());
});
it('keeps the cashier lookup reference after settlement while waiting for a seat',async()=>{
 h.receipt.mockResolvedValue({registration_id:'reg-a',status:'pending',payment_state:'paid_waiting_seat',
  reference_code:'LOOKUP-TEST',receipt_code:null,received_amount:510000,total_pay:510000,remaining_amount:0});
 render(<RegisteredBadge tournamentId="tour-a"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 expect(await screen.findByText('LOOKUP-TEST')).toBeVisible();
 expect(screen.getByRole('dialog')).toHaveTextContent('510.000');
 expect(screen.getByRole('dialog')).not.toHaveTextContent('Còn thiếu');
});
