import {act,cleanup,render,screen} from '@testing-library/react';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import OnlinePokerTable from '@/pages/OnlinePokerTable';
const m=vi.hoisted(()=>({leave:vi.fn(),read:vi.fn(),table:'22222222-2222-4222-8222-222222222222',actor:'11111111-1111-4111-8111-111111111111',session:{access_token:'test-session'}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:m.actor},session:m.session,loading:false,authError:null})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@/lib/onlinePoker/tournamentReads',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentReads')>(),TOURNAMENT_PLAY_UI_ENABLED:true,readPlayContext:(...args:unknown[])=>m.read(...args)}));
vi.mock('@/lib/onlinePoker/useOnlinePoker',()=>({useTableHand:()=>({hand:null,seats:[{seatNo:1,userId:m.actor,stack:'1000',status:'sitting'}],mySeatNo:1,myUserId:m.actor,hostUserId:m.actor,amIHost:true,legal:null,loading:false,dealSignal:0,dealSeats:[],refresh:vi.fn(),applyServerView:vi.fn(),actions:{leaveTable:m.leave}}),useTableMeta:()=>({id:m.table,name:'Friends TEST',maxSeats:2,sb:'10',bb:'20',status:'open',minBuyin:'1000',maxBuyin:'10000',startingStack:'1000',hostUserId:m.actor})}));
vi.mock('@/components/poker/SeatRing',()=>({SeatRing:()=>null}));
vi.mock('@/components/poker/HeroHud',()=>({HeroHud:()=>null}));
beforeEach(()=>{m.leave.mockReset().mockResolvedValue({outcome:'ok'});m.read.mockReset().mockResolvedValue({mode:'practice'});Object.defineProperty(document,'hidden',{configurable:true,value:false});window.history.replaceState(null,'','/poker/table/'+m.table);});afterEach(cleanup);
const open=()=>render(<MemoryRouter initialEntries={['/poker/table/'+m.table]}><Routes><Route path="/poker/table/:tableId" element={<OnlinePokerTable/>}/></Routes></MemoryRouter>);
describe('practice membership under the new mode gate',()=>{
 it('does not auto-leave on same-route metadata revalidation or hide',async()=>{open();await screen.findByRole('heading',{name:'Friends TEST'});Object.defineProperty(document,'hidden',{configurable:true,value:true});act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(m.leave).not.toHaveBeenCalled();});
 it('does not auto-leave when a same-route mode recheck is denied',async()=>{open();await screen.findByRole('heading',{name:'Friends TEST'});m.read.mockRejectedValue(Object.assign(Error('denied'),{code:'42501'}));act(()=>window.dispatchEvent(new Event('offline')));await screen.findByRole('alert');expect(m.leave).not.toHaveBeenCalled();});
 it('preserves the existing SPA navigation leave behavior',async()=>{const view=open();await screen.findByRole('heading',{name:'Friends TEST'});window.history.pushState(null,'','/poker');view.unmount();expect(m.leave).toHaveBeenCalledTimes(1);});
 it('keeps the seat on a document unload',async()=>{const view=open();await screen.findByRole('heading',{name:'Friends TEST'});act(()=>window.dispatchEvent(new Event('pagehide')));window.history.pushState(null,'','/poker');view.unmount();expect(m.leave).not.toHaveBeenCalled();});
});
