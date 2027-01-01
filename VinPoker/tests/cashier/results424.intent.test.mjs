import test from 'node:test';
import assert from 'node:assert/strict';
import {finalizationKey,parseFinalizationIntent,persistFinalizationIntent,clearFinalizationIntent,
 finalizationArgs,parseFinalizationReceipt} from '../../src/lib/tournamentResultsFinalization.ts';
const id=n=>`ac884000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={backendScope:'LOCAL_RESULTS',actorId:id(1),tournamentId:id(2)};
const intent={...scope,requestId:id(3),sourceHash:'a'.repeat(32),orderedEntryIds:[id(4),id(5)],reviewRequestId:id(6)};
const result=()=>({ok:true,status:'finalized',tournament_id:id(2),club_id:id(7),actor_id:id(1),request_id:id(3),
 source_hash:'a'.repeat(32),review_request_id:id(6),ordered_entry_ids:[id(4),id(5)]});
const storage=()=>{const values=new Map();return{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};};
test('journals are isolated by backend, actor and tournament',()=>{
 assert.deepEqual(parseFinalizationIntent(JSON.stringify(intent),scope),intent);
 for(const other of [{...scope,actorId:id(8)},{...scope,tournamentId:id(8)},{...scope,backendScope:'OTHER'}]){
  assert.notEqual(finalizationKey(other),finalizationKey(scope));assert.throws(()=>parseFinalizationIntent(JSON.stringify(intent),other));
 }
});
test('only the frozen server intent is submitted',()=>{
 assert.deepEqual(finalizationArgs(intent),{p_intent:{actor_id:id(1),request_id:id(3),tournament_id:id(2),expected_source_hash:'a'.repeat(32)}});
});
test('a saved unknown request cannot be replaced or cleared by another request',()=>{
 const s=storage();persistFinalizationIntent(s,intent);assert.throws(()=>persistFinalizationIntent(s,{...intent,requestId:id(9)}));
 assert.throws(()=>clearFinalizationIntent(s,{...intent,requestId:id(9)}));assert.ok(s.getItem(finalizationKey(scope)));
 clearFinalizationIntent(s,intent);assert.equal(s.getItem(finalizationKey(scope)),null);
});
test('failed durable write is not treated as saved',()=>{
 const s={getItem:()=>null,setItem:()=>{}};assert.throws(()=>persistFinalizationIntent(s,intent));
});
test('the exact committed result and recovery receipt validate',()=>{
 assert.deepEqual(parseFinalizationReceipt(intent,result(),false),{recorded:true});
 assert.deepEqual(parseFinalizationReceipt(intent,{ok:true,outcome:'recorded',result:result()},true),{recorded:true});
 assert.deepEqual(parseFinalizationReceipt(intent,{ok:true,outcome:'not_found',result:null},true),{recorded:false});
});
test('scope, source, review and entry-order substitutions never reconcile the journal',()=>{
 for(const change of [{actor_id:id(9)},{tournament_id:id(9)},{request_id:id(9)},{source_hash:'b'.repeat(32)},
  {review_request_id:id(9)},{ordered_entry_ids:[id(5),id(4)]},{ordered_entry_ids:[id(4),id(4)]}]){
  assert.throws(()=>parseFinalizationReceipt(intent,{...result(),...change},false));
 }
 assert.throws(()=>parseFinalizationReceipt(intent,{ok:true,outcome:'not_found',result:result()},true));
});
