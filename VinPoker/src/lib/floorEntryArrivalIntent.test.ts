import {describe,it,expect} from 'vitest';
import {parseEntryArrival,parseArrivalResolution,readArrivalJournal,arrivalJournalKey,type EntryArrivalIntent} from './floorEntryArrivalIntent';

const id=(n:number)=>`38300000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const intent:EntryArrivalIntent={actorId:id(1),requestId:id(2),payload:{tournament_id:id(3),entry_id:id(4),player_id:id(5),
 tournament_table_id:id(6),table_session_id:id(7),seat_id:id(8),seat_number:3,control_epoch:2}};
const attendance={id:id(9),club_id:id(10),tournament_id:id(3),entry_id:id(4),player_id:id(5),customer_ref:id(5),
 tournament_table_id:id(6),table_session_id:id(7),seat_id:id(8),seat_number:3,control_epoch:2,confirmed_by:id(1),confirmed_at:'2026-12-01T15:00:00+00:00'};
const resolved=()=>({ok:true,actor_id:intent.actorId,request_id:intent.requestId,intent:intent.payload,status:'confirmed',attendance,already_confirmed:false});
describe('Floor received-seat proof boundary',()=>{
 it('accepts an exact server confirmation before any hand is required',()=>{
  expect(parseArrivalResolution(intent,id(10),resolved())).toMatchObject({status:'confirmed',attendance});
  expect(parseEntryArrival({ok:true,tournament_id:id(3),entry_id:id(4),status:'not_found',attendance:null},id(10),intent.payload)).toEqual({status:'not_found',attendance:null});
 });
 it('does not settle an unbound or malformed response',()=>{
  for(const value of [{...resolved(),actor_id:id(99)},{...resolved(),request_id:id(99)},
   {...resolved(),intent:{...intent.payload,entry_id:id(99)}},
   {...resolved(),attendance:{...attendance,club_id:id(99)}},
   {...resolved(),attendance:{...attendance,entry_id:id(99)}},
   {...resolved(),attendance:{...attendance,confirmed_at:'not a date'}}])expect(parseArrivalResolution(intent,id(10),value)).toEqual({status:'unknown'});
 });
 it('allows the immutable original placement after an already-confirmed entry moves',()=>{
  const moved={...intent,payload:{...intent.payload,seat_id:id(77),table_session_id:id(78),seat_number:4}};
  expect(parseArrivalResolution(moved,id(10),{...resolved(),intent:moved.payload,already_confirmed:true})).toMatchObject({status:'confirmed',attendance});
  expect(parseArrivalResolution(moved,id(10),{...resolved(),intent:moved.payload})).toEqual({status:'unknown'});
 });
 it('distinguishes missing, rejected and tombstoned operations',()=>{
  const envelope={ok:true,actor_id:intent.actorId,request_id:intent.requestId,intent:intent.payload};
  expect(parseArrivalResolution(intent,id(10),{...envelope,status:'not_found'})).toEqual({status:'not_found'});
  expect(parseArrivalResolution(intent,id(10),{...envelope,status:'cancelled'})).toEqual({status:'cancelled'});
  expect(parseArrivalResolution(intent,id(10),{...envelope,status:'rejected',error:'seat_context_changed'})).toEqual({status:'rejected',error:'seat_context_changed'});
 });
 it('keeps the pending original session and request bound to actor/tour/entry',()=>{
  const key=arrivalJournalKey(intent.actorId,intent.payload.tournament_id,intent.payload.entry_id);
  const storage={getItem:(k:string)=>k===key?JSON.stringify({state:'pending',intent}):null};
  expect(readArrivalJournal(storage,intent.actorId,intent.payload)).toEqual({state:'pending',intent});
  const forged={getItem:()=>JSON.stringify({state:'pending',intent:{...intent,actorId:id(99)}})};
  expect(()=>readArrivalJournal(forged,intent.actorId,intent.payload)).toThrow();
 });
});
