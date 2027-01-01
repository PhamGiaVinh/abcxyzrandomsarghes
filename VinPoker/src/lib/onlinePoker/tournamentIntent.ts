import {z} from 'zod';

const id=z.string().uuid();
const epoch=z.string().regex(/^[1-9][0-9]*$/).max(19).refine(value=>BigInt(value)<=9223372036854775807n);
const chip=z.string().regex(/^(0|[1-9][0-9]*)$/);
export const tournamentExpectation=z.object({tableId:id,entryId:id,entryEpoch:epoch,runtimeEpoch:epoch,tableEpoch:epoch,roundNo:epoch,leaseEpoch:epoch}).strict();
const identity={version:z.literal(1),actorId:id,backend:z.string(),tableId:id,requestId:id};
const start=z.object({...identity,kind:z.literal('start'),payload:z.object({runtimeEpoch:epoch,tableEpoch:epoch,expectedHandNo:epoch.optional()}).strict()}).strict();
const action=z.object({...identity,kind:z.literal('action'),payload:z.object({handId:id,handNo:epoch,expectedStateVersion:z.number().int().min(0).max(2147483646),seat:z.number().int().min(1).max(10),type:z.enum(['fold','check','call','bet','raise','allin']),amount:chip.optional(),tournament:tournamentExpectation}).strict()}).strict();
const schema=z.discriminatedUnion('kind',[start,action]);
export type TournamentIntent=z.infer<typeof schema>;
export type TournamentStartIntent=z.infer<typeof start>;
export type TournamentActionIntent=z.infer<typeof action>;
export type TournamentExpectation=z.infer<typeof tournamentExpectation>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Locks=Pick<LockManager,'request'>;

export function intentKey(actorId:string,backend:string,tableId:string):string{
 id.parse(actorId);id.parse(tableId);
 const url=new URL(backend);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('TOURNAMENT_INTENT_BACKEND_INVALID');
 return `vinpoker:tournament-intent:v1:${encodeURIComponent(backend)}:${actorId}:${tableId}`;
}
export function parseTournamentIntent(raw:string,actorId:string,backend:string,tableId:string):TournamentIntent{
 intentKey(actorId,backend,tableId);
 const value=schema.parse(JSON.parse(raw));
 if(value.actorId!==actorId||value.backend!==backend||value.tableId!==tableId||(value.kind==='action'&&value.payload.tournament.tableId!==tableId))throw Error('TOURNAMENT_INTENT_SCOPE_CHANGED');
 return value;
}
export function readTournamentIntent(storage:Store,actorId:string,backend:string,tableId:string){
 const raw=storage.getItem(intentKey(actorId,backend,tableId));
 return {raw,intent:raw===null?null:parseTournamentIntent(raw,actorId,backend,tableId)};
}
function locked<T>(locks:Locks|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('TOURNAMENT_INTENT_LOCK_UNAVAILABLE'));
 return signal?locks.request(key,{signal},work):locks.request(key,work);
}
/** Hold the cross-tab lock only for storage, never for HTTP. No dispatch before success. */
export function saveTournamentIntent(storage:Store,locks:Locks|undefined,intent:TournamentIntent,signal?:AbortSignal):Promise<string>{
 const key=intentKey(intent.actorId,intent.backend,intent.tableId);
 return locked(locks,key,()=>{
  const valid=parseTournamentIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.tableId),raw=JSON.stringify(valid);
  if(storage.getItem(key)!==null)throw Error('TOURNAMENT_INTENT_EXISTS');
  storage.setItem(key,raw);
  if(storage.getItem(key)!==raw)throw Error('TOURNAMENT_INTENT_SAVE_FAILED');
  return raw;
 },signal);
}
/** Call only after a scope-matched server proof. Never clear on timeout or UI state alone. */
export function clearTournamentIntent(storage:Store,locks:Locks|undefined,intent:TournamentIntent,expectedRaw:string,signal?:AbortSignal):Promise<void>{
 const key=intentKey(intent.actorId,intent.backend,intent.tableId);
 return locked(locks,key,()=>{
  if(storage.getItem(key)!==expectedRaw)throw Error('TOURNAMENT_INTENT_CHANGED');
  const expected=parseTournamentIntent(expectedRaw,intent.actorId,intent.backend,intent.tableId),actual=parseTournamentIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.tableId);
  if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error('TOURNAMENT_INTENT_CHANGED');
  storage.removeItem(key);
  if(storage.getItem(key)!==null)throw Error('TOURNAMENT_INTENT_CLEAR_FAILED');
 },signal);
}
