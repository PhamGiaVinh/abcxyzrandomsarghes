import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {intentKey} from './tournamentIntent';

const id=z.string().uuid(),epoch=z.string().regex(/^[1-9][0-9]*$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const chip=z.string().regex(/^(0|[1-9][0-9]*)$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const position=z.number().int().min(1).max(2147483647),rank=z.object({entryId:id,position});
const ranked=rank.extend({playerId:id,finalStack:chip}),award=z.object({position,playerId:id,ticketCount:z.number().int().nonnegative(),cashVnd:chip});
const survivor=z.object({entryId:id,entryEpoch:epoch,playerId:id,tableId:id,seat:z.number().int().min(1).max(10),stack:chip});
const candidate=survivor.omit({stack:true}).extend({handId:id,finalStack:chip,startingStack:chip});
const resultCase=z.object({caseId:id,roundNo:epoch,runtimeEpoch:epoch,ticketTotal:z.number().int().positive(),survivorCount:z.number().int().nonnegative(),needsTd:z.boolean(),survivors:z.array(survivor),candidates:z.array(candidate)});
const locked=z.object({resultId:id,revision:epoch,caseId:id,runtimeEpochBefore:epoch,runtimeEpochAfter:epoch,rankedEntries:z.array(ranked),awards:z.array(award),reason:z.string(),lockedBy:id,lockedAt:z.string()});
const viewSchema=z.object({version:z.literal(1),actorId:id,clubId:id,tournamentId:id,phase:z.enum(['prepared','running','paused','awaiting_td','complete']),runtimeEpoch:epoch,
 entries:z.array(z.object({entryId:id,playerId:id,displayName:z.string().nullable(),status:z.string(),stack:chip,position:position.nullable()})),case:resultCase.nullable(),result:locked.nullable(),financiallyClosed:z.boolean(),issued:z.boolean(),canLock:z.boolean(),canClose:z.boolean(),canIssue:z.boolean()});
export type ResultView=z.infer<typeof viewSchema>;
export type ResultSelection={ranks?:Array<z.infer<typeof rank>>;reason?:string};
const common={version:z.literal(1),actorId:id,backend:z.string(),clubId:id,tournamentId:id,requestId:id};
const reason=z.string().trim().min(5).max(500);
const intentSchema=z.discriminatedUnion('operation',[
 z.object({...common,operation:z.literal('lock'),resultId:z.null(),payload:z.object({caseId:id,runtimeEpoch:epoch,ranks:z.array(rank.strict()),reason}).strict()}).strict(),
 z.object({...common,operation:z.literal('close'),resultId:id,payload:z.object({resultRevision:epoch,reason}).strict()}).strict(),
 z.object({...common,operation:z.literal('issue'),resultId:id,payload:z.object({resultRevision:epoch}).strict()}).strict(),
]);
export type ResultIntent=z.infer<typeof intentSchema>;
type Client=SupabaseClient<Database>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Locks=Pick<LockManager,'request'>;

export function parseResultView(value:unknown,actorId:string,clubId:string,tournamentId:string):ResultView{
 const v=viewSchema.parse(value);
 if(v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId)throw Error('RESULT_SCOPE_CHANGED');
 const entries=new Map(v.entries.map(e=>[e.entryId,e.playerId]));
 if(entries.size!==v.entries.length)throw Error('RESULT_ENTRIES_CHANGED');
 if(v.case){
  const c=v.case,eligible=[...c.survivors,...c.candidates];
  if(c.survivorCount!==c.survivors.length||new Set(eligible.map(e=>e.entryId)).size!==eligible.length||eligible.some(e=>entries.get(e.entryId)!==e.playerId))throw Error('RESULT_CASE_CHANGED');
  if(v.phase==='awaiting_td'&&c.runtimeEpoch!==v.runtimeEpoch)throw Error('RESULT_CASE_CHANGED');
 }
 if(v.result&&(v.phase!=='complete'||v.result.runtimeEpochAfter!==v.runtimeEpoch||BigInt(v.result.runtimeEpochAfter)!==BigInt(v.result.runtimeEpochBefore)+1n))throw Error('RESULT_REVISION_CHANGED');
 if((v.canLock&&(v.phase!=='awaiting_td'||!v.case||v.result))||(v.canClose&&(!v.result||v.financiallyClosed))||(v.canIssue&&(!v.result||!v.financiallyClosed||v.issued)))throw Error('RESULT_CAPABILITY_CHANGED');
 return v;
}
export function resultIntentKey(actorId:string,backend:string,clubId:string,tournamentId:string){
 id.parse(clubId);return intentKey(actorId,backend,tournamentId).replace(':tournament-intent:',':tournament-result:')+':'+clubId;
}
function parseIntent(raw:string,actorId:string,backend:string,clubId:string,tournamentId:string):ResultIntent{
 resultIntentKey(actorId,backend,clubId,tournamentId);const v=intentSchema.parse(JSON.parse(raw));
 if(v.actorId!==actorId||v.backend!==backend||v.clubId!==clubId||v.tournamentId!==tournamentId)throw Error('RESULT_INTENT_SCOPE_CHANGED');return v;
}
export function captureResultIntent(v:ResultView,backend:string,requestId:string,operation:ResultIntent['operation'],selection:ResultSelection={}):ResultIntent{
 const base={version:1,actorId:v.actorId,backend,clubId:v.clubId,tournamentId:v.tournamentId,requestId,operation};let payload:unknown,resultId:string|null=null;
 if(operation==='lock'){
  if(!v.canLock||!v.case||v.phase!=='awaiting_td'||v.result)throw Error('RESULT_NOT_READY');
  const ranks=validateResultRanks(v,selection.ranks);
  payload={caseId:v.case.caseId,runtimeEpoch:v.case.runtimeEpoch,ranks,reason:selection.reason};
 }else{
  if(!v.result||(operation==='close'?!v.canClose:!v.canIssue))throw Error('RESULT_NOT_READY');
  resultId=v.result.resultId;payload={resultRevision:v.result.revision,...(operation==='close'?{reason:selection.reason}:{})};
 }
 return parseIntent(JSON.stringify({...base,resultId,payload}),v.actorId,backend,v.clubId,v.tournamentId);
}
export function validateResultRanks(v:ResultView,value:unknown){
 const ranks=z.array(rank.strict()).parse(value).sort((a,b)=>a.position-b.position),c=v.case;
 if(!c||ranks.length!==v.entries.length||new Set(ranks.map(r=>r.entryId)).size!==ranks.length||ranks.some((r,i)=>r.position!==i+1||!v.entries.some(e=>e.entryId===r.entryId))||
  c.survivors.some(e=>!ranks.some(r=>r.entryId===e.entryId&&r.position<=c.survivorCount))||
  ranks.some(r=>r.position>c.survivorCount&&r.position<=c.ticketTotal&&!c.candidates.some(e=>e.entryId===r.entryId)))throw Error('RESULT_RANKS_INVALID');
 return ranks;
}
export function readResultIntent(storage:Store,actorId:string,backend:string,clubId:string,tournamentId:string){
 const raw=storage.getItem(resultIntentKey(actorId,backend,clubId,tournamentId));return{raw,intent:raw===null?null:parseIntent(raw,actorId,backend,clubId,tournamentId)};
}
function lockedStore<T>(locks:Locks|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('RESULT_STORAGE_LOCK_UNAVAILABLE'));return signal?locks.request(key,{signal},work):locks.request(key,work);
}
export function saveResultIntent(storage:Store,locks:Locks|undefined,intent:ResultIntent,signal?:AbortSignal):Promise<string>{
 const key=resultIntentKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId);
 return lockedStore(locks,key,()=>{const raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId));if(storage.getItem(key)!==null)throw Error('RESULT_INTENT_EXISTS');storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('RESULT_INTENT_SAVE_FAILED');return raw;},signal);
}
export function clearResultIntent(storage:Store,locks:Locks|undefined,intent:ResultIntent,expectedRaw:string,signal?:AbortSignal):Promise<void>{
 const key=resultIntentKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId);
 return lockedStore(locks,key,()=>{if(storage.getItem(key)!==expectedRaw)throw Error('RESULT_INTENT_CHANGED');const old=parseIntent(expectedRaw,intent.actorId,intent.backend,intent.clubId,intent.tournamentId);if(JSON.stringify(old)!==JSON.stringify(intent))throw Error('RESULT_INTENT_CHANGED');storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('RESULT_INTENT_CLEAR_FAILED');},signal);
}
export function parseResultProof(value:unknown,intent:ResultIntent):{kind:'missing'|'confirmed'|'not_applied'}{
 const p=z.object({version:z.literal(1),operation:z.enum(['lock','close','issue']),actorId:id,clubId:id,tournamentId:id,requestId:id,status:z.enum(['confirmed','missing','not_applied']),reason:z.string().nullable().optional(),result:z.unknown()}).parse(value);
 if(p.operation!==intent.operation||p.actorId!==intent.actorId||p.clubId!==intent.clubId||p.tournamentId!==intent.tournamentId||p.requestId!==intent.requestId)throw Error('RESULT_PROOF_SCOPE_CHANGED');
 if(p.status==='missing'){if(p.result!==null)throw Error('RESULT_PROOF_CHANGED');return{kind:'missing'};}
 if(p.status==='not_applied'){if(intent.operation!=='lock'||p.result!==null||p.reason!=='result_already_locked')throw Error('RESULT_PROOF_CHANGED');return{kind:'not_applied'};}
 const r=z.object({version:z.literal(1),status:z.string(),tournamentId:id,resultId:id,resultRevision:epoch}).passthrough().parse(p.result);
 if(r.tournamentId!==intent.tournamentId)throw Error('RESULT_PROOF_CHANGED');
 if(intent.operation==='lock'){
  const lock=z.object({caseId:id,runtimeEpoch:epoch,rankedEntries:z.array(ranked),reason:z.string(),lockedBy:id}).parse(r);
  if(r.status!=='result_locked'||lock.caseId!==intent.payload.caseId||lock.lockedBy!==intent.actorId||lock.reason!==intent.payload.reason||BigInt(lock.runtimeEpoch)!==BigInt(intent.payload.runtimeEpoch)+1n||
   JSON.stringify(lock.rankedEntries.map(e=>({entryId:e.entryId,position:e.position})))!==JSON.stringify(intent.payload.ranks))throw Error('RESULT_PROOF_CHANGED');
 }else{
  if(r.resultId!==intent.resultId||r.resultRevision!==intent.payload.resultRevision||r.status!==(intent.operation==='close'?'financially_closed':'tickets_issued'))throw Error('RESULT_PROOF_CHANGED');
  if(intent.operation==='issue')z.object({issued:z.literal(true)}).parse(r.issuance);
 }
 return{kind:'confirmed'};
}
const identity=(actorId:string,clubId:string,tournamentId:string)=>({p_tournament_id:tournamentId,p_expected_actor_id:actorId,p_expected_club_id:clubId});
async function call(client:Client,name:string,args:Record<string,unknown>,signal:AbortSignal):Promise<unknown>{
 const{data,error}=await client.rpc(name as never,args as never).abortSignal(signal);if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw Error('RESULT_UNCONFIRMED');return data;
}
export async function readResultView(client:Client,tournamentId:string,actorId:string,clubId:string,signal:AbortSignal){
 return parseResultView(await call(client,'op_tournament_get_result_controls_v1',identity(actorId,clubId,tournamentId),signal),actorId,clubId,tournamentId);
}
export async function readResultReceipt(client:Client,intent:ResultIntent,signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId);
 return parseResultProof(await call(client,'op_tournament_get_result_receipt_v1',{...identity(i.actorId,i.clubId,i.tournamentId),p_operation:i.operation,p_payload:{tournamentId:i.tournamentId,...i.payload},p_request_id:i.requestId},signal),i);
}
export async function applyResultIntent(client:Client,intent:ResultIntent,signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId),args={...identity(i.actorId,i.clubId,i.tournamentId),p_request_id:i.requestId};
 const payload=i.operation==='lock'?{p_case_id:i.payload.caseId,p_runtime_epoch:i.payload.runtimeEpoch,p_ranked_entries:i.payload.ranks,p_reason:i.payload.reason}:
  {p_result_revision:i.payload.resultRevision,...(i.operation==='close'?{p_reason:i.payload.reason}:{})};
 return parseResultProof(await call(client,{lock:'op_tournament_lock_result_v2',close:'op_tournament_close_result_v2',issue:'op_tournament_issue_result_v2'}[i.operation],{...args,...payload},signal),i);
}
