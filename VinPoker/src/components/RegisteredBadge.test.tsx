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
let viewport:EventTarget;
function resize(width:number){
 vi.stubGlobal('innerWidth',width);
 act(()=>{viewport.dispatchEvent(new Event('change'));});
}
beforeEach(()=>{
 viewport=new EventTarget();
 const matchMedia=window.matchMedia.bind(window);
 vi.spyOn(window,'matchMedia').mockImplementation(query=>query==='(max-width: 767px)'?viewport as MediaQueryList:matchMedia(query));
 vi.stubGlobal('innerWidth',390);
 vi.clearAllMocks();h.auth={user:{id:'actor-a'},loading:false,authError:null};h.receipt.mockResolvedValue(null);
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({data:table==='tournament_registrations'?[registration]:[{id:'tour-a',name:'PRIVATE A TOUR',status:'active'}],error:null})));
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('identifies the tournament for an inline receipt on a tournament detail page',async()=>{
 h.receipt.mockResolvedValue({status:'confirmed',payment_state:'confirmed',receipt_code:null});
 render(<RegisteredBadge placement="inline" showTournamentName/>);
 const badge=await screen.findByRole('button',{name:'Xem phiếu đăng ký'});
 await waitFor(()=>expect(badge).toHaveTextContent('PRIVATE A TOUR'));
});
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

it.each(['inline','floating'] as const)('skips hidden %s reads, refreshes at 767px and drops the previous actor',async placement=>{
 resize(768);
 const view=render(<RegisteredBadge placement={placement} showTournamentName/>);
 await act(async()=>{window.dispatchEvent(new Event('vinpoker:registration-changed'));});
 expect(h.from).not.toHaveBeenCalled();
 expect(h.receipt).not.toHaveBeenCalled();
 resize(767);
 await screen.findByText(/PRIVATE A TOUR/);
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledTimes(1));
 resize(1280);
 expect(screen.queryByText(/PRIVATE A TOUR/)).toBeNull();
 h.auth.user={id:'actor-b'};
 view.rerender(<RegisteredBadge placement={placement} showTournamentName/>);
 h.from.mockImplementation((table:string)=>queryFor(table,async actor=>{
  expect(actor).toBe('actor-b');return {data:[],error:null};
 }));
 await act(async()=>{window.dispatchEvent(new Event('vinpoker:registration-changed'));});
 expect(h.from).toHaveBeenCalledTimes(2);
 resize(390);
 await waitFor(()=>expect(h.from).toHaveBeenCalledTimes(3));
 expect(screen.queryByText(/PRIVATE A TOUR/)).toBeNull();
 expect(screen.queryByRole('alert')).toBeNull();
 expect(h.receipt).toHaveBeenCalledTimes(1);
});
it('keeps an open receipt during rotation and clears it on account change',async()=>{
 h.receipt.mockResolvedValue({status:'pending',payment_state:'partial',receipt_code:null});
 const view=render(<RegisteredBadge/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 await screen.findByText(/Chưa thanh toán đủ/);
 resize(768);
 expect(screen.getByRole('dialog')).toBeVisible();
 h.auth.user={id:'actor-b'};
 view.rerender(<RegisteredBadge/>);
 expect(screen.queryByRole('dialog')).toBeNull();
 expect(screen.queryByText(/PRIVATE A TOUR/)).toBeNull();
});

it.each([
 {waived:true,amount:510000,display:'510.000'},
 {waived:false,amount:560000,display:'560.000'},
])('shows personal payment while waiting for a seat (waiver $waived)',async({waived,amount,display})=>{
 h.from.mockImplementation((table:string)=>queryFor(table,async()=>({data:table==='tournament_registrations'?[{...registration,used_free_rake:waived}]:[{id:'tour-a',name:'TEST',status:'active'}],error:null})));
 h.receipt.mockResolvedValue({registration_id:registration.id,status:'pending',payment_state:'paid_waiting_seat',receipt_code:null,total_pay:amount,received_amount:amount,remaining_amount:0});
 render(<RegisteredBadge/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 const dialog=await screen.findByRole('dialog');
 await waitFor(()=>expect(dialog).toHaveTextContent('Đã thanh toán cho lượt này'));
 expect(dialog).toHaveTextContent(display);
 expect(dialog.textContent?.includes('Đã miễn rake')).toBe(waived);
});
it('does not present an amount or waiver for a partial payment',async()=>{
 h.receipt.mockResolvedValue({registration_id:registration.id,status:'pending',payment_state:'partial',receipt_code:null,total_pay:560000,received_amount:510000,remaining_amount:50000});
 render(<RegisteredBadge/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 const dialog=await screen.findByRole('dialog');
 await waitFor(()=>expect(dialog).toHaveTextContent('Hàng chờ đăng ký'));
 expect(dialog).not.toHaveTextContent(/Đã thanh toán cho lượt này|Đã miễn rake/);
});

it('scopes the receipt to the open tournament before limiting results and clears it on navigation',async()=>{
 const filter=vi.fn();
 h.from.mockImplementation((table:string)=>{
  const q=queryFor(table,async()=>({data:table==='tournament_registrations'?
   [{...registration,id:'newer',tournament_id:'tour-b'},registration]:
   [{id:'tour-a',name:'TEST A',status:'active'},{id:'tour-b',name:'TEST B',status:'active'}],error:null}));
  const eq=q.eq as (key:string,value:string)=>unknown;
  q.eq=(key:string,value:string)=>{filter(key,value);return eq(key,value);};
  return q;
 });
 h.receipt.mockResolvedValue({registration_id:'reg-a',status:'pending',payment_state:'paid_waiting_seat',receipt_code:null});
 const view=render(<RegisteredBadge placement="inline" tournamentId="tour-a" showTournamentName/>);
 await waitFor(()=>expect(h.receipt).toHaveBeenCalledWith({registrationId:'reg-a'}));
 expect(filter).toHaveBeenCalledWith('tournament_id','tour-a');
 expect(h.receipt).not.toHaveBeenCalledWith({registrationId:'newer'});
 view.rerender(<RegisteredBadge placement="inline" tournamentId="tour-c" showTournamentName/>);
 await waitFor(()=>expect(filter).toHaveBeenCalledWith('tournament_id','tour-c'));
 expect(screen.queryByRole('button',{name:'Xem phiếu đăng ký'})).toBeNull();
 expect(h.receipt).toHaveBeenCalledTimes(1);
});
it.each([['reg-a',100000,true],['reg-other',100000,false],['reg-a',100000.5,false]] as const)(
 'shows only a matching whole-VND pending promise (%s, %s)',async(id,total,visible)=>{
 h.receipt.mockResolvedValue({registration_id:id,reference_code:'TEST-PRICE',status:'pending',payment_state:'unverified',received_amount:null,remaining_amount:null,total_pay:total,receipt_code:null});
 render(<RegisteredBadge/>);
 fireEvent.click(await screen.findByRole('button',{name:'Xem phiếu đăng ký'}));
 const dialog=await screen.findByRole('dialog');
 await waitFor(()=>expect(dialog).toHaveTextContent('Chưa xác minh được thanh toán'));
 expect(dialog.textContent?.includes('100.000')).toBe(visible);
 expect(dialog.textContent?.includes('TEST-PRICE')).toBe(visible);
 expect(dialog).not.toHaveTextContent(/Đã đăng ký|Đã thanh toán cho lượt này/);
});
