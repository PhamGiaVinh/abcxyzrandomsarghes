import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),receipt:vi.fn()}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:mocks.rpc}}));
vi.mock('@/components/tournament/seat/buyinReceipt',()=>({fetchBuyinReceipt:mocks.receipt}));
import {BuyinIntentPanel} from './BuyinIntentPanel';
const player='11111111-1111-4111-8111-111111111111',tour='22222222-2222-4222-8222-222222222222';
const initial={ok:true as const,workflow:'v04_funding_v2' as const,intent_id:'33333333-3333-4333-8333-333333333333',
 club_id:'44444444-4444-4444-8444-444444444444',tournament_id:tour,player_id:player,reference_code:'VINQ123456789ABC',quote_hash:'a'.repeat(32),
 quote:{version:'v04-quote-v1' as const,buy_in:500000,rake:50000,service_fee:10000,platform_fee:0 as const,maximum_total:560000,discounted_total:510000},
 status:'open' as const,expires_at:'2099-01-01T00:00:00Z',accepted:false,received:0,applied:0,unallocated:0,returned_unallocated_amount:0,net_received:0,
 registration_id:null,registration_status:null,free_rake_awarded:false,refund_status:null,refunded_amount:0,net_applied:0,admission_state:'not_committed' as const};
const props=()=>({initial,playerId:player,tournamentId:tour,registrationState:'open' as const,onClose:vi.fn(),onConfirmed:vi.fn()});
beforeEach(()=>{vi.clearAllMocks();mocks.rpc.mockResolvedValue({data:initial,error:null});mocks.receipt.mockResolvedValue(null);});
afterEach(()=>vi.useRealTimers());
it.each(['closed','loading','unavailable'] as const)('does not request acceptance or payment when registration is %s',async(registrationState)=>{
 const p=props();const view=render(<BuyinIntentPanel {...p} registrationState={registrationState}/>);
 expect(screen.queryByRole('button',{name:'tournamentRegister.acceptQuote'})).toBeNull();
 view.rerender(<BuyinIntentPanel {...p} initial={{...initial,accepted:true}} registrationState={registrationState}/>);
 expect(screen.queryByText('tournamentRegister.quoteCounterPayment')).toBeNull();
 expect(screen.getByText(registrationState==='closed'?'tournamentRegister.quoteRegistrationClosed':'tournamentRegister.quoteRegistrationUnverified')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'tournamentRegister.refreshQuote'})).toBeEnabled();
 expect(mocks.rpc).not.toHaveBeenCalled();
});
it('keeps committed funding history visible after registration closes',()=>{
 render(<BuyinIntentPanel {...props()} registrationState="closed" initial={{...initial,status:'committed',accepted:true,received:560000,applied:560000,net_received:560000,net_applied:560000,admission_state:'committed'}}/>);
 expect(screen.getByText('tournamentRegister.paidWaitingSeat')).toBeInTheDocument();
 expect(screen.getByText('tournamentRegister.quoteRegistrationClosed')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'tournamentRegister.cancelQuote'})).toBeNull();
});
it('keeps original received and returned amounts visible after cutoff instead of hiding their history',()=>{
 render(<BuyinIntentPanel {...props()} registrationState="closed" initial={{...initial,status:'cancelled',accepted:true,received:100000,returned_unallocated_amount:100000}}/>);
 expect(screen.getByText('tournamentRegister.fundingReceived')).toBeInTheDocument();
 expect(screen.getByText('tournamentRegister.fundingReturned')).toBeInTheDocument();
 expect(screen.getByText('tournamentRegister.fundingHeld')).toBeInTheDocument();
 expect(screen.getAllByText('100.000 VND')).toHaveLength(2);
 expect(screen.queryByText('tournamentRegister.quoteCounterPayment')).toBeNull();
});
it('shows a ceiling and conditional discount without accepting or exposing payment details',async()=>{
 render(<BuyinIntentPanel {...props()}/>);
 expect(screen.getByText('560.000 ₫')).toBeInTheDocument();expect(screen.getByText('510.000 ₫')).toBeInTheDocument();
 expect(screen.getByText('tournamentRegister.quoteDiscountRule')).toBeInTheDocument();
 expect(mocks.rpc).not.toHaveBeenCalled();expect(screen.queryByText(initial.reference_code)).toBeNull();
});
it('accepts the exact quote only after the customer clicks, with a stable retry identity',async()=>{
 mocks.rpc.mockRejectedValueOnce(Error('lost acknowledgement')).mockResolvedValueOnce({data:{...initial,accepted:true},error:null});
 render(<BuyinIntentPanel {...props()}/>);
 fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.acceptQuote'}));
 await screen.findByRole('alert');expect(screen.queryByText(initial.reference_code)).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.acceptQuote'}));
 await screen.findByText(initial.reference_code);
 expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
 expect(mocks.rpc.mock.calls[0][0]).toBe('cashier_accept_buyin_quote_v2');
 expect(mocks.rpc.mock.calls[0][1]).toMatchObject({p_intent_id:initial.intent_id,p_quote_hash:initial.quote_hash});
});
it('does not accept a response for a different player or quote',async()=>{
 mocks.rpc.mockResolvedValue({data:{...initial,accepted:true,player_id:initial.club_id},error:null});
 render(<BuyinIntentPanel {...props()}/>);fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.acceptQuote'}));
 await screen.findByRole('alert');expect(screen.queryByText(initial.reference_code)).toBeNull();
});
it('cancels an unfunded quote through the customer RPC, without a registration update',async()=>{
 const p=props();mocks.rpc.mockResolvedValue({data:{...initial,status:'cancelled'},error:null});
 render(<BuyinIntentPanel {...p}/>);fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.cancelQuote'}));
 await waitFor(()=>expect(p.onClose).toHaveBeenCalledOnce());expect(mocks.rpc.mock.calls[0][0]).toBe('cashier_cancel_unfunded_intent_v2');
});
it('routes funded cancellation to staff and never calls the zero-money cancellation API',()=>{
 render(<BuyinIntentPanel {...props()} initial={{...initial,status:'funding',accepted:true,received:100000,unallocated:100000,net_received:100000}}/>);
 expect(screen.queryByRole('button',{name:'tournamentRegister.cancelQuote'})).toBeNull();
 expect(screen.getByText('tournamentRegister.fundedQuoteCashier')).toBeInTheDocument();expect(mocks.rpc).not.toHaveBeenCalled();
});
it('polls a read RPC without accepting or creating again and hides instructions on read failure',async()=>{
 vi.useFakeTimers();mocks.rpc.mockResolvedValue({data:null,error:{message:'offline'}});
 render(<BuyinIntentPanel {...props()} initial={{...initial,accepted:true}}/>);
 await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
 expect(mocks.rpc).toHaveBeenCalledWith('cashier_get_buyin_intent_v2',{p_intent_id:initial.intent_id});
 expect(screen.getByRole('alert')).toBeInTheDocument();expect(screen.queryByText(initial.reference_code)).toBeNull();
});
it('ignores an acceptance completing after unmount',async()=>{
 let finish!:(value:unknown)=>void;mocks.rpc.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
 const p=props(),view=render(<BuyinIntentPanel {...p}/>);fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.acceptQuote'}));
 view.unmount();await act(async()=>{finish({data:{...initial,accepted:true},error:null});});
 expect(p.onClose).not.toHaveBeenCalled();expect(p.onConfirmed).not.toHaveBeenCalled();
});
it('does not offer acceptance or payment for an expired quote',()=>{
 render(<BuyinIntentPanel {...props()} initial={{...initial,expires_at:'2000-01-01T00:00:00Z'}}/>);
 expect(screen.queryByRole('button',{name:'tournamentRegister.acceptQuote'})).toBeNull();
 expect(screen.queryByText(initial.reference_code)).toBeNull();expect(mocks.rpc).not.toHaveBeenCalled();
});
it('invalidates an outstanding command when the actor changes',async()=>{
 let finish!:(value:unknown)=>void;mocks.rpc.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
 const p=props(),view=render(<BuyinIntentPanel {...p}/>);fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.acceptQuote'}));
 view.rerender(<BuyinIntentPanel {...p} playerId={initial.club_id}/>);
 await act(async()=>{finish({data:{...initial,accepted:true},error:null});});
 expect(screen.getByRole('alert')).toBeInTheDocument();expect(screen.queryByText(initial.reference_code)).toBeNull();
});

it.each([[510000,50000],[200000,360000]])('shows the maximum additional amount after receiving %i', (paid,limit)=>{
 render(<BuyinIntentPanel {...props()} initial={{...initial,accepted:true,status:'funding',received:paid,net_received:paid,unallocated:paid}}/>);
 const balance=screen.getByText(/tournamentRegister.quoteAdditionalLimit/);
 expect(balance.textContent?.replace(/[^0-9]/g,'')).toBe(String(limit));
 expect(screen.getByText('tournamentRegister.quoteCheckCashier')).toBeInTheDocument();
 expect(screen.queryByText('tournamentRegister.quoteCounterPayment')).toBeNull();
 expect(mocks.rpc).not.toHaveBeenCalled();
});
it('asks the cashier to check a fully funded pending receipt without requesting more money',()=>{
 render(<BuyinIntentPanel {...props()} initial={{...initial,accepted:true,status:'funding',received:560000,net_received:560000,unallocated:560000}}/>);
 expect(screen.getByText('tournamentRegister.quoteCheckCashier')).toBeInTheDocument();
 expect(screen.queryByText(/tournamentRegister.quoteAdditionalLimit/)).toBeNull();
 expect(screen.queryByText('tournamentRegister.quoteCounterPayment')).toBeNull();
});
it.each([true,false])('keeps the reference and verified waiver decision after funding (%s)',async awarded=>{
 const paid=awarded?510000:560000;
 const committed={...initial,accepted:true,status:'committed' as const,admission_state:'committed' as const,
  registration_id:'55555555-5555-4555-8555-555555555555',registration_status:'paid_waiting_seat',
  free_rake_awarded:awarded,received:paid,applied:paid,net_received:paid,net_applied:paid};
 const p=props();
 mocks.rpc.mockResolvedValueOnce({data:committed,error:null});
 render(<BuyinIntentPanel {...p} initial={{...initial,accepted:true}}/>);
 const decision=awarded?'tournamentRegister.quoteRakeWaived':'tournamentRegister.quoteRakeNotWaived';
 expect(screen.queryByText(decision)).toBeNull();
 const refresh=()=>fireEvent.click(screen.getByRole('button',{name:'tournamentRegister.refreshQuote'}));
 refresh();
 await screen.findByText(decision);
 expect(screen.getAllByText(initial.reference_code)).toHaveLength(1);
 expect(screen.queryByText('tournamentRegister.quoteCounterPayment')).toBeNull();
 mocks.rpc.mockResolvedValueOnce({data:null,error:true});
 refresh();
 await screen.findByRole('alert');
 expect(screen.queryByText(decision)).toBeNull();
});
it('shows the closed refunded reference once without an active waiver',()=>{
 render(<BuyinIntentPanel {...props()} registrationState="closed" initial={{...initial,status:'committed',admission_state:'committed',
  registration_id:tour,registration_status:'cancelled',free_rake_awarded:true,refund_status:'paid',received:510000,applied:510000,refunded_amount:510000}}/>);
 expect(screen.getAllByText(initial.reference_code)).toHaveLength(1);
 expect(screen.queryByText('tournamentRegister.quoteRakeWaived')).toBeNull();
});
