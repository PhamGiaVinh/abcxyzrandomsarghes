import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {resultIntentKey,type ResultView} from './tournamentResult';

const id=z.string().uuid(),revision=z.string().regex(/^[1-9][0-9]*$/).max(19).refine(v=>BigInt(v)<=9223372036854775807n);
const rank=z.object({entryId:id,position:z.number().int().positive()}).strict(),reason=z.string().trim().min(8).max(500);
const affected=z.object({ticketId:id,position:z.number().int().positive(),originalPlayerId:id,ticketStatus:z.string(),destinationEntryId:id.nullable(),receivedSeatConfirmed:z.boolean()});
const finance=z.object({ticketId:id,financialRequestId:id,linkedBy:id,status:z.enum(['held','reversed'])});
const proposal=z.object({correctionId:id,baseRevision:revision,status:z.enum(['td_review','ticket_review','held_after_received_seat']),reason:z.string(),requestedBy:id,
 automaticReissue:z.literal(false),affectedTickets:z.array(affected),financialRequests:z.array(finance),proposedRanks:z.array(rank).optional()});
const viewSchema=z.object({version:z.literal(1),actorId:id,clubId:id,tournamentId:id,phase:z.string(),runtimeEpoch:revision,resultId:id.nullable(),resultRevision:revision.nullable(),canPropose:z.boolean(),canLink:z.boolean(),corrections:z.array(proposal)});
export type ResultCorrectionView=z.infer<typeof viewSchema>;
const common={version:z.literal(1),actorId:id,backend:z.string(),clubId:id,tournamentId:id,requestId:id};
const intentSchema=z.discriminatedUnion('operation',[
 z.object({...common,operation:z.literal('correction'),payload:z.object({resultRevision:revision,ranks:z.array(rank),reason}).strict()}).strict(),
 z.object({...common,operation:z.literal('correction_hold'),payload:z.object({correctionId:id,ticketId:id,existingRequestId:id.nullable(),reason}).strict()}).strict(),
]);
export type ResultCorrectionIntent=z.infer<typeof intentSchema>;
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type Client=SupabaseClient<Database>;
export function resultCorrectionKey(actorId:string,backend:string,clubId:string,tournamentId:string){return resultIntentKey(actorId,backend,clubId,tournamentId).replace(':tournament-result:',':tournament-result-correction:');}
export function parseResultCorrectionView(value:unknown,actorId:string,clubId:string,tournamentId:string){
 const v=viewSchema.parse(value);if(v.actorId!==actorId||v.clubId!==clubId||v.tournamentId!==tournamentId)throw Error('RESULT_CORRECTION_SCOPE_CHANGED');
 if(new Set(v.corrections.map(c=>c.correctionId)).size!==v.corrections.length)throw Error('RESULT_CORRECTION_DUPLICATE');
 for(const c of v.corrections){const tickets=new Set(c.affectedTickets.map(t=>t.ticketId));if(tickets.size!==c.affectedTickets.length||c.financialRequests.some(f=>!tickets.has(f.ticketId))||new Set(c.financialRequests.map(f=>f.ticketId)).size!==c.financialRequests.length)throw Error('RESULT_CORRECTION_LINK_CHANGED');}
 return v;
}
export function captureResultCorrection(view:ResultCorrectionView,result:ResultView,backend:string,requestId:string,ranks:unknown,explicitReason:string):ResultCorrectionIntent{
 const ordered=z.array(rank).parse(ranks).sort((a,b)=>a.position-b.position),locked=result.result;
 if(!view.canPropose||!locked||view.resultId!==locked.resultId||view.resultRevision!==locked.revision||view.actorId!==result.actorId||view.clubId!==result.clubId||view.tournamentId!==result.tournamentId)throw Error('RESULT_CORRECTION_NOT_READY');
 if(ordered.length!==locked.rankedEntries.length||new Set(ordered.map(r=>r.entryId)).size!==ordered.length||ordered.some((r,i)=>r.position!==i+1||!locked.rankedEntries.some(e=>e.entryId===r.entryId))||ordered.every(r=>locked.rankedEntries.some(e=>e.entryId===r.entryId&&e.position===r.position)))throw Error('RESULT_CORRECTION_RANKS_INVALID');
 return intentSchema.parse({version:1,actorId:view.actorId,backend,clubId:view.clubId,tournamentId:view.tournamentId,requestId,operation:'correction',payload:{resultRevision:locked.revision,ranks:ordered,reason:explicitReason}});
}
export function captureResultCorrectionHold(view:ResultCorrectionView,backend:string,requestId:string,correctionId:string,ticketId:string,existingRequestId:string|null,explicitReason:string):ResultCorrectionIntent{
 const c=view.corrections.find(c=>c.correctionId===correctionId);
 if(!view.canLink||!c?.affectedTickets.some(t=>t.ticketId===ticketId)||c.financialRequests.some(f=>f.ticketId===ticketId))throw Error('RESULT_CORRECTION_LINK_UNAVAILABLE');
 return intentSchema.parse({version:1,actorId:view.actorId,backend,clubId:view.clubId,tournamentId:view.tournamentId,requestId,operation:'correction_hold',payload:{correctionId,ticketId,existingRequestId,reason:explicitReason}});
}
function parseIntent(raw:string,actorId:string,backend:string,clubId:string,tournamentId:string){
 resultCorrectionKey(actorId,backend,clubId,tournamentId);const i=intentSchema.parse(JSON.parse(raw));
 if(i.actorId!==actorId||i.backend!==backend||i.clubId!==clubId||i.tournamentId!==tournamentId)throw Error('RESULT_CORRECTION_INTENT_CHANGED');return i;
}
export function readResultCorrectionIntent(storage:Store,actorId:string,backend:string,clubId:string,tournamentId:string){const raw=storage.getItem(resultCorrectionKey(actorId,backend,clubId,tournamentId));return{raw,intent:raw===null?null:parseIntent(raw,actorId,backend,clubId,tournamentId)};}
export function storeResultCorrectionIntent(storage:Store,intent:ResultCorrectionIntent){
 const key=resultCorrectionKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId),raw=JSON.stringify(parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId));
 // Caller holds the same Web Lock for capture, dispatch and compare-and-remove.
 if(storage.getItem(key)!==null)throw Error('RESULT_CORRECTION_PENDING');storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('RESULT_CORRECTION_SAVE_FAILED');return raw;
}
export function clearResultCorrectionIntent(storage:Store,intent:ResultCorrectionIntent,raw:string){const key=resultCorrectionKey(intent.actorId,intent.backend,intent.clubId,intent.tournamentId);if(storage.getItem(key)!==raw||JSON.stringify(parseIntent(raw,intent.actorId,intent.backend,intent.clubId,intent.tournamentId))!==JSON.stringify(intent))throw Error('RESULT_CORRECTION_INTENT_CHANGED');storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('RESULT_CORRECTION_CLEAR_FAILED');}
async function call(client:Client,name:string,args:Record<string,unknown>,signal:AbortSignal){const {data,error}=await client.rpc(name as never,args as never).abortSignal(signal);if(signal.aborted)throw new DOMException('Aborted','AbortError');if(error)throw Error('RESULT_CORRECTION_UNCONFIRMED');return data;}
export async function readResultCorrections(client:Client,tournamentId:string,actorId:string,clubId:string,signal:AbortSignal){return parseResultCorrectionView(await call(client,'op_tournament_get_corrections_v1',{p_tournament_id:tournamentId,p_expected_actor_id:actorId,p_expected_club_id:clubId},signal),actorId,clubId,tournamentId);}
export function parseResultCorrectionProof(value:unknown,intent:ResultCorrectionIntent){
 const p=z.object({version:z.literal(1),operation:z.enum(['correction','correction_hold']),actorId:id,clubId:id,tournamentId:id,requestId:id,status:z.literal('confirmed'),proposal:z.unknown().optional(),link:z.unknown().optional()}).parse(value);
 if(p.operation!==intent.operation||p.actorId!==intent.actorId||p.clubId!==intent.clubId||p.tournamentId!==intent.tournamentId||p.requestId!==intent.requestId)throw Error('RESULT_CORRECTION_PROOF_CHANGED');
 if(intent.operation==='correction'){
  const c=z.object({correctionId:id,tournamentId:id,baseRevision:revision,proposedRanks:z.array(rank),reason:z.string(),automaticReissue:z.literal(false),status:z.enum(['td_review','ticket_review','held_after_received_seat'])}).parse(p.proposal);
  if(c.tournamentId!==intent.tournamentId||c.baseRevision!==intent.payload.resultRevision||c.reason!==intent.payload.reason||JSON.stringify(c.proposedRanks)!==JSON.stringify(intent.payload.ranks))throw Error('RESULT_CORRECTION_PROOF_CHANGED');
 }else{
  const link=z.object({correctionId:id,ticketId:id,financialRequestId:id,automaticReissue:z.literal(false),status:z.literal('financial_hold_linked')}).parse(p.link);
  if(link.correctionId!==intent.payload.correctionId||link.ticketId!==intent.payload.ticketId||(intent.payload.existingRequestId!==null&&link.financialRequestId!==intent.payload.existingRequestId))throw Error('RESULT_CORRECTION_PROOF_CHANGED');
 }
 return p;
}
export async function applyResultCorrection(client:Client,intent:ResultCorrectionIntent,signal:AbortSignal){
 const i=parseIntent(JSON.stringify(intent),intent.actorId,intent.backend,intent.clubId,intent.tournamentId),scope={p_tournament_id:i.tournamentId,p_expected_actor_id:i.actorId,p_expected_club_id:i.clubId,p_request_id:i.requestId};
 const data=i.operation==='correction'?await call(client,'op_tournament_request_result_correction_v2',{...scope,p_result_revision:i.payload.resultRevision,p_proposed_ranks:i.payload.ranks,p_reason:i.payload.reason},signal):await call(client,'op_tournament_hold_ticket_correction_v2',{...scope,p_correction_id:i.payload.correctionId,p_ticket_id:i.payload.ticketId,p_existing_request_id:i.payload.existingRequestId,p_reason:i.payload.reason},signal);
 return parseResultCorrectionProof(data,i);
}
