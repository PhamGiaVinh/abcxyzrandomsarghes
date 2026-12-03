import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ControlledSatelliteTicketPanel} from '@/components/cashier/ControlledSatelliteTicketPanel';
const h=vi.hoisted(()=>({verify:vi.fn(),choices:vi.fn(),apply:vi.fn()}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>({}),useSupabaseBackendScope:()=> 'https://test.example'}));
vi.mock('@/lib/onlinePoker/tournamentTicket',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentTicket')>(),verifyTicket:(...args:unknown[])=>h.verify(...args),readBearerChoices:(...args:unknown[])=>h.choices(...args),applyTicketIntent:(...args:unknown[])=>h.apply(...args)}));
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',code='33333333-3333-4333-8333-333333333333';
const view={version:1,actorId:id,clubId:id,ticketId:id,codeHash:'a'.repeat(64),status:'issued',serial:1,winnerPlayerId:id,winnerName:'Winner',targetTournamentId:id,targetTournamentName:'Target',targetEntryPriceVnd:'100000',targetBuyInVnd:'100000',targetFeeVnd:'0',redeemedForPlayerId:null,effectiveReceipt:null};
const options={version:1,actorId:id,clubId:id,ticketId:id,targetTournamentId:id,query:'',choices:[{playerId:id,displayName:'Winner',entryMode:'fresh',sourceEntryId:null,latestEntryNumber:null,latestEntryStatus:null}]};
beforeEach(()=>{h.verify.mockReset().mockResolvedValue(view);h.choices.mockReset().mockResolvedValue(options);h.apply.mockReset();localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});});
afterEach(cleanup);
const mount=(tour=id,select=vi.fn())=>render(<ControlledSatelliteTicketPanel scope="test" actorId={id} clubId={id} activeTournamentId={tour} onSelectTournament={select} onSettled={vi.fn()}/>);
const scan=()=>{fireEvent.change(screen.getByLabelText('Mã vé riêng'),{target:{value:code}});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra vé',exact:true}));};
describe('Controlled Cashier named ticket selection',()=>{
 it('requires explicit recipient and the correct counter tournament before offering dispatch',async()=>{
  const select=vi.fn();mount(other,select);scan();const radio=await screen.findByRole('radio'),submit=screen.getByRole('button',{name:'Xác nhận đổi vé và nhận ghế'});expect(radio).not.toBeChecked();expect(submit).toBeDisabled();fireEvent.click(radio);expect(submit).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Chọn giải đích của vé'}));expect(select).toHaveBeenCalledWith(id);expect(h.apply).not.toHaveBeenCalled();
 });
 it('does not reuse a late verification after the private code changes',async()=>{
  let finish:(value:unknown)=>void;h.verify.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();scan();await waitFor(()=>expect(h.verify).toHaveBeenCalledTimes(1));fireEvent.change(screen.getByLabelText('Mã vé riêng'),{target:{value:other}});await act(async()=>finish(view));expect(screen.queryByRole('radio')).toBeNull();expect(h.choices).not.toHaveBeenCalled();expect(h.apply).not.toHaveBeenCalled();
 });
 it('clears the private code and ignores a late verification after visibility retirement',async()=>{
  let finish:(value:unknown)=>void;h.verify.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();scan();await waitFor(()=>expect(h.verify).toHaveBeenCalledTimes(1));act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await act(async()=>finish(view));expect(screen.getByLabelText('Mã vé riêng')).toHaveValue('');expect(screen.queryByRole('radio')).toBeNull();expect(h.apply).not.toHaveBeenCalled();
 });
});
