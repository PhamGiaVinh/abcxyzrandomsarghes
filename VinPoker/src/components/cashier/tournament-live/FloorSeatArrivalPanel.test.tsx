import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {FloorSeatArrivalPanel} from './FloorSeatArrivalPanel';
import {arrivalJournalKey,type EntryArrivalIntent} from '@/lib/floorEntryArrivalIntent';
import type {FloorTableControlV3Result} from '@/lib/floorTableControlV3';
const id=(n:number)=>`38310000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),payload={tournament_id:id(3),entry_id:id(4),player_id:id(5),tournament_table_id:id(6),
 table_session_id:id(7),seat_id:id(8),seat_number:3,control_epoch:2};
const attendance={...payload,id:id(9),club_id:club,customer_ref:id(5),confirmed_by:actor,confirmed_at:'2026-12-01T15:00:00Z'};
const response=(intent:EntryArrivalIntent,status='confirmed')=>({ok:true as const,data:{ok:true,actor_id:intent.actorId,
 request_id:intent.requestId,intent:intent.payload,status,attendance,already_confirmed:false}});
const missing=()=>({ok:true as const,data:{ok:true,tournament_id:payload.tournament_id,entry_id:payload.entry_id,status:'not_found',attendance:null}});
const client=()=>({getEntryArrival:vi.fn(async():Promise<FloorTableControlV3Result<unknown>>=>missing()),
 resolveEntryArrival:vi.fn(async(intent:EntryArrivalIntent,_action:'confirm'|'read'|'cancel',_signal?:AbortSignal):Promise<FloorTableControlV3Result<unknown>>=>response(intent))});
const originalLocks=Object.getOwnPropertyDescriptor(navigator,'locks');
beforeEach(()=>{localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,callback:()=>unknown)=>callback()}});});
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear();Reflect.deleteProperty(document,'hidden');
 if(originalLocks)Object.defineProperty(navigator,'locks',originalLocks);else Reflect.deleteProperty(navigator,'locks');});
describe('Floor confirms actual received seat',()=>{
 it('suspends background arrival reads during a move and revalidates before enabling confirmation',async()=>{
  vi.useFakeTimers();
  try{
   const api=client();
   const panel=(moveOpen:boolean)=><FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api} moveOpen={moveOpen}/>;
   const view=render(panel(false));
   await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
   const confirm=()=>screen.getByRole('button',{name:'Xác nhận đã nhận ghế'});
   expect(confirm()).toBeEnabled();
   view.rerender(panel(true));
   await act(async()=>{await vi.advanceTimersByTimeAsync(6000);});
   expect(api.getEntryArrival).toHaveBeenCalledTimes(1);
   let release!:()=>void;
   api.getEntryArrival.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve(missing());}));
   view.rerender(panel(false));
   expect(confirm()).toBeDisabled();
   expect(api.getEntryArrival).toHaveBeenCalledTimes(2);
   await act(async()=>release());
   expect(confirm()).toBeEnabled();
   await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
   expect(api.getEntryArrival).toHaveBeenCalledTimes(3);
   expect(api.resolveEntryArrival).not.toHaveBeenCalled();
  }finally{vi.useRealTimers();}
 });
 it('does not carry arrival permission across a move when the refreshed read is denied',async()=>{
  const api=client(),props={actorId:actor,clubId:club,payload,client:api};
  const view=render(<FloorSeatArrivalPanel {...props}/>);
  const confirm=()=>screen.getByRole('button',{name:'Xác nhận đã nhận ghế'});
  await waitFor(()=>expect(confirm()).toBeEnabled());
  view.rerender(<FloorSeatArrivalPanel {...props} moveOpen/>);
  expect(confirm()).toBeDisabled();
  act(()=>{window.dispatchEvent(new Event('focus'));});
  expect(api.getEntryArrival).toHaveBeenCalledTimes(1);
  api.getEntryArrival.mockResolvedValueOnce({ok:false,error:'actor_not_allowed'} as never);
  view.rerender(<FloorSeatArrivalPanel {...props}/>);
  await screen.findByRole('alert');
  expect(confirm()).toBeDisabled();
  fireEvent.click(confirm());
  expect(api.resolveEntryArrival).not.toHaveBeenCalled();
 });
 it('does not infer arrival from auto-seating and records only on the explicit action',async()=>{
  const api=client();render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  const button=await screen.findByRole('button',{name:'Xác nhận đã nhận ghế'});await waitFor(()=>expect(button).toBeEnabled());
  expect(api.resolveEntryArrival).not.toHaveBeenCalled();fireEvent.click(button);fireEvent.click(button);
  expect(await screen.findByTestId('floor-entry-arrival-confirmed')).toHaveAttribute('data-entry-id',payload.entry_id);
  expect(api.resolveEntryArrival).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(arrivalJournalKey(actor,payload.tournament_id,payload.entry_id))!).state).toBe('settled');
 });
 it('recovers a lost response after reload with a read of the exact pending intent',async()=>{
  const api=client();let original!:EntryArrivalIntent;
  api.resolveEntryArrival.mockImplementation(async intent=>{original=intent;return{ok:false,error:'network'} as never;});
  const view=render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'}));
  await screen.findByRole('button',{name:'Kiểm tra xác nhận đang chờ'});view.unmount();
  api.resolveEntryArrival.mockImplementation(async intent=>response(intent));
  render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Kiểm tra xác nhận đang chờ'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra xác nhận đang chờ'}));
  await screen.findByTestId('floor-entry-arrival-confirmed');
  expect(api.resolveEntryArrival.mock.calls.map(args=>args[1])).toEqual(['confirm','read']);
  expect(api.resolveEntryArrival.mock.calls[1][0]).toEqual(original);
 });
 it('does not publish a late receipt or settle the old actor journal after actor changes',async()=>{
  const api=client();let release!:(v:ReturnType<typeof response>)=>void;
  api.resolveEntryArrival.mockImplementation(intent=>new Promise(resolve=>{release=()=>resolve(response(intent));}));
  const view=render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'}));await waitFor(()=>expect(api.resolveEntryArrival).toHaveBeenCalledOnce());
  view.rerender(<FloorSeatArrivalPanel actorId={id(22)} clubId={club} payload={payload} client={api}/>);
  await act(async()=>release(response(api.resolveEntryArrival.mock.calls[0][0])));
  expect(screen.queryByTestId('floor-entry-arrival-confirmed')).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(arrivalJournalKey(actor,payload.tournament_id,payload.entry_id))!).state).toBe('pending');
 });
 it('keeps a confirmation in flight when the parent refreshes the same entry',async()=>{
  const api=client();let release!:()=>void;
  api.resolveEntryArrival.mockImplementation(intent=>new Promise(resolve=>{release=()=>resolve(response(intent));}));
  const view=render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'}));await waitFor(()=>expect(api.resolveEntryArrival).toHaveBeenCalledOnce());
  const signal=api.resolveEntryArrival.mock.calls[0][2];
  view.rerender(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={{...payload}} client={api}/>);
  expect(signal?.aborted).toBe(false);
  view.rerender(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api} moveOpen/>);
  expect(signal?.aborted).toBe(false);await act(async()=>release());
  await screen.findByTestId('floor-entry-arrival-confirmed');
 });
 it('keeps unavailable distinct from not confirmed and blocks a new write',async()=>{
  const api=client();api.getEntryArrival.mockResolvedValue({ok:false,error:'not authorized'} as never);
  render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeDisabled();
  expect(api.resolveEntryArrival).not.toHaveBeenCalled();
 });
 it('hides saved participation proof when the current read is denied',async()=>{
  const api=client();api.getEntryArrival.mockResolvedValueOnce({ok:true,data:{ok:true,tournament_id:payload.tournament_id,
   entry_id:payload.entry_id,status:'confirmed',attendance}});
  render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await screen.findByTestId('floor-entry-arrival-confirmed');api.getEntryArrival.mockResolvedValue({ok:false,error:'actor_not_allowed'} as never);
  fireEvent.click(screen.getByRole('button',{name:'Tải lại xác nhận nhận ghế'}));await screen.findByRole('alert');
  expect(screen.queryByTestId('floor-entry-arrival-confirmed')).not.toBeInTheDocument();
 });
 it('bounds an unavailable context read and never accepts its late proof',async()=>{
  vi.useFakeTimers();const api=client();let release!:(value:Awaited<ReturnType<typeof api.getEntryArrival>>)=>void;
  api.getEntryArrival.mockImplementation(()=>new Promise(()=>{})).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  try{
   render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
   await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
   expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
   expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeDisabled();
   await act(async()=>release({ok:true,data:{ok:true,tournament_id:payload.tournament_id,entry_id:payload.entry_id,status:'confirmed',attendance}}));
   expect(screen.queryByTestId('floor-entry-arrival-confirmed')).not.toBeInTheDocument();expect(api.resolveEntryArrival).not.toHaveBeenCalled();
  }finally{cleanup();vi.useRealTimers();}
 });
 it('does not dispatch an operation when its durable journal cannot be saved',async()=>{
  const api=client();render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'})).toBeEnabled());
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new DOMException('quota','QuotaExceededError');});
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã nhận ghế'}));
  await screen.findByText(/Chưa gửi xác nhận/);expect(api.resolveEntryArrival).not.toHaveBeenCalled();
 });
 it.each(['cancelled','rejected'] as const)('rechecks access immediately after %s before permitting another confirmation',async status=>{
  vi.useFakeTimers();
  try{
   const api=client();
   api.resolveEntryArrival.mockImplementationOnce(async()=>({ok:false,error:'network'} as never))
    .mockImplementationOnce(async intent=>({ok:true,data:{ok:true,actor_id:actor,request_id:intent.requestId,
     intent:intent.payload,status,error:status==='rejected'?'stale_table_session':undefined}}));
   render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
   const flush=()=>act(async()=>{await vi.advanceTimersByTimeAsync(0);});
   await flush();
   const confirm=()=>screen.getByRole('button',{name:'Xác nhận đã nhận ghế'});
   fireEvent.click(confirm());await flush();
   let release!:()=>void;
   api.getEntryArrival.mockImplementationOnce(()=>new Promise(resolve=>{
    release=()=>resolve(status==='cancelled'?missing():{ok:false,error:'actor_not_allowed'} as never);
   }));
   fireEvent.click(screen.getByRole('button',{name:status==='cancelled'?'Đóng yêu cầu chưa ghi':'Gửi lại cùng yêu cầu xác nhận'}));
   await flush();
   expect(api.getEntryArrival).toHaveBeenCalledTimes(2);
   expect(confirm()).toBeDisabled();
   expect(api.resolveEntryArrival.mock.calls[1][0]).toEqual(api.resolveEntryArrival.mock.calls[0][0]);
   await act(async()=>release());
   if(status==='cancelled')expect(confirm()).toBeEnabled();
   else{expect(confirm()).toBeDisabled();expect(screen.getByRole('alert')).toBeInTheDocument();}
   expect(api.resolveEntryArrival).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
 });
 it('keeps a rejected seat locked through receipt refresh and permits the next session',async()=>{
  const api=client();
  api.resolveEntryArrival.mockImplementationOnce(async intent=>({ok:true,data:{ok:true,actor_id:actor,
   request_id:intent.requestId,intent:intent.payload,status:'rejected',error:'seat_context_changed'}}));
  const panel=(session:string)=><FloorSeatArrivalPanel actorId={actor} clubId={club}
   payload={{...payload,table_session_id:session}} client={api}/>;
  const view=render(panel(payload.table_session_id));
  const confirm=()=>screen.getByRole('button',{name:'Xác nhận đã nhận ghế'});
  await waitFor(()=>expect(confirm()).toBeEnabled());
  fireEvent.click(confirm());
  await screen.findByText(/Ghế hoặc phiên bàn đã thay đổi/);
  await waitFor(()=>expect(api.getEntryArrival).toHaveBeenCalledTimes(2));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Tải lại xác nhận nhận ghế'}));});
  expect(api.getEntryArrival).toHaveBeenCalledTimes(3);
  expect(confirm()).toBeDisabled();
  fireEvent.click(confirm());
  expect(api.resolveEntryArrival).toHaveBeenCalledOnce();
  view.rerender(panel(id(97)));
  await waitFor(()=>expect(confirm()).toBeEnabled());
  expect(screen.queryByText(/Ghế hoặc phiên bàn đã thay đổi/)).toBeNull();
 });
 it('does not lock a new seat when a retained request from a previous session is rejected',async()=>{
  const api=client();
  api.resolveEntryArrival.mockImplementationOnce(async()=>({ok:false,error:'network'} as never))
   .mockImplementationOnce(async intent=>({ok:true,data:{ok:true,actor_id:actor,request_id:intent.requestId,
    intent:intent.payload,status:'rejected',error:'seat_context_changed'}}));
  const view=render(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={payload} client={api}/>);
  const confirm=()=>screen.getByRole('button',{name:'Xác nhận đã nhận ghế'});
  await waitFor(()=>expect(confirm()).toBeEnabled());
  fireEvent.click(confirm());await screen.findByText(/Chưa xác minh được kết quả/);
  view.rerender(<FloorSeatArrivalPanel actorId={actor} clubId={club} payload={{...payload,table_session_id:id(98)}} client={api}/>);
  const retry=await screen.findByRole('button',{name:'Gửi lại cùng yêu cầu xác nhận'});
  await waitFor(()=>expect(retry).toBeEnabled());fireEvent.click(retry);
  await waitFor(()=>expect(confirm()).toBeEnabled());
  expect(api.resolveEntryArrival.mock.calls[1][0]).toEqual(api.resolveEntryArrival.mock.calls[0][0]);
 });
});
