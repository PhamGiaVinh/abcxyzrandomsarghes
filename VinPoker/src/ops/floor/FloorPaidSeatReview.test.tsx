import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import FloorPaidSeatReview from './FloorPaidSeatReview';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>client}));
const client={rpc};
const clubId='11111111-1111-4111-8111-111111111111',tour='22222222-2222-4222-8222-222222222222';
const row={registration_id:'33333333-3333-4333-8333-333333333333',reference_code:'VINQ123456789ABC',player_name:'TEST A',reason:'starting_stack_missing'};
const data={club_id:clubId,tournament_id:tour,items:[row]};
const view=(tournamentId=tour)=><FloorPaidSeatReview clubId={clubId} tournamentId={tournamentId}/>;
const respond=(value:unknown)=>({abortSignal:()=>Promise.resolve({data:value,error:null})});
afterEach(()=>{cleanup();rpc.mockReset()});

it('displays the same paid reference and refreshes after seating without a write',async()=>{
 rpc.mockReturnValueOnce(respond(data)).mockReturnValue(respond({...data,items:[]}));
 render(view());
 expect(await screen.findByText(row.reference_code)).toBeTruthy();
 expect(screen.getByText('TEST A')).toBeTruthy();
 expect(screen.getByText(/stack khởi điểm/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Kiểm tra lại ghế'}));
 await waitFor(()=>expect(screen.queryByText(row.reference_code)).toBeNull());
 expect(rpc.mock.calls).toEqual(Array(2).fill(['get_floor_paid_seat_review_v1',{p_club_id:clubId,p_tournament_id:tour}]));
});
it.each([{...data,club_id:tour},{...data,tournament_id:clubId},{...data,items:[row,row]},{...data,items:[{...row,reason:'unknown'}]}])('rejects inconsistent scope or rows',async value=>{
 rpc.mockReturnValue(respond(value));render(view());
 expect(await screen.findByRole('alert')).toBeTruthy();
 expect(screen.queryByText(row.reference_code)).toBeNull();
});
it('discards a previous tournament response after switching',async()=>{
 let finish!:(value:unknown)=>void;
 rpc.mockReturnValueOnce({abortSignal:()=>new Promise(resolve=>{finish=resolve})}).mockReturnValue(respond({...data,tournament_id:clubId,items:[]}));
 const app=render(view());app.rerender(view(clubId));
 await act(async()=>finish({data,error:null}));
 expect(screen.queryByText(row.reference_code)).toBeNull();
});
it('removes the customer if access is lost and distinguishes failed reads from empty results',async()=>{
 rpc.mockReturnValueOnce(respond(data)).mockReturnValue({abortSignal:()=>Promise.resolve({data,error:{code:'42501'}})});
 render(view());await screen.findByText(row.reference_code);
 fireEvent.click(screen.getByRole('button',{name:'Kiểm tra lại ghế'}));
 await screen.findByRole('alert');
 expect(screen.queryByText(row.reference_code)).toBeNull();
});

it('clears the old list offline and ignores a late response after the seat is resolved',async()=>{
 const network=vi.spyOn(window.navigator,'onLine','get').mockReturnValue(true);
 let finish!:(value:unknown)=>void;
 let signal!:AbortSignal;
 try {
  rpc.mockReturnValueOnce(respond(data)).mockReturnValueOnce({abortSignal:(s:AbortSignal)=>{
   signal=s;
   return new Promise(resolve=>{finish=resolve});
  }}).mockReturnValue(respond({...data,items:[]}));
  render(view());
  await screen.findByText(row.reference_code);
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra lại ghế'}));
  network.mockReturnValue(false);
  fireEvent(window,new Event('offline'));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText(row.reference_code)).toBeNull();
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra lại ghế'}));
  expect(rpc).toHaveBeenCalledTimes(2);
  network.mockReturnValue(true);
  fireEvent(window,new Event('online'));
  await waitFor(()=>expect(screen.queryByRole('alert')).toBeNull());
  await act(async()=>finish({data,error:null}));
  expect(screen.queryByText(row.reference_code)).toBeNull();
  expect(rpc.mock.calls).toEqual(Array(3).fill(['get_floor_paid_seat_review_v1',{p_club_id:clubId,p_tournament_id:tour}]));
 } finally {network.mockRestore();}
});

it('starts offline without reading and checks immediately on reconnect',async()=>{
 const network=vi.spyOn(window.navigator,'onLine','get').mockReturnValue(false);
 try {
  rpc.mockReturnValue(respond(data));
  const app=render(view());
  expect(rpc).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toBeTruthy();
  network.mockReturnValue(true);
  fireEvent(window,new Event('online'));
  await screen.findByText(row.reference_code);
  app.unmount();
  fireEvent(window,new Event('online'));
  expect(rpc).toHaveBeenCalledTimes(1);
 } finally {network.mockRestore();}
});
