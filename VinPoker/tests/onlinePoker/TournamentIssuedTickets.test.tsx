import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {TournamentIssuedTickets} from '@/components/poker/TournamentIssuedTickets';
const h=vi.hoisted(()=>({read:vi.fn(),copy:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>({})}));
vi.mock('@/lib/onlinePoker/tournamentTicket',()=>({readIssuedTickets:(...args:unknown[])=>h.read(...args)}));
const id='11111111-1111-4111-8111-111111111111',code='22222222-2222-4222-8222-222222222222',rotated='33333333-3333-4333-8333-333333333333';
const issued=(secret=code)=>({resultId:id,resultRevision:'1',tickets:[{ticketId:id,serial:1,position:1,winnerName:'Winner',winnerPlayerId:id,targetTournamentName:'Target',status:'issued',code:secret}]});
const mount=()=>render(<TournamentIssuedTickets actorId={id} clubId={id} tournamentId={id} resultId={id} resultRevision="1"/>);
beforeEach(()=>{h.read.mockReset();h.copy.mockReset().mockResolvedValue(undefined);Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:h.copy}});});
afterEach(cleanup);
describe('Floor private ticket handover',()=>{
 it('rechecks current authority before copying and never copies a cached code after denial',async()=>{
  h.read.mockResolvedValueOnce(issued()).mockRejectedValueOnce(Error('current role denied'));mount();fireEvent.click(screen.getByRole('button',{name:'Xem mã bàn giao'}));await screen.findByText('Hạng 1 · Winner');
  fireEvent.click(screen.getByRole('button',{name:'Sao chép mã vé số 1'}));await screen.findByRole('alert');expect(h.read).toHaveBeenCalledTimes(2);expect(h.copy).not.toHaveBeenCalled();expect(document.querySelector('input')).toBeNull();
 });
 it('copies the newly verified rotated code and keeps it in a password field only',async()=>{
  h.read.mockResolvedValueOnce(issued()).mockResolvedValueOnce(issued(rotated));mount();fireEvent.click(screen.getByRole('button',{name:'Xem mã bàn giao'}));await screen.findByText('Hạng 1 · Winner');fireEvent.click(screen.getByRole('button',{name:'Sao chép mã vé số 1'}));await waitFor(()=>expect(h.copy).toHaveBeenCalledWith(rotated));expect(h.copy).not.toHaveBeenCalledWith(code);expect(document.querySelector('input')?.type).toBe('password');
 });
 it('discards a late response when the tab becomes hidden',async()=>{
  let finish:(value:unknown)=>void;h.read.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();fireEvent.click(screen.getByRole('button',{name:'Xem mã bàn giao'}));
  act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await act(async()=>finish(issued()));expect(document.querySelector('input')).toBeNull();expect(h.copy).not.toHaveBeenCalled();
 });
 it('refuses handover from a different result revision',async()=>{
  h.read.mockResolvedValue({...issued(),resultRevision:'2'});mount();fireEvent.click(screen.getByRole('button',{name:'Xem mã bàn giao'}));await screen.findByRole('alert');expect(document.querySelector('input')).toBeNull();expect(h.copy).not.toHaveBeenCalled();
 });
});
