import {describe,it,expect,vi} from 'vitest';
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:vi.fn()}}));
import {parsePlayerCrm,parseCrmMerge,saveCrmJournal,readCrmJournal,type CrmIntent} from './playerCrm';
const id=(n:number)=>`38400000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const person={person_key:`member:${id(2)}`,display_name:'Nguyễn An',identity_hash:'a'.repeat(32),aliases:[{key:`member:${id(2)}`,name:'Nguyễn An'}],registered_count:7,played_entries:4,played_flights:2,played_parents:1,unconfirmed_entries:1};
const report=()=>({ok:true,version:1,club_id:id(1),clubs:[{id:id(1),name:'TEST'}],as_of:'2026-12-01T17:00:00Z',totals:{played_people:1,played_entries:4,played_flights:2,played_parents:1,registered_count:7,unconfirmed_entries:1},people:[person],total_count:1,merges:[]});
const intent:CrmIntent={actorId:id(3),requestId:id(4),payload:{club_id:id(1),source_key:person.person_key,target_key:`member:${id(5)}`,source_hash:'a'.repeat(32),target_hash:'b'.repeat(32),reason:'Cùng một người đã xác minh'}};
const envelope=()=>({ok:true,actor_id:intent.actorId,request_id:intent.requestId,intent:intent.payload,status:'merged',merge:{id:id(6),club_id:id(1),source_key:intent.payload.source_key,target_key:intent.payload.target_key,source_name:'A',target_name:'B',created_at:'2026-12-01T17:00:00Z'}});
describe('CRM attendance and merge boundary',()=>{
 it('preserves server counters and distinguishes missing confirmation',()=>{expect(parsePlayerCrm(report(),id(1)).totals).toEqual(report().totals);});
 it('rejects another club, unsafe counters and malformed identity aliases',()=>{
  for(const v of [{...report(),club_id:id(9)},{...report(),totals:{...report().totals,played_entries:-1}},
   {...report(),people:[{...person,played_entries:Number.MAX_SAFE_INTEGER+1}]},{...report(),people:[{...person,aliases:[{key:'bad',name:'A'}]}]}])expect(()=>parsePlayerCrm(v,id(1))).toThrow();
 });
 it('requires actor, request, intent and merge proof to match before settlement',()=>{
  expect(parseCrmMerge(intent,envelope()).status).toBe('merged');
  for(const v of [{...envelope(),actor_id:id(8)},{...envelope(),request_id:id(8)},{...envelope(),intent:{...intent.payload,target_hash:'c'.repeat(32)}},{...envelope(),merge:{...envelope().merge,club_id:id(8)}}])expect(parseCrmMerge(intent,v).status).toBe('unknown');
  expect(parseCrmMerge(intent,{ok:false,error:'actor_not_allowed'}).status).toBe('denied');
 });
 it('keeps the original pending request across reload and refuses another merge',()=>{
  const m=new Map<string,string>(),storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};
  saveCrmJournal(storage,intent,'pending');expect(readCrmJournal(storage,intent.actorId,id(1))?.intent).toEqual(intent);
  expect(()=>saveCrmJournal(storage,{...intent,requestId:id(9)},'pending')).toThrow();
  expect(()=>saveCrmJournal(storage,{...intent,payload:{...intent.payload,reason:'Khác'}},'settled')).toThrow();
  saveCrmJournal(storage,intent,'settled');expect(readCrmJournal(storage,intent.actorId,id(1))?.state).toBe('settled');
 });
 it('fails closed when browser storage cannot durably save the request',()=>{expect(()=>saveCrmJournal({getItem:()=>null,setItem:()=>{}},intent,'pending')).toThrow();});
});
