import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {intentKey} from './tournamentIntent';

const id=z.string().uuid(),chip=z.string().regex(/^(0|[1-9][0-9]{0,15})$/).refine(v=>BigInt(v)<=9007199254740991n),epoch=z.string().regex(/^[1-9][0-9]*$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const level=z.object({level:z.number().int().min(1),smallBlind:chip,bigBlind:chip,ante:chip,durationSeconds:z.number().int().min(1).max(86400),isBreak:z.boolean()}).strict();
const choices=z.object({maxSeats:z.number().int().min(2).max(10),anteMode:z.enum(['none','big-blind']),shortStackPriority:z.enum(['blinds_first','ante_first'])}).strict();
const rules=choices.extend({version:z.literal('online-tournament-rules-v1'),engineVersion:z.literal('ge-1.7'),buttonPolicy:z.literal('dead-button-v1'),levels:z.array(level).min(1).max(128)}).strict().superRefine((v,ctx)=>{
 if(v.levels.some((l,i)=>l.level!==i+1||(l.isBreak?(l.smallBlind!=='0'||l.bigBlind!=='0'||l.ante!=='0'):(BigInt(l.smallBlind)<=0n||BigInt(l.bigBlind)<BigInt(l.smallBlind)||(v.anteMode==='none'&&l.ante!=='0')))))ctx.addIssue({code:'custom',message:'SETUP_LEVELS_INVALID'});
});
const view=z.object({version:z.literal(1),actorId:id,clubId:id,tournamentId:id,phase:z.enum(['not_prepared','prepared','running','paused','awaiting_td','complete']),runtimeEpoch:epoch.nullable(),rules:rules.nullable(),levels:z.array(level).max(128),levelsReady:z.boolean(),startingStack:chip.nullable(),liveStatus:z.string().nullable(),tournamentStatus:z.string().nullable(),sourceClosed:z.boolean(),confirmedEntryCount:z.number().int().nonnegative(),physicalTableCount:z.number().int().nonnegative(),boundTableCount:z.number().int().nonnegative(),fundingLocked:z.boolean(),activated:z.boolean()});
const operation=z.enum(['prepare','open_tables','activate']);
const intentSchema=z.object({version:z.literal(1),actorId:id,backend:z.string(),clubId:id,tournamentId:id,requestId:id,operation,rules:rules.nullable()}).strict().refine(v=>(v.operation==='prepare')===(v.rules!==null));
export type SetupView=z.infer<typeof view>;
export type SetupIntent=z.infer<typeof intentSchema>;
export type SetupChoices=z.infer<typeof choices>;
type Client=SupabaseClient<Database>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Locks=Pick<LockManager,'request'>;

export function parseSetupView(value:unknown,actorId:string,clubId:string,tournamentId:string):SetupView{
 const v=view.parse(value);
 if(v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId)throw Error('SETUP_SCOPE_CHANGED');
 if(v.phase==='not_prepared'?(v.runtimeEpoch!==null||v.rules!==null||v.activated||v.boundTableCount!==0):(!v.runtimeEpoch||!v.rules))throw Error('SETUP_PHASE_CHANGED');
 if((v.phase==='prepared'&&v.activated)||(['running','paused','awaiting_td','complete'].includes(v.phase)&&!v.activated))throw Error('SETUP_PHASE_CHANGED');
 if(v.levelsReady)rules.parse({maxSeats:2,anteMode:'big-blind',shortStackPriority:'blinds_first',version:'online-tournament-rules-v1',engineVersion:'ge-1.7',buttonPolicy:'dead-button-v1',levels:v.levels});
 return v;
}
export function setupIntentKey(actorId:string,backend:string,clubId:string,tournamentId:string):string{
 id.parse(clubId);return intentKey(actorId,backend,tournamentId).replace(':tournament-intent:',':tournament-setup:')+':'+clubId;
}
function parseIntent(raw:string,actorId:string,backend:string,clubId:string,tournamentId:string):SetupIntent{
 setupIntentKey(actorId,backend,clubId,tournamentId);const v=intentSchema.parse(JSON.parse(raw));
 if(v.actorId!==actorId||v.backend!==backend||v.clubId!==clubId||v.tournamentId!==tournamentId)throw Error('SETUP_INTENT_SCOPE_CHANGED');return v;
}
export function captureSetupIntent(v:SetupView,backend:string,requestId:string,op:SetupIntent['operation'],selection?:SetupChoices):SetupIntent{
 let frozen:SetupIntent['rules']=null;
 if(op==='prepare'){
  if(v.phase!=='not_prepared'||!v.levelsReady||v.liveStatus!=='registering'||!v.startingStack||BigInt(v.startingStack)<=0n||v.confirmedEntryCount<2)throw Error('SETUP_NOT_READY');
  frozen=rules.parse({...choices.parse(selection),version:'online-tournament-rules-v1',engineVersion:'ge-1.7',buttonPolicy:'dead-button-v1',levels:v.levels});
 }else if(op==='open_tables'){
  if(v.phase!=='prepared'||v.boundTableCount!==0||v.physicalTableCount<1||v.activated)throw Error('SETUP_NOT_READY');
 }else if(v.phase!=='prepared'||v.boundTableCount<1||!v.sourceClosed||!v.fundingLocked||v.activated||!v.rules||JSON.stringify(v.rules.levels)!==JSON.stringify(v.levels))throw Error('SETUP_NOT_READY');
 return parseIntent(JSON.stringify({version:1,actorId:v.actorId,backend,clubId:v.clubId,tournamentId:v.tournamentId,requestId,operation:op,rules:frozen}),v.actorId,backend,v.clubId,v.tournamentId);
}
export function readSetupIntent(storage:Store,actorId:string,backend:string,clubId:string,tournamentId:string){
 const raw=storage.getItem(setupIntentKey(actorId,backend,clubId,tournamentId));return{raw,intent:raw===null?null:parseIntent(raw,actorId,backend,clubId,tournamentId)};
}
function locked<T>(locks:Locks|undefined,key:string,work:()=>T,signal?:AbortSignal):Promise<T>{
 if(!locks)return Promise.reject(Error('SETUP_STORAGE_LOCK_UNAVAILABLE'));return signal?locks.request(key,{signal},work):locks.request(key,work);
}
export function saveSetupIntent(storage:Store,locks:Locks|undefined,intent:SetupIntent,signal?:AbortSignal):Promise<string>{
 const key=setupIntentKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId);
 return locked(locks,key,()=>{const raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId));if(storage.getItem(key)!==null)throw Error('SETUP_INTENT_EXISTS');storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('SETUP_INTENT_SAVE_FAILED');return raw;},signal);
}
export function clearSetupIntent(storage:Store,locks:Locks|undefined,intent:SetupIntent,expectedRaw:string,signal?:AbortSignal):Promise<void>{
 const key=setupIntentKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId);
 return locked(locks,key,()=>{if(storage.getItem(key)!==expectedRaw)throw Error('SETUP_INTENT_CHANGED');const stored=parseIntent(expectedRaw,intent.actorId,intent.backend,intent.clubId,intent.tournamentId),expected=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId);if(JSON.stringify(stored)!==JSON.stringify(expected))throw Error('SETUP_INTENT_CHANGED');storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('SETUP_INTENT_CLEAR_FAILED');},signal);
}
function unavailable(error:{code?:string}|null){return Object.assign(Error('SETUP_RESULT_UNCONFIRMED'),{code:['42501','22023','23505','23514','PT409'].includes(error?.code??'')?error?.code:'unavailable'});}
export async function readSetupView(client:Client,tournamentId:string,actorId:string,clubId:string,signal:AbortSignal):Promise<SetupView>{
 const{data,error}=await client.rpc('op_tournament_get_setup_v1' as never,{p_tournament_id:tournamentId,p_expected_actor_id:actorId,p_expected_club_id:clubId} as never).abortSignal(signal);
 if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw unavailable(error);return parseSetupView(data,actorId,clubId,tournamentId);
}
/** Only this persisted operation, original rules and nonce may reach its parent write/receipt path. */
export async function applySetupIntent(client:Client,intent:SetupIntent,signal:AbortSignal){
 const v=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId),name={prepare:'op_tournament_prepare_v2',open_tables:'op_tournament_open_canonical_tables_v2',activate:'op_tournament_activate_v2'}[v.operation],args={p_tournament_id:v.tournamentId,p_request_id:v.requestId,p_expected_actor_id:v.actorId,p_expected_club_id:v.clubId,...(v.operation==='prepare'?{p_rules:v.rules}:{})};
 const{data,error}=await client.rpc(name as never,args as never).abortSignal(signal);if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw unavailable(error);
 const r=z.object({version:z.literal(1),operation,actorId:id,clubId:id,tournamentId:id,requestId:id,status:z.enum(['prepared','tables_prepared','activated','rejected']),replayed:z.boolean(),reason:z.string().regex(/^tournament_[a-z0-9_]+$/).optional()}).parse(data),status={prepare:'prepared',open_tables:'tables_prepared',activate:'activated'}[v.operation];
 if(r.operation!==v.operation||r.actorId!==v.actorId||r.clubId!==v.clubId||r.tournamentId!==v.tournamentId||r.requestId!==v.requestId||(r.status!==status&&r.status!=='rejected')||(r.status==='rejected'&&!r.reason))throw Error('SETUP_RECEIPT_CHANGED');
 if(v.operation==='prepare'&&JSON.stringify(rules.parse((data as Record<string,unknown>).rules))!==JSON.stringify(v.rules))throw Error('SETUP_RECEIPT_CHANGED');
 if(r.status==='rejected'&&v.operation!=='prepare'&&(data as Record<string,unknown>).rules!==null)throw Error('SETUP_RECEIPT_CHANGED');return r;
}
