import {describe,it,expect} from 'vitest';
import {intentKey,parseTournamentIntent,readTournamentIntent,saveTournamentIntent,clearTournamentIntent,type TournamentIntent} from '@/lib/onlinePoker/tournamentIntent';
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',request='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444',backend='https://test.example';
const start=():TournamentIntent=>({version:1,kind:'start',actorId:actor,backend,tableId:table,requestId:request,payload:{runtimeEpoch:'9007199254740993',tableEpoch:'1'}});
function harness(){
 const values=new Map<string,string>();let queue=Promise.resolve();
 const store={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
 const locks={request:(_name:string,fn:()=>unknown)=>{const next=queue.then(fn);queue=next.then(()=>undefined,()=>undefined);return next;}} as Pick<LockManager,'request'>;
 return{store,locks,values};
}
describe('durable controlled game intents',()=>{
 it('keeps the original logical Start request without persisting an expiring runner credential',async()=>{
  const {store,locks}=harness(),intent=start(),raw=await saveTournamentIntent(store,locks,intent);
  expect(readTournamentIntent(store,actor,backend,table)).toEqual({raw,intent});
  expect(raw).not.toMatch(/sessionId|leaseEpoch|token|cards/);
  const parsed=parseTournamentIntent(raw,actor,backend,table);if(parsed.kind!=='start')throw Error('WRONG_INTENT_KIND');
  expect(parsed.payload.runtimeEpoch).toBe('9007199254740993');
 });
 it('serializes two-tab persistence so only one pending request can be dispatched',async()=>{
  const {store,locks}=harness(),first=start(),second={...start(),requestId:other};
  const results=await Promise.allSettled([saveTournamentIntent(store,locks,first),saveTournamentIntent(store,locks,second)]);
  expect(results.map(r=>r.status)).toEqual(['fulfilled','rejected']);
  expect(readTournamentIntent(store,actor,backend,table).intent).toEqual(first);
 });
 it('never clears a newer journal when an old request finishes late',async()=>{
  const {store,locks}=harness(),first=start(),raw=await saveTournamentIntent(store,locks,first);
  const newer=JSON.stringify({...first,requestId:other});store.setItem(intentKey(actor,backend,table),newer);
  await expect(clearTournamentIntent(store,locks,first,raw)).rejects.toThrow('TOURNAMENT_INTENT_CHANGED');
  expect(store.getItem(intentKey(actor,backend,table))).toBe(newer);
 });
 it('preserves corrupt or unavailable storage and refuses to replace the unknown outcome',async()=>{
  const {store,locks}=harness();store.setItem(intentKey(actor,backend,table),'corrupt');
  expect(()=>readTournamentIntent(store,actor,backend,table)).toThrow();
  await expect(saveTournamentIntent(store,locks,start())).rejects.toThrow();
  expect(store.getItem(intentKey(actor,backend,table))).toBe('corrupt');
  await expect(saveTournamentIntent(store,undefined,start())).rejects.toThrow('TOURNAMENT_INTENT_LOCK_UNAVAILABLE');
 });
 it('rejects private overlays, changed identity and invalid backend credentials',()=>{
  for(const value of [{...start(),cards:['Ac','Ad']},{...start(),actorId:other},{...start(),payload:{...start().payload,token:'secret'}}])expect(()=>parseTournamentIntent(JSON.stringify(value),actor,backend,table)).toThrow();
  expect(()=>intentKey(actor,'https://user:password@test.example',table)).toThrow();
  expect(()=>parseTournamentIntent(JSON.stringify(start()),actor,backend,other)).toThrow();
 });
 it('binds an action to its original entry, hand, version, amount and table',async()=>{
  const {store,locks}=harness(),intent:TournamentIntent={version:1,kind:'action',actorId:actor,backend,tableId:table,requestId:request,payload:{handId:other,handNo:'5',expectedStateVersion:9,seat:3,type:'raise',amount:'9007199254740993',tournament:{tableId:table,entryId:other,entryEpoch:'2',runtimeEpoch:'1',tableEpoch:'1',roundNo:'4',leaseEpoch:'5'}}};
  const raw=await saveTournamentIntent(store,locks,intent);expect(readTournamentIntent(store,actor,backend,table).intent).toEqual(intent);
  expect(()=>parseTournamentIntent(JSON.stringify({...intent,payload:{...intent.payload,tournament:{...intent.payload.tournament,tableId:other}}}),actor,backend,table)).toThrow();
  await clearTournamentIntent(store,locks,intent,raw);expect(readTournamentIntent(store,actor,backend,table).intent).toBeNull();
 });
});
