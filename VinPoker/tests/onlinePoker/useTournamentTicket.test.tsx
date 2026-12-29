import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {useTournamentTicket} from '@/lib/onlinePoker/useTournamentTicket';
import {ticketIntentKey,parseTicketView,parseBearerChoices} from '@/lib/onlinePoker/tournamentTicket';
const h=vi.hoisted(()=>({read:vi.fn(),apply:vi.fn(),hash:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentTicket',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentTicket')>(),readTicketReceipt:(...args:unknown[])=>h.read(...args),applyTicketIntent:(...args:unknown[])=>h.apply(...args),hashTicketCode:(...args:unknown[])=>h.hash(...args)}));
const id='11111111-1111-4111-8111-111111111111',backend='https://test.example',fingerprint='a'.repeat(64),key=ticketIntentKey(id,backend,id);
const original={version:1,actorId:id,backend,clubId:id,requestId:id,operation:'redeem',payload:{ticketId:id,targetTournamentId:id,codeHash:fingerprint,redeemedForPlayerId:id,sourceEntryId:null},expected:{winnerPlayerId:id,recipientName:'Winner',targetName:'Target',buyInVnd:'100000',feeVnd:'0',entryPriceVnd:'100000'}};
const identity={actorId:id,clubId:id,activeTournamentId:id,denied:false},client={} as Parameters<typeof useTournamentTicket>[0],empty={view:null,choices:null,selectedPlayerId:null,code:''};
const ready=()=>{
 const view=parseTicketView({version:1,actorId:id,clubId:id,ticketId:id,codeHash:fingerprint,status:'issued',serial:1,winnerPlayerId:id,winnerName:'Winner',targetTournamentId:id,targetTournamentName:'Target',targetEntryPriceVnd:'100000',targetBuyInVnd:'100000',targetFeeVnd:'0',redeemedForPlayerId:null,effectiveReceipt:null},id,id);
 const choices=parseBearerChoices({version:1,actorId:id,clubId:id,ticketId:id,targetTournamentId:id,query:'',choices:[{playerId:id,displayName:'Winner',entryMode:'fresh',sourceEntryId:null,latestEntryNumber:null,latestEntryStatus:null}]},view,'');
 return{view,choices,selectedPlayerId:id,code:'33333333-3333-4333-8333-333333333333'};
};
beforeEach(()=>{h.read.mockReset();h.apply.mockReset();h.hash.mockReset().mockResolvedValue(fingerprint);localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});localStorage.setItem(key,JSON.stringify(original));});afterEach(cleanup);
describe('Cashier ticket original-request recovery',()=>{
 it('hides a settled receipt when its current authority can no longer be verified, without recreating a write intent',async()=>{
  h.read.mockResolvedValueOnce({kind:'confirmed',originalReceipt:{receiptCode:'TEST'},effectiveReceipt:{receiptCode:'TEST',status:'redeemed'}}).mockRejectedValue(Object.assign(Error('role revoked'),{reason:'not_allowed'}));const{result}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),vi.fn()));await act(async()=>result.current.resume());await waitFor(()=>expect(h.read.mock.calls.length).toBeGreaterThanOrEqual(2));await waitFor(()=>expect(result.current.outcome).toBeNull());expect(localStorage.getItem(key)).toBeNull();expect(h.apply).not.toHaveBeenCalled();
 });
 it('updates a settled own receipt when owner subsequently reverses the unused voucher, without another write',async()=>{
  const confirmed={kind:'confirmed',originalReceipt:{receiptCode:'TEST',status:'redeemed'},effectiveReceipt:{receiptCode:'TEST',status:'redeemed'}},reversed={...confirmed,effectiveReceipt:{receiptCode:'TEST',status:'reversed'}};
  h.read.mockResolvedValueOnce(confirmed).mockResolvedValueOnce(confirmed).mockResolvedValue(reversed);const{result}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),vi.fn()));await act(async()=>result.current.resume());await waitFor(()=>expect(result.current.outcome?.proof.kind==='confirmed'&&result.current.outcome.proof.effectiveReceipt.status).toBe('reversed'),{timeout:4000});expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();
 });
 it('persists before one dispatch despite double click and keeps only the hash after an unknown reply',async()=>{
  localStorage.removeItem(key);let finish:(value:string)=>void;h.hash.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));h.apply.mockRejectedValue(Error('lost'));const frame=ready(),{result}=renderHook(()=>useTournamentTicket(client,backend,identity,frame,vi.fn(),vi.fn()));
  act(()=>{void result.current.begin();void result.current.begin();});expect(h.hash).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBeNull();await act(async()=>finish(fingerprint));await waitFor(()=>expect(h.apply).toHaveBeenCalledTimes(1));
  const raw=localStorage.getItem(key);expect(raw).not.toBeNull();expect(raw).not.toContain(frame.code);expect(h.apply.mock.calls[0][1].requestId).toBe(JSON.parse(raw!).requestId);
 });
 it('does not persist a late fingerprint after explicit retirement',async()=>{
  localStorage.removeItem(key);let finish:(value:string)=>void;h.hash.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const frame=ready(),{result}=renderHook(()=>useTournamentTicket(client,backend,identity,frame,vi.fn(),vi.fn()));
  act(()=>{void result.current.begin();});act(()=>result.current.retire());await act(async()=>finish(fingerprint));expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();
 });
 it('resends the same original recipient/key after verified rescan rather than replacing them with a new selection',async()=>{
  h.read.mockResolvedValue({kind:'missing'});h.apply.mockResolvedValue({kind:'confirmed',originalReceipt:{receiptCode:'TEST'},effectiveReceipt:{receiptCode:'TEST'}});const frame={...ready(),selectedPlayerId:'22222222-2222-4222-8222-222222222222'},{result}=renderHook(()=>useTournamentTicket(client,backend,identity,frame,vi.fn(),vi.fn()));
  await act(async()=>result.current.resume());expect(h.apply.mock.calls[0][1]).toEqual(original);expect(localStorage.getItem(key)).toBeNull();
 });
 it('recovers a committed own alias without a code or another write, even with changing callback identities',async()=>{
  h.read.mockResolvedValue({kind:'confirmed',originalReceipt:{receiptCode:'TEST'},effectiveReceipt:{receiptCode:'TEST'}});
  const{result,rerender}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),vi.fn()));rerender();
  await act(async()=>result.current.resume());expect(h.read.mock.calls[0][1]).toEqual(original);expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBeNull();expect(result.current.outcome?.proof.kind).toBe('confirmed');
 });
 it('keeps a truly missing proof and asks for rescan, without replacing its key',async()=>{
  h.read.mockResolvedValue({kind:'missing'});const{result}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),vi.fn()));
  await act(async()=>result.current.resume());expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(JSON.stringify(original));expect(result.current.issue).toContain('Quét lại');
 });
 it('keeps the journal on current-role denial',async()=>{
  h.read.mockRejectedValue(Object.assign(Error('denied'),{reason:'not_allowed'}));const{result}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),vi.fn()));
  await act(async()=>result.current.resume());expect(h.apply).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(JSON.stringify(original));
 });
 it('retires a pending proof on hidden tab and ignores its late confirmation',async()=>{
  let finish:(value:unknown)=>void;h.read.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const clear=vi.fn(),{result}=renderHook(()=>useTournamentTicket(client,backend,identity,empty,vi.fn(),clear));
  act(()=>{void result.current.resume();});await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(1));
  act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await act(async()=>finish({kind:'confirmed'}));
  expect(localStorage.getItem(key)).toBe(JSON.stringify(original));expect(result.current.outcome).toBeNull();expect(clear).toHaveBeenCalled();
 });
 it('ignores a proof started before changing the counter tournament',async()=>{
  let finish:(value:unknown)=>void;h.read.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const{result,rerender}=renderHook(({who})=>useTournamentTicket(client,backend,who,empty,vi.fn(),vi.fn()),{initialProps:{who:identity}});
  act(()=>{void result.current.resume();});await waitFor(()=>expect(h.read).toHaveBeenCalledTimes(1));rerender({who:{...identity,activeTournamentId:'22222222-2222-4222-8222-222222222222'}});await act(async()=>finish({kind:'confirmed'}));expect(localStorage.getItem(key)).toBe(JSON.stringify(original));expect(result.current.outcome).toBeNull();
 });
});
