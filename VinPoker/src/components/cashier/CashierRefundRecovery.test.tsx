import {useRef} from 'react';
import {act,render,screen,fireEvent,waitFor} from '@testing-library/react';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {CashierRefundRecovery} from './CashierRefundRecovery';
import {useCashierRefundRecovery} from './useCashierRefundRecovery';
import {refundJournalKey,saveRefundJournal,type RefundIntent,type RefundRpc} from '@/lib/cashierRefundIntent';
const id=(n:number)=>`38600000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const intent:RefundIntent={actorId:id(1),payload:{club_id:id(2),tournament_id:id(3),registration_id:id(4),refund_id:id(5),amount:100000,cash_amount:0,bank_amount:100000,shift_id:null,bank_reference:'REFUND386-TEST',evidence:'TEST actual paid proof'}};
const result=(i:RefundIntent)=>({ok:true,actor_id:i.actorId,intent:i.payload,status:'paid',matches_intent:true,proof:{...i.payload,reference_code:'VINREG-TEST',paid_by:i.actorId,paid_at:'2026-12-02T01:00:00Z',floor_by:id(9),floor_at:'2026-12-02T00:59:00Z',movements:[{id:id(6),method:'bank',amount:100000,shift_id:null,actor_id:i.actorId}]}});
function Harness({rpc,selected=true,actor=id(1),club=id(2),tour=id(3),authorized=true}:{rpc:RefundRpc;selected?:boolean;actor?:string;club?:string;tour?:string;authorized?:boolean}){
 const mutationLock=useRef(false),channel=useCashierRefundRecovery({actorId:actor,clubId:club,tournamentId:tour,epoch:1,enabled:true,authorized,canDispatch:authorized,rpc,mutationLock});
 return <>{selected&&<button onClick={()=>void channel.pay(intent.payload)}>Chi hoàn fixture</button>}<CashierRefundRecovery channel={channel}/></>;
}
beforeEach(()=>{localStorage.clear();Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,fn:()=>unknown)=>fn()}});});
describe('persistent cashier refund recovery',()=>{
 it('saves before dispatch and keeps the original proof after the worklist removes the row',async()=>{
  let finish:((v:{data:unknown;error:null})=>void)|undefined;
  const rpc=vi.fn<RefundRpc>().mockImplementation((i,action)=>{
   if(action==='pay'){expect(localStorage.getItem(refundJournalKey(i.actorId,i.payload.club_id))).toContain(i.payload.refund_id);return Promise.reject(Error('lost ACK'));}
   return new Promise(resolve=>{finish=resolve;});
  });
  const view=render(<Harness rpc={rpc}/>);fireEvent.click(screen.getByText('Chi hoàn fixture'));
  await waitFor(()=>expect(rpc.mock.calls.some(c=>c[1]==='read')).toBe(true));view.rerender(<Harness rpc={rpc} selected={false}/>);
  finish!({data:result(intent),error:null});await screen.findByTestId('cashier-refund-proof');
  expect(rpc.mock.calls.filter(c=>c[1]==='pay')).toHaveLength(1);expect(rpc.mock.calls.find(c=>c[1]==='read')?.[0]).toEqual(intent);
  expect(JSON.parse(localStorage.getItem(refundJournalKey(id(1),id(2)))!).state).toBe('settled');
 });
 it('recovers an existing journal on mount using read only',async()=>{
  saveRefundJournal(localStorage,intent,'pending');const rpc=vi.fn<RefundRpc>().mockImplementation(async i=>({data:result(i),error:null}));
  render(<Harness rpc={rpc} selected={false}/>);await screen.findByTestId('cashier-refund-proof');expect(rpc.mock.calls.every(c=>c[1]==='read')).toBe(true);
 });
 it('immediately hides old proof on actor, club or tour change',async()=>{
  saveRefundJournal(localStorage,intent,'pending');const rpc=vi.fn<RefundRpc>().mockImplementation(async i=>({data:result(i),error:null}));
  const view=render(<Harness rpc={rpc}/>);await screen.findByTestId('cashier-refund-proof');
  view.rerender(<Harness rpc={rpc} tour={id(8)}/>);expect(screen.queryByTestId('cashier-refund-proof')).not.toBeInTheDocument();
  view.rerender(<Harness rpc={rpc} actor={id(8)} club={id(7)}/>);expect(screen.queryByText('VINREG-TEST')).not.toBeInTheDocument();
 });
 it('keeps the pending intent and hides proof when the server denies current authority',async()=>{
  saveRefundJournal(localStorage,intent,'pending');const rpc=vi.fn<RefundRpc>().mockResolvedValue({data:{ok:false,error:'actor_not_allowed'},error:null});
  render(<Harness rpc={rpc} selected={false}/>);await screen.findByRole('alert');expect(screen.queryByTestId('cashier-refund-proof')).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(refundJournalKey(id(1),id(2)))!).state).toBe('pending');expect(rpc.mock.calls.every(c=>c[1]==='read')).toBe(true);
 });
 it('never dispatches when durable storage fails',async()=>{
  vi.spyOn(Storage.prototype,'setItem').mockImplementationOnce(()=>{throw Error('quota');});const rpc=vi.fn<RefundRpc>();
  render(<Harness rpc={rpc}/>);fireEvent.click(screen.getByText('Chi hoàn fixture'));await screen.findByText(/Chưa gửi yêu cầu/);expect(rpc).not.toHaveBeenCalled();
 });
 it('does not show an old proof after another tab replaces the journal while settlement waits',async()=>{
  saveRefundJournal(localStorage,intent,'pending');let release:(()=>void)|undefined;
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,fn:()=>unknown)=>new Promise((resolve,reject)=>{release=()=>{try{resolve(fn());}catch(e){reject(e);}};})}});
  const rpc=vi.fn<RefundRpc>().mockImplementation((i,_action,signal)=>i.payload.refund_id===id(5)?Promise.resolve({data:result(i),error:null}):new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('abort')))));
  render(<Harness rpc={rpc} selected={false}/>);await waitFor(()=>expect(release).toBeDefined());
  saveRefundJournal(localStorage,intent,'settled');const next={...intent,payload:{...intent.payload,refund_id:id(8)}};saveRefundJournal(localStorage,next,'pending');
  fireEvent(window,new StorageEvent('storage',{key:refundJournalKey(id(1),id(2))}));await waitFor(()=>expect(rpc.mock.calls.some(c=>c[0].payload.refund_id===id(8))).toBe(true));
  await act(async()=>release!());expect(screen.queryByTestId('cashier-refund-proof')).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(refundJournalKey(id(1),id(2)))!).intent.payload.refund_id).toBe(id(8));
 });
 it('does not accept a stale paid read while hidden; resuming only reads the original intent',async()=>{
  saveRefundJournal(localStorage,intent,'pending');let finish:((reply:{data:unknown;error:null})=>void)|undefined;
  const rpc=vi.fn<RefundRpc>().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockImplementation(async i=>({data:result(i),error:null}));
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(false);
  try{render(<Harness rpc={rpc} selected={false}/>);await waitFor(()=>expect(finish).toBeDefined());hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
   await act(async()=>finish!({data:result(intent),error:null}));expect(screen.queryByTestId('cashier-refund-proof')).not.toBeInTheDocument();
   expect(JSON.parse(localStorage.getItem(refundJournalKey(id(1),id(2)))!).state).toBe('pending');
   hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));await screen.findByTestId('cashier-refund-proof');expect(rpc.mock.calls.every(c=>c[1]==='read')).toBe(true);
  }finally{hidden.mockRestore();}
 });
 it('does not abort an in-flight payment when selected-row state rerenders in the same scope',async()=>{
  let finish:((reply:{data:unknown;error:null})=>void)|undefined,signal:AbortSignal|undefined;
  const rpc=vi.fn<RefundRpc>().mockImplementationOnce((_i,_a,s)=>{signal=s;return new Promise(resolve=>{finish=resolve;});}).mockImplementation(async i=>({data:result(i),error:null}));
  const view=render(<Harness rpc={rpc}/>);fireEvent.click(screen.getByText('Chi hoàn fixture'));await waitFor(()=>expect(finish).toBeDefined());
  view.rerender(<Harness rpc={rpc} selected={false}/>);expect(signal?.aborted).toBe(false);
  await act(async()=>finish!({data:result(intent),error:null}));await screen.findByTestId('cashier-refund-proof');expect(rpc.mock.calls.filter(c=>c[1]==='pay')).toHaveLength(1);
 });
 it('only resends the saved business intent after a verified not-paid read and an explicit click',async()=>{
  saveRefundJournal(localStorage,intent,'pending');const rpc=vi.fn<RefundRpc>().mockImplementation(async(i,action)=>({error:null,data:action==='read'
   ?{ok:true,actor_id:i.actorId,intent:i.payload,status:'not_paid',refund_status:'floor_cleared'}:result(i)}));
  render(<Harness rpc={rpc} selected={false}/>);await waitFor(()=>expect(screen.getByRole('button',{name:'Gửi lại cùng yêu cầu hoàn'})).toBeEnabled());
  expect(rpc.mock.calls.every(c=>c[1]==='read')).toBe(true);expect(screen.getByText(/mã ngân hàng REFUND386-TEST/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Gửi lại cùng yêu cầu hoàn'}));await screen.findByTestId('cashier-refund-proof');
  expect(rpc.mock.calls.find(c=>c[1]==='pay')?.[0]).toEqual(intent);
 });
});
