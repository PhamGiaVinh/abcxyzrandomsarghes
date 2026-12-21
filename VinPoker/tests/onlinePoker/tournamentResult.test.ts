import {describe,it,expect} from 'vitest';
import {parseResultView,captureResultIntent,parseResultProof,resultIntentKey,saveResultIntent,readResultIntent,clearResultIntent} from '@/lib/onlinePoker/tournamentResult';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const actor=id(1),club=id(2),tour=id(3),backend='https://test.example';
const snapshot=()=>({version:1,actorId:actor,clubId:club,tournamentId:tour,phase:'awaiting_td',runtimeEpoch:'2',
 entries:[4,5,6,7].map(n=>({entryId:id(n),playerId:id(n+10),displayName:'Player '+n,status:n<6?'seated':'busted',stack:n<6?'40000':'0',position:null})),
 case:{caseId:id(20),roundNo:'1',runtimeEpoch:'2',ticketTotal:3,survivorCount:2,needsTd:true,
  survivors:[4,5].map(n=>({entryId:id(n),entryEpoch:'1',playerId:id(n+10),tableId:id(n+20),seat:1,stack:'40000'})),
  candidates:[6,7].map(n=>({entryId:id(n),entryEpoch:'1',playerId:id(n+10),tableId:id(n+20),seat:2,handId:id(n+30),finalStack:'0',startingStack:'20000'}))},
 result:null,financiallyClosed:false,issued:false,canLock:true,canClose:false,canIssue:false});
const view=()=>parseResultView(snapshot(),actor,club,tour);
const ranks=()=>[4,5,6,7].map((n,i)=>({entryId:id(n),position:i+1}));
const capture=()=>captureResultIntent(view(),backend,id(40),'lock',{ranks:ranks(),reason:'TD reviewed both tables'});
const locks={request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())} as LockManager;
const store=()=>{const data=new Map<string,string>();return{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);},removeItem:(key:string)=>{data.delete(key);}};};
describe('controlled Satellite results',()=>{
 it('reads only the expected actor/club/source and validates the canonical TD roster',()=>{
  expect(view().case?.needsTd).toBe(true);expect(()=>parseResultView(snapshot(),id(99),club,tour)).toThrow();
  const changed=snapshot();changed.case.survivors[0].entryId=id(99);expect(()=>parseResultView(changed,actor,club,tour)).toThrow();
 });
 it('requires an explicit full unique rank selection and server lock capability',()=>{
  expect(()=>captureResultIntent(view(),backend,id(40),'lock',{ranks:[],reason:'TD review'})).toThrow();
  const duplicate=ranks();duplicate[3].position=3;expect(()=>captureResultIntent(view(),backend,id(40),'lock',{ranks:duplicate,reason:'TD review'})).toThrow();
  const ineligible=ranks();[ineligible[0].position,ineligible[3].position]=[4,1];expect(()=>captureResultIntent(view(),backend,id(40),'lock',{ranks:ineligible,reason:'TD review'})).toThrow();
  expect(()=>captureResultIntent({...view(),canLock:false},backend,id(40),'lock',{ranks:ranks(),reason:'TD review'})).toThrow();
  const original=capture();expect(original.operation).toBe('lock');expect(original.payload).toEqual({caseId:id(20),runtimeEpoch:'2',ranks:ranks(),reason:'TD reviewed both tables'});
 });
 it('keeps separate actor/backend/club/source storage and original payload across reload; clears only by raw CAS',async()=>{
  const storage=store(),intent=capture(),raw=await saveResultIntent(storage,locks,intent);
  expect(readResultIntent(storage,actor,backend,club,tour).intent).toEqual(intent);
  expect(readResultIntent(storage,actor,backend,id(99),tour).intent).toBeNull();
  await expect(saveResultIntent(storage,locks,intent)).rejects.toThrow();
  await expect(clearResultIntent(storage,locks,intent,raw+' ')).rejects.toThrow();
  expect(storage.getItem(resultIntentKey(actor,backend,club,tour))).toBe(raw);
  await clearResultIntent(storage,locks,intent,raw);expect(readResultIntent(storage,actor,backend,club,tour).intent).toBeNull();
 });
 it('refuses storage without Web Locks and corrupted identity journals',async()=>{
  await expect(saveResultIntent(store(),undefined,capture())).rejects.toThrow();
  const storage=store();storage.setItem(resultIntentKey(actor,backend,club,tour),JSON.stringify({...capture(),actorId:id(99)}));
  expect(()=>readResultIntent(storage,actor,backend,club,tour)).toThrow();
 });
 it('accepts only a matched original lock proof; missing is never confirmation',()=>{
  const intent=capture(),envelope={version:1,operation:'lock',actorId:actor,clubId:club,tournamentId:tour,requestId:id(40),status:'missing',result:null};
  expect(parseResultProof(envelope,intent)).toEqual({kind:'missing'});
  expect(parseResultProof({...envelope,status:'not_applied',reason:'result_already_locked'},intent)).toEqual({kind:'not_applied'});
  expect(()=>parseResultProof({...envelope,status:'not_applied'},intent)).toThrow();
  const result={version:1,status:'result_locked',tournamentId:tour,caseId:id(20),resultId:id(50),resultRevision:'1',runtimeEpoch:'3',
   rankedEntries:ranks().map((r,i)=>({...r,playerId:id(i+14),finalStack:i<2?'40000':'0'})),awards:[],reason:'TD reviewed both tables',lockedBy:actor,replayed:false};
  const proof={...envelope,status:'confirmed',result};expect(parseResultProof(proof,intent).kind).toBe('confirmed');
  expect(()=>parseResultProof({...proof,requestId:id(99)},intent)).toThrow();
  expect(()=>parseResultProof({...proof,result:{...result,lockedBy:id(99)}},intent)).toThrow();
  expect(()=>parseResultProof({...proof,result:{...result,rankedEntries:result.rankedEntries.slice(1)}},intent)).toThrow();
 });
});
