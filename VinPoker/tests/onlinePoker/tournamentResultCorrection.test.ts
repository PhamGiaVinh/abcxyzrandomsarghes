import {describe,it,expect} from 'vitest';
import {captureResultCorrection,captureResultCorrectionHold,parseResultCorrectionView,parseResultCorrectionProof,readResultCorrectionIntent,storeResultCorrectionIntent,clearResultCorrectionIntent} from '../../src/lib/onlinePoker/tournamentResultCorrection';
import type {ResultView} from '../../src/lib/onlinePoker/tournamentResult';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),club=id(2),tour=id(3),backend='https://example.supabase.co';
const raw=()=>({version:1,actorId:actor,clubId:club,tournamentId:tour,phase:'complete',runtimeEpoch:'3',resultId:id(4),resultRevision:'1',canPropose:true,canLink:true,corrections:[{correctionId:id(9),baseRevision:'1',status:'held_after_received_seat',reason:'Audit proposal reason',requestedBy:actor,automaticReissue:false,affectedTickets:[{ticketId:id(8),position:1,originalPlayerId:id(10),ticketStatus:'redeemed',destinationEntryId:id(11),receivedSeatConfirmed:true}],financialRequests:[]}]});
const view=()=>parseResultCorrectionView(raw(),actor,club,tour);
const result=()=>({actorId:actor,clubId:club,tournamentId:tour,result:{resultId:id(4),revision:'1',rankedEntries:[{entryId:id(5),position:1},{entryId:id(6),position:2}]}} as ResultView);
const ranks=()=>[{entryId:id(6),position:1},{entryId:id(5),position:2}];
const intent=()=>captureResultCorrection(view(),result(),backend,id(20),ranks(),'Reviewed hypothetical ranks');
const store=()=>{const m=new Map<string,string>();return{getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);},removeItem:(k:string)=>{m.delete(k);}};};
describe('Satellite audit correction intent',()=>{
 it('rejects foreign scope, duplicate ticket subjects and nonaffected financial links',()=>{
  expect(()=>parseResultCorrectionView(raw(),id(99),club,tour)).toThrow();
  const r=raw();r.corrections[0].affectedTickets.push(r.corrections[0].affectedTickets[0]);expect(()=>parseResultCorrectionView(r,actor,club,tour)).toThrow();
  const linked={...raw(),corrections:[{...raw().corrections[0],financialRequests:[{ticketId:id(99),financialRequestId:id(12),linkedBy:actor,status:'held'}]}]};expect(()=>parseResultCorrectionView(linked,actor,club,tour)).toThrow();
 });
 it('requires changed full unique ranks on matching locked revision and proposal capability',()=>{
  expect(intent().operation).toBe('correction');
  for(const invalid of [[],[{entryId:id(5),position:1},{entryId:id(6),position:2}],[{entryId:id(5),position:1},{entryId:id(5),position:2}],[{entryId:id(5),position:1},{entryId:id(6),position:1}]])expect(()=>captureResultCorrection(view(),result(),backend,id(20),invalid,'Reviewed ranks')).toThrow();
  expect(()=>captureResultCorrection({...view(),canPropose:false},result(),backend,id(20),ranks(),'Reviewed ranks')).toThrow();
  expect(()=>captureResultCorrection({...view(),resultRevision:'2'},result(),backend,id(20),ranks(),'Reviewed ranks')).toThrow();
 });
 it('links only a selected affected ticket, explicit request choice and cashier capability',()=>{
  expect(captureResultCorrectionHold(view(),backend,id(20),id(9),id(8),id(30),'Link reviewed hold').payload).toMatchObject({existingRequestId:id(30)});
  expect(()=>captureResultCorrectionHold(view(),backend,id(20),id(9),id(99),null,'Link reviewed hold')).toThrow();
  expect(()=>captureResultCorrectionHold({...view(),canLink:false},backend,id(20),id(9),id(8),null,'Link reviewed hold')).toThrow();
 });
 it('preserves the same nonce across reload, isolates backend/actor/club/tour and compares raw before clear',()=>{
  const storage=store(),i=intent(),saved=storeResultCorrectionIntent(storage,i);expect(readResultCorrectionIntent(storage,actor,backend,club,tour).intent).toEqual(i);
  for(const args of [[id(90),backend,club,tour],[actor,'https://other.supabase.co',club,tour],[actor,backend,id(90),tour],[actor,backend,club,id(90)]])expect(readResultCorrectionIntent(storage,...args as [string,string,string,string]).intent).toBeNull();
  expect(()=>storeResultCorrectionIntent(storage,i)).toThrow();expect(()=>clearResultCorrectionIntent(storage,i,saved+' ')).toThrow();clearResultCorrectionIntent(storage,i,saved);expect(readResultCorrectionIntent(storage,actor,backend,club,tour).intent).toBeNull();
 });
 it('does not clear pending work when a response claims automatic reissue or mismatched ranks/nonce',()=>{
  const i=intent(),p={version:1,operation:'correction',actorId:actor,clubId:club,tournamentId:tour,requestId:id(20),status:'confirmed',proposal:{correctionId:id(9),tournamentId:tour,baseRevision:'1',proposedRanks:ranks(),reason:'Reviewed hypothetical ranks',automaticReissue:false,status:'held_after_received_seat'}};
  expect(parseResultCorrectionProof(p,i).status).toBe('confirmed');expect(()=>parseResultCorrectionProof({...p,requestId:id(99)},i)).toThrow();expect(()=>parseResultCorrectionProof({...p,proposal:{...p.proposal,automaticReissue:true}},i)).toThrow();expect(()=>parseResultCorrectionProof({...p,proposal:{...p.proposal,proposedRanks:[]}},i)).toThrow();
 });
 it('requires proof of the exact existing financial request chosen by cashier',()=>{
  const i=captureResultCorrectionHold(view(),backend,id(20),id(9),id(8),id(30),'Link reviewed hold'),p={version:1,operation:'correction_hold',actorId:actor,clubId:club,tournamentId:tour,requestId:id(20),status:'confirmed',link:{correctionId:id(9),ticketId:id(8),financialRequestId:id(30),automaticReissue:false,status:'financial_hold_linked'}};
  expect(parseResultCorrectionProof(p,i).status).toBe('confirmed');expect(()=>parseResultCorrectionProof({...p,link:{...p.link,financialRequestId:id(99)}},i)).toThrow();
 });
});
