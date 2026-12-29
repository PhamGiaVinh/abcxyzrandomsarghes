import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import type {ActionType} from './types';
import type {WireLegalActions} from './wire';
import {readTournamentFrame,type TournamentFrame} from './tournamentFrame';
import {parseTournamentIntent,type TournamentIntent,type TournamentStartIntent,type TournamentActionIntent,type TournamentExpectation} from './tournamentIntent';

type Client=SupabaseClient<Database>;
export type GameResult={kind:'confirmed';handId:string;stateVersion?:number;handNo?:string;roundNo?:string}|{kind:'waiting';code:string}|{kind:'rejected';code:string}|{kind:'missing'}|{kind:'pending'}|{kind:'not_applied'};
const id=z.string().uuid(),version=z.number().int().min(0).max(2147483647),chip=z.string().regex(/^(0|[1-9][0-9]*)$/),epoch=z.string().regex(/^[1-9][0-9]*$/);
const legalReply=z.object({ok:z.literal(true),handId:id,stateVersion:version,mySeat:z.number().int().min(1).max(10),legal:z.object({seat:z.number().int().min(1).max(10),types:z.array(z.enum(['fold','check','call','bet','raise','allin'])),toCall:chip,canCheck:z.boolean(),minRaiseTo:chip,maxRaiseTo:chip})});
const actionReply=z.object({ok:z.literal(true),handId:id,stateVersion:version});
const rejected=z.object({ok:z.literal(false),code:z.string().regex(/^[a-z_]+$/).max(80)});
const started=z.object({status:z.enum(['started','already_started','replayed']),tableId:id,handId:id,handNo:epoch,roundNo:epoch});
const proofIdentity={version:z.literal(1),actorId:id,tableId:id,requestId:id,runtimeEpoch:epoch,tableEpoch:epoch};
const startProof=z.discriminatedUnion('status',[
 z.object({...proofIdentity,status:z.literal('found'),receipt:z.object({status:z.enum(['started','already_started']),handId:id,handNo:epoch,roundNo:epoch})}),
 z.object({...proofIdentity,status:z.literal('missing')}),z.object({...proofIdentity,status:z.literal('pending')}),
 z.object({...proofIdentity,status:z.literal('not_applied'),reason:z.literal('runtime_complete')}),
]);

function ownTurn(frame:TournamentFrame|null):TournamentExpectation|null{
 const c=frame?.context,t=c?.tournament,e=t?.entry,h=frame?.hand;
 if(!c||!e||e.status!=='seated'||!h||!frame.handCurrent||h.wire.status!=='betting'||h.wire.toAct!==e.seat||!h.wire.seats.some(s=>s.seat===e.seat&&s.playerId===c.actorId)||t.phase!=='running'||!t.lease?.current||!t.roundNo)return null;
 return {tableId:c.tableId,entryId:e.entryId,entryEpoch:e.entryEpoch,runtimeEpoch:t.runtimeEpoch,tableEpoch:t.tableEpoch,roundNo:t.roundNo,leaseEpoch:t.lease.leaseEpoch};
}
export function tournamentLegalScope(frame:TournamentFrame|null):string{
 const e=ownTurn(frame);
 return e?JSON.stringify([frame.context.actorId,frame.hand.handId,frame.hand.stateVersion,e]):'none';
}
export function parseTournamentLegal(value:unknown,frame:TournamentFrame):WireLegalActions{
 const r=legalReply.parse(value),e=ownTurn(frame);
 if(!e||r.handId!==frame.hand.handId||r.stateVersion!==frame.hand.stateVersion||r.mySeat!==frame.context.tournament.entry.seat||r.legal.seat!==r.mySeat||new Set(r.legal.types).size!==r.legal.types.length)throw Error('TOURNAMENT_LEGAL_SCOPE_CHANGED');
 return r.legal as WireLegalActions;
}
export function captureTournamentStart(frame:TournamentFrame,actorId:string,backend:string,requestId:string):TournamentStartIntent{
 const c=frame.context;
 if(c.actorId!==actorId||!c.tournament.operator||!['running','paused'].includes(c.tournament.phase)||frame.seats.length<2)throw Error('TOURNAMENT_START_SCOPE_CHANGED');
 const expectedHandNo=frame.hand?String(BigInt(frame.hand.handNo)+(frame.hand.wire.status==='complete'?1n:0n)):'1';
 const result=parseTournamentIntent(JSON.stringify({version:1,kind:'start',actorId,backend,tableId:c.tableId,requestId,payload:{runtimeEpoch:c.tournament.runtimeEpoch,tableEpoch:c.tournament.tableEpoch,expectedHandNo}}),actorId,backend,c.tableId);
 if(result.kind!=='start')throw Error('TOURNAMENT_START_SCOPE_CHANGED');return result;
}
export function captureTournamentAction(frame:TournamentFrame,actorId:string,backend:string,requestId:string,action:{type:ActionType;amount?:string}):TournamentActionIntent{
 const tournament=ownTurn(frame);
 if(frame.context.actorId!==actorId||!tournament)throw Error('TOURNAMENT_ACTION_SCOPE_CHANGED');
 const result=parseTournamentIntent(JSON.stringify({version:1,kind:'action',actorId,backend,tableId:frame.context.tableId,requestId,payload:{handId:frame.hand.handId,handNo:frame.hand.handNo,expectedStateVersion:frame.hand.stateVersion,seat:frame.context.tournament.entry.seat,type:action.type,...(action.amount===undefined?{}:{amount:action.amount}),tournament}}),actorId,backend,frame.context.tableId);
 if(result.kind!=='action')throw Error('TOURNAMENT_ACTION_SCOPE_CHANGED');return result;
}
async function call(client:Client,body:Record<string,unknown>,signal:AbortSignal):Promise<unknown>{
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 const result=await client.functions.invoke('online-poker-action',{body,signal});
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 if(!result.error)return result.data;
 if(result.response){try{return await result.response.clone().json();}catch{/* Never propagate raw Edge/engine errors. */}}
 throw Error('TOURNAMENT_GAME_UNCONFIRMED');
}
export async function readTournamentLegal(client:Client,frame:TournamentFrame,signal:AbortSignal):Promise<WireLegalActions|null>{
 const tournament=ownTurn(frame);if(!tournament)return null;
 return parseTournamentLegal(await call(client,{op:'tournament_legal_actions',expectedActorId:frame.context.actorId,handId:frame.hand.handId,tournament},signal),frame);
}
function actionBody(intent:TournamentActionIntent,op:'tournament_submit_action'|'get_tournament_action_receipt'){
 const p=intent.payload;
 return {op,expectedActorId:intent.actorId,handId:p.handId,expectedStateVersion:p.expectedStateVersion,seat:p.seat,type:p.type,...(p.amount===undefined?{}:{amount:p.amount}),idempotencyKey:intent.requestId,tournament:p.tournament};
}
function parseActionResult(value:unknown,intent:TournamentActionIntent):GameResult{
 const failure=rejected.safeParse(value);
 if(failure.success)return failure.data.code==='receipt_not_found'?{kind:'missing'}:{kind:'rejected',code:failure.data.code};
 const r=actionReply.parse(value);
 if(r.handId!==intent.payload.handId||r.stateVersion!==intent.payload.expectedStateVersion+1)throw Error('TOURNAMENT_ACTION_RECEIPT_CHANGED');
 // Drop all returned private views; the canonical frame is the rendering source.
 return {kind:'confirmed',handId:r.handId,stateVersion:r.stateVersion};
}
export async function submitTournamentIntent(client:Client,intent:TournamentIntent,frame:TournamentFrame,pageId:string,signal:AbortSignal):Promise<GameResult>{
 if(frame.context.actorId!==intent.actorId||frame.context.tableId!==intent.tableId)throw Error('TOURNAMENT_GAME_SCOPE_CHANGED');
 if(intent.kind==='action')return parseActionResult(await call(client,actionBody(intent,'tournament_submit_action'),signal),intent);
 const t=frame.context.tournament,l=t.lease;
 if(t.operator&&frame.context.actorId===intent.actorId&&t.runtimeEpoch===intent.payload.runtimeEpoch&&t.tableEpoch===intent.payload.tableEpoch){
  if(t.phase==='awaiting_td')return {kind:'waiting',code:'result_required'};
  if(!['running','paused'].includes(t.phase)||frame.seats.length<2)return {kind:'waiting',code:'not_ready'};
 }
 if(!t.operator||t.phase==='complete'||!l?.current||l.actorId!==intent.actorId||l.sessionId!==pageId||Date.parse(l.expiresAt)<=Date.now()||t.runtimeEpoch!==intent.payload.runtimeEpoch||t.tableEpoch!==intent.payload.tableEpoch)return {kind:'waiting',code:'runner_required'};
 // Older persisted journals can still read their original proof, but cannot
 // dispatch an unbound Start under a newer scene.
 if(!intent.payload.expectedHandNo)return {kind:'waiting',code:'start_target_required'};
 const value=await call(client,{op:'tournament_start_hand',expectedActorId:intent.actorId,tableId:intent.tableId,sessionId:pageId,runtimeEpoch:intent.payload.runtimeEpoch,tableEpoch:intent.payload.tableEpoch,leaseEpoch:l.leaseEpoch,requestId:intent.requestId,expectedHandNo:intent.payload.expectedHandNo},signal);
 const waiting=z.object({status:z.literal('waiting'),tableId:id,reason:z.enum(['blind_placement_required','clock_not_running','arrival_not_confirmed','result_required','round_not_open','not_ready'])}).safeParse(value);
 if(waiting.success){if(waiting.data.tableId!==intent.tableId)throw Error('TOURNAMENT_START_RECEIPT_CHANGED');return {kind:'waiting',code:waiting.data.reason};}
 const failed=z.object({status:z.literal('failed'),tableId:id}).safeParse(value);
 if(failed.success)return {kind:'rejected',code:'start_unconfirmed'};
 const r=started.parse(value);if(r.tableId!==intent.tableId||r.handNo!==intent.payload.expectedHandNo)throw Error('TOURNAMENT_START_RECEIPT_CHANGED');
 return {kind:'confirmed',handId:r.handId,handNo:r.handNo,roundNo:r.roundNo};
}
export async function resolveTournamentStart(client:Client,intent:TournamentStartIntent,signal:AbortSignal):Promise<GameResult>{
 const {data,error}=await client.rpc('op_tournament_get_start_receipt_v1' as never,{p_table_id:intent.tableId,p_runtime_epoch:intent.payload.runtimeEpoch,p_table_epoch:intent.payload.tableEpoch,p_request_id:intent.requestId,p_expected_actor_id:intent.actorId} as never).abortSignal(signal);
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 if(error){if(error.code==='42501'||error.code==='22023')return {kind:'rejected',code:error.code==='42501'?'not_allowed':'intent_conflict'};throw Error('TOURNAMENT_START_PROOF_UNAVAILABLE');}
 const r=startProof.parse(data);
 if(r.actorId!==intent.actorId||r.tableId!==intent.tableId||r.requestId!==intent.requestId||r.runtimeEpoch!==intent.payload.runtimeEpoch||r.tableEpoch!==intent.payload.tableEpoch)throw Error('TOURNAMENT_START_RECEIPT_CHANGED');
 if(r.status==='found'){
  if(intent.payload.expectedHandNo&&r.receipt.handNo!==intent.payload.expectedHandNo)throw Error('TOURNAMENT_START_RECEIPT_CHANGED');
  return {kind:'confirmed',handId:r.receipt.handId,handNo:r.receipt.handNo,roundNo:r.receipt.roundNo};
 }
 return {kind:r.status};
}
export async function resolveTournamentAction(client:Client,intent:TournamentActionIntent,signal:AbortSignal):Promise<GameResult>{
 // This order matters: a missing receipt alone cannot exclude an in-flight commit.
 const fresh=await readTournamentFrame(client,intent.tableId,intent.actorId,signal);
 const result=parseActionResult(await call(client,actionBody(intent,'get_tournament_action_receipt'),signal),intent);
 if(result.kind!=='missing')return result;
 const p=intent.payload,h=fresh.hand,t=fresh.context.tournament;
 const sameEpoch=t.runtimeEpoch===p.tournament.runtimeEpoch&&t.tableEpoch===p.tournament.tableEpoch;
 const past=!!h&&((h.handId===p.handId&&h.stateVersion>p.expectedStateVersion)||BigInt(h.handNo)>BigInt(p.handNo));
 return sameEpoch&&past?{kind:'not_applied'}:{kind:'missing'};
}
