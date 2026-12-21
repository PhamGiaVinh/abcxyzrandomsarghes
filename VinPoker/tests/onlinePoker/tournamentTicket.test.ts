import {afterEach,describe,it,expect,vi} from 'vitest';
import {webcrypto,createHash} from 'node:crypto';
import {parseTicketView,parseBearerChoices,captureTicketIntent,parseTicketProof,ticketIntentKey,saveTicketIntent,readTicketIntent,clearTicketIntent,hashTicketCode} from '@/lib/onlinePoker/tournamentTicket';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),ticket=id(3),target=id(4),winner=id(5),backend='https://test.example',fingerprint='a'.repeat(64);
const snapshot=()=>({version:1,actorId:actor,clubId:club,ticketId:ticket,codeHash:fingerprint,status:'issued',serial:1,winnerPlayerId:winner,winnerName:'Winner',targetTournamentId:target,targetTournamentName:'Target TEST',targetEntryPriceVnd:'110000',targetBuyInVnd:'100000',targetFeeVnd:'10000',redeemedForPlayerId:null,effectiveReceipt:null});
const view=()=>parseTicketView(snapshot(),actor,club);
const choices=()=>parseBearerChoices({version:1,actorId:actor,clubId:club,ticketId:ticket,targetTournamentId:target,query:'',choices:[{playerId:winner,displayName:'Winner',entryMode:'fresh',sourceEntryId:null,latestEntryNumber:null,latestEntryStatus:null}]},view(),'');
const intent=()=>captureTicketIntent(view(),choices(),winner,backend,id(6),target,fingerprint);
const receipt=()=>({ok:true,status:'redeemed',ticketId:ticket,sourceTournamentId:id(10),targetTournamentId:target,winnerPlayerId:winner,redeemedForPlayerId:winner,registrationId:id(11),entryId:id(12),seatId:id(13),receiptId:id(14),receiptCode:'TEST-R-1',sourceDebitVnd:'110000',targetCreditVnd:'110000',buyInVnd:'100000',feeVnd:'10000',effectiveRequestId:id(15),redeemedBy:id(16),reversalRequestId:null});
const proof=()=>({version:1,operation:'redeem',actorId:actor,clubId:club,requestId:id(6),ticketId:ticket,targetTournamentId:target,payload:intent().payload,status:'confirmed',reason:null,originalReceipt:receipt(),effectiveReceipt:receipt()});
const locks={request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())} as LockManager;
const store=()=>{const m=new Map<string,string>();return{getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};};
afterEach(()=>vi.unstubAllGlobals());
describe('controlled ticket redemption boundary',()=>{
 it('requires actor/club and exact frozen buy-in plus fee; current non-issued tickets cannot start another redemption',()=>{
  expect(view().targetEntryPriceVnd).toBe('110000');expect(()=>parseTicketView(snapshot(),id(99),club)).toThrow();
  expect(()=>parseTicketView({...snapshot(),targetEntryPriceVnd:'100000'},actor,club)).toThrow();
  expect(()=>captureTicketIntent({...view(),status:'redeemed'},choices(),winner,backend,id(6),target,fingerprint)).toThrow();
 });
 it('freezes an explicit named beneficiary and fresh/reentry source from the matching current target choices',()=>{
  expect(intent().payload).toEqual({ticketId:ticket,targetTournamentId:target,codeHash:fingerprint,redeemedForPlayerId:winner,sourceEntryId:null});
  expect(()=>captureTicketIntent(view(),choices(),id(99),backend,id(6),target,fingerprint)).toThrow();
  expect(()=>captureTicketIntent(view(),choices(),winner,backend,id(6),id(99),fingerprint)).toThrow();
  expect(()=>captureTicketIntent(view(),choices(),winner,backend,id(6),target,'b'.repeat(64))).toThrow();
  const unavailable=choices();unavailable.choices[0].entryMode='unavailable';expect(()=>captureTicketIntent(view(),unavailable,winner,backend,id(6),target,fingerprint)).toThrow();
 });
 it('isolates one pending club intent and rejects overwrite or raw-CAS mismatch without persisting a bearer code',async()=>{
  const storage=store(),i=intent(),raw=await saveTicketIntent(storage,locks,i);
  expect(readTicketIntent(storage,actor,backend,club).intent).toEqual(i);expect(readTicketIntent(storage,actor,backend,id(99)).intent).toBeNull();
  expect(Object.keys(i.payload)).toEqual(['ticketId','targetTournamentId','codeHash','redeemedForPlayerId','sourceEntryId']);expect(raw).not.toContain('"code":');
  await expect(saveTicketIntent(storage,locks,i)).rejects.toThrow();await expect(clearTicketIntent(storage,locks,i,raw+' ')).rejects.toThrow();expect(storage.getItem(ticketIntentKey(actor,backend,club))).toBe(raw);
  await clearTicketIntent(storage,locks,i,raw);expect(readTicketIntent(storage,actor,backend,club).intent).toBeNull();
 });
 it('refuses missing Web Locks and a journal containing a raw code or changed identity',async()=>{
  await expect(saveTicketIntent(store(),undefined,intent())).rejects.toThrow();
  const storage=store();storage.setItem(ticketIntentKey(actor,backend,club),JSON.stringify({...intent(),code:id(90)}));expect(()=>readTicketIntent(storage,actor,backend,club)).toThrow();
 });
 it('accepts an own control alias pointing to another Cashier canonical receipt, while matching ticket,target,recipient and money',()=>{
  expect(parseTicketProof(proof(),intent()).kind).toBe('confirmed');
  expect(()=>parseTicketProof({...proof(),requestId:id(99)},intent())).toThrow();
  expect(()=>parseTicketProof({...proof(),effectiveReceipt:{...receipt(),redeemedForPlayerId:id(99)}},intent())).toThrow();
  expect(()=>parseTicketProof({...proof(),effectiveReceipt:{...receipt(),targetCreditVnd:'100000'}},intent())).toThrow();
  expect(()=>parseTicketProof({...proof(),payload:{...intent().payload,sourceEntryId:id(99)}},intent())).toThrow();
 });
 it('keeps original confirmation and current reversed status separate, and never treats missing as success',()=>{
  const current=parseTicketProof({...proof(),effectiveReceipt:{...receipt(),status:'reversed',reversalRequestId:id(98)}},intent());expect(current.kind).toBe('confirmed');if(current.kind==='confirmed'){expect(current.originalReceipt.status).toBe('redeemed');expect(current.effectiveReceipt.status).toBe('reversed');}
  expect(parseTicketProof({...proof(),status:'missing',originalReceipt:null,effectiveReceipt:null},intent())).toEqual({kind:'missing'});
  expect(parseTicketProof({...proof(),status:'rejected',reason:'satellite_ticket_target_changed',originalReceipt:null,effectiveReceipt:null},intent()).kind).toBe('rejected');
  expect(()=>parseTicketProof({...proof(),status:'rejected',reason:'unknown',originalReceipt:null,effectiveReceipt:null},intent())).toThrow();
 });
 it('hashes a canonical private UUID with browser SHA256 and fails closed without crypto',async()=>{
  vi.stubGlobal('crypto',webcrypto);const code='ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF';
  expect(await hashTicketCode(code)).toBe(createHash('sha256').update(code.toLowerCase()).digest('hex'));
  vi.stubGlobal('crypto',{});await expect(hashTicketCode(code)).rejects.toThrow();
 });
});
