import {z} from 'zod';
import type {RankingReviewScope} from './tournamentRankingReview';
const uuid=z.string().uuid(),hash=z.string().regex(/^[a-f0-9]{32}$/);
const order=z.array(uuid).min(2).refine(ids=>new Set(ids).size===ids.length);
const intentSchema=z.object({backendScope:z.string().min(1),actorId:uuid,tournamentId:uuid,requestId:uuid,
 sourceHash:hash,orderedEntryIds:order,reviewRequestId:uuid.nullable()}).strict();
const resultSchema=z.object({ok:z.literal(true),status:z.literal('finalized'),tournament_id:uuid,club_id:uuid,
 actor_id:uuid,request_id:uuid,source_hash:hash,review_request_id:uuid.nullable(),ordered_entry_ids:order});
export type FinalizationIntent=z.infer<typeof intentSchema>;
export const finalizationKey=(scope:RankingReviewScope)=>`vinpoker:tournament-results:v1:${JSON.stringify([scope.backendScope,scope.actorId,scope.tournamentId])}`;
export function parseFinalizationIntent(raw:string,scope:RankingReviewScope){
 const intent=intentSchema.parse(JSON.parse(raw));
 if(intent.backendScope!==scope.backendScope||intent.actorId!==scope.actorId||intent.tournamentId!==scope.tournamentId)throw Error('RESULTS_INTENT_SCOPE_CONFLICT');
 return intent;
}
export function persistFinalizationIntent(storage:Pick<Storage,'getItem'|'setItem'>,intent:FinalizationIntent){
 const key=finalizationKey(intent),raw=JSON.stringify(intentSchema.parse(intent)),old=storage.getItem(key);
 if(old!==null&&old!==raw)throw Error('RESULTS_INTENT_PENDING');
 storage.setItem(key,raw);if(storage.getItem(key)!==raw)throw Error('RESULTS_INTENT_SAVE_FAILED');
}
export function clearFinalizationIntent(storage:Pick<Storage,'getItem'|'removeItem'>,intent:FinalizationIntent){
 const key=finalizationKey(intent),raw=JSON.stringify(intentSchema.parse(intent));
 if(storage.getItem(key)!==raw)throw Error('RESULTS_INTENT_CHANGED');
 storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('RESULTS_INTENT_CLEAR_FAILED');
}
export function finalizationArgs(value:FinalizationIntent){
 const intent=intentSchema.parse(value);
 return{p_intent:{actor_id:intent.actorId,request_id:intent.requestId,tournament_id:intent.tournamentId,expected_source_hash:intent.sourceHash}};
}
export function parseFinalizationReceipt(intent:FinalizationIntent,value:unknown,recovery:boolean){
 let result:unknown=value;
 if(recovery){
  const response=z.object({ok:z.literal(true),outcome:z.enum(['recorded','not_found']),result:resultSchema.nullable()}).parse(value);
  if(response.outcome==='not_found'){
   if(response.result!==null)throw Error('RESULTS_RECEIPT_INVALID');
   return{recorded:false as const};
  }
  result=response.result;
 }
 const r=resultSchema.parse(result);
 if(r.actor_id!==intent.actorId||r.tournament_id!==intent.tournamentId||r.request_id!==intent.requestId
  ||r.source_hash!==intent.sourceHash||r.review_request_id!==intent.reviewRequestId
  ||JSON.stringify(r.ordered_entry_ids)!==JSON.stringify(intent.orderedEntryIds))throw Error('RESULTS_RECEIPT_SCOPE_CONFLICT');
 return{recorded:true as const};
}
