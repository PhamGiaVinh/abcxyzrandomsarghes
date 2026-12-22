/** Attendance proof only. Payment, seating and hand state remain server-owned. */
export type EntryArrivalPayload={tournament_id:string;entry_id:string;player_id:string;tournament_table_id:string;
 table_session_id:string;seat_id:string;seat_number:number;control_epoch:number};
export type EntryArrivalIntent={actorId:string;requestId:string;payload:EntryArrivalPayload};
export type EntryArrival={id:string;club_id:string;tournament_id:string;entry_id:string;player_id:string;customer_ref:string;
 tournament_table_id:string;table_session_id:string;seat_id:string;seat_number:number;control_epoch:number;confirmed_by:string;confirmed_at:string};
type Scope=Pick<EntryArrivalPayload,'tournament_id'|'entry_id'|'player_id'>;
type Journal={state:'pending'|'settled';intent:EntryArrivalIntent};
type Store=Pick<Storage,'getItem'|'setItem'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const integer=(v:unknown,min:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
const ids=['tournament_id','entry_id','player_id','tournament_table_id','table_session_id','seat_id'] as const;
function payload(v:unknown):v is EntryArrivalPayload{
 return object(v)&&Object.keys(v).length===8&&ids.every(k=>uuid(v[k]))&&integer(v.seat_number,1)&&v.seat_number<=9&&integer(v.control_epoch,0);
}
export function sameArrivalPayload(a:EntryArrivalPayload,b:unknown){return payload(b)&&Object.entries(a).every(([k,v])=>b[k as keyof EntryArrivalPayload]===v);}
function attendance(v:unknown,club:string,scope:Scope):v is EntryArrival{
 return object(v)&&['id','club_id','customer_ref','confirmed_by',...ids].every(k=>uuid(v[k]))
  &&v.club_id===club&&v.tournament_id===scope.tournament_id&&v.entry_id===scope.entry_id&&v.player_id===scope.player_id
  &&integer(v.seat_number,1)&&v.seat_number<=9&&integer(v.control_epoch,0)
  &&typeof v.confirmed_at==='string'&&Number.isFinite(Date.parse(v.confirmed_at));
}
export function parseEntryArrival(v:unknown,club:string,scope:Scope):{status:'not_found'|'confirmed';attendance:EntryArrival|null}{
 if(!object(v)||v.ok!==true||v.tournament_id!==scope.tournament_id||v.entry_id!==scope.entry_id
  ||(v.status!=='not_found'&&v.status!=='confirmed')
  ||(v.status==='not_found'?v.attendance!==null:!attendance(v.attendance,club,scope)))throw Error('ENTRY_ARRIVAL_READ_UNVERIFIED');
 return{status:v.status,attendance:v.attendance as EntryArrival|null};
}
export type ArrivalResolution={status:'unknown'|'denied'|'not_found'|'cancelled'}|{status:'rejected';error:string}|{status:'confirmed';attendance:EntryArrival};
export function parseArrivalResolution(intent:EntryArrivalIntent,club:string,v:unknown):ArrivalResolution{
 if(object(v)&&v.ok===false&&v.error==='actor_not_allowed')return{status:'denied'};
 if(!object(v)||v.ok!==true||v.actor_id!==intent.actorId||v.request_id!==intent.requestId||!sameArrivalPayload(intent.payload,v.intent))return{status:'unknown'};
 if(v.status==='not_found'||v.status==='cancelled')return{status:v.status};
 if(v.status==='rejected'&&typeof v.error==='string'&&v.error)return{status:'rejected',error:v.error};
 if(v.status!=='confirmed'||!attendance(v.attendance,club,intent.payload)||typeof v.already_confirmed!=='boolean')return{status:'unknown'};
 const proof=v.attendance;
 if(!v.already_confirmed&&(proof.confirmed_by!==intent.actorId||ids.some(k=>proof[k]!==intent.payload[k])
  ||proof.seat_number!==intent.payload.seat_number||proof.control_epoch!==intent.payload.control_epoch))return{status:'unknown'};
 return{status:'confirmed',attendance:proof};
}
export const arrivalJournalKey=(actor:string,tour:string,entry:string)=>`vp:floor-arrival:v1:${actor}:${tour}:${entry}`;
export function readArrivalJournal(storage:Pick<Store,'getItem'>,actor:string,scope:Scope):Journal|null{
 const raw=storage.getItem(arrivalJournalKey(actor,scope.tournament_id,scope.entry_id));if(raw===null)return null;
 const row:unknown=JSON.parse(raw);
 if(!object(row)||Object.keys(row).length!==2||!['pending','settled'].includes(String(row.state))||!object(row.intent)
  ||Object.keys(row.intent).length!==3||row.intent.actorId!==actor||!uuid(row.intent.requestId)||!payload(row.intent.payload)
  ||row.intent.payload.tournament_id!==scope.tournament_id||row.intent.payload.entry_id!==scope.entry_id
  ||row.intent.payload.player_id!==scope.player_id)throw Error('ENTRY_ARRIVAL_JOURNAL_INVALID');
 return row as Journal;
}
export function saveArrivalJournal(storage:Store,intent:EntryArrivalIntent,state:'pending'|'settled'){
 if(!uuid(intent.actorId)||!uuid(intent.requestId)||!payload(intent.payload))throw Error('ENTRY_ARRIVAL_JOURNAL_INVALID');
 const old=readArrivalJournal(storage,intent.actorId,intent.payload);
 if(old?.state==='pending'&&(old.intent.requestId!==intent.requestId||!sameArrivalPayload(old.intent.payload,intent.payload)))throw Error('ENTRY_ARRIVAL_JOURNAL_CHANGED');
 if(state==='settled'&&(!old||old.intent.requestId!==intent.requestId||!sameArrivalPayload(old.intent.payload,intent.payload)))throw Error('ENTRY_ARRIVAL_JOURNAL_CHANGED');
 const key=arrivalJournalKey(intent.actorId,intent.payload.tournament_id,intent.payload.entry_id),raw=JSON.stringify({state,intent});
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('ENTRY_ARRIVAL_JOURNAL_WRITE_FAILED');
}
