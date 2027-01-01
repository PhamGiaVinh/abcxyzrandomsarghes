import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
export type RunnerClaim={kind:'claim';actorId:string;tableId:string;sessionId:string;runtimeEpoch:string;tableEpoch:string;expectedLeaseEpoch:string|null;takeoverReason:string|null;requestId:string};
export type RunnerRenew={kind:'renew';actorId:string;tableId:string;sessionId:string;runtimeEpoch:string;tableEpoch:string;leaseEpoch:string;requestId:string};
export type RunnerPage={id:string;scope:string;paused:boolean;pendingClaim:RunnerClaim|null;pendingRenew:RunnerRenew|null};
export function newRunnerPage(scope:string):RunnerPage{return{id:crypto.randomUUID(),scope,paused:false,pendingClaim:null,pendingRenew:null};}
const id=z.string().uuid(),epoch=z.string().regex(/^[1-9][0-9]*$/),time=z.string().datetime({offset:true});
const receipt=z.object({version:z.literal(1),status:z.enum(['runner_claimed','runner_renewed']),actorId:id,tableId:id,tournamentId:id,sessionId:id,requestId:id,runtimeEpoch:epoch,tableEpoch:epoch,leaseEpoch:epoch,expiresAt:time,replayed:z.boolean(),current:z.boolean(),currentLeaseEpoch:epoch.nullable(),currentExpiresAt:time.nullable()});
export type RunnerReceipt=z.infer<typeof receipt>;
export function parseRunnerReceipt(value:unknown,intent:RunnerClaim|RunnerRenew):RunnerReceipt{
 const r=receipt.parse(value);
 if(r.status!==(intent.kind==='claim'?'runner_claimed':'runner_renewed')||r.actorId!==intent.actorId||r.tableId!==intent.tableId||r.sessionId!==intent.sessionId||r.requestId!==intent.requestId||r.runtimeEpoch!==intent.runtimeEpoch||r.tableEpoch!==intent.tableEpoch||(intent.kind==='renew'&&r.leaseEpoch!==intent.leaseEpoch)||(r.current&&(!r.currentExpiresAt||r.currentLeaseEpoch!==r.leaseEpoch)))throw Error('RUNNER_RECEIPT_SCOPE_MISMATCH');
 return r;
}
type Client=SupabaseClient<Database>;
async function send(client:Client,name:string,args:Record<string,string|null>,intent:RunnerClaim|RunnerRenew,signal:AbortSignal){
 const {data,error}=await client.rpc(name as never,args as never).abortSignal(signal);
 if(error)throw Object.assign(new Error('Chưa xác minh được quyền điều khiển.'),{code:error.code});
 if(signal.aborted)throw new DOMException('Aborted','AbortError');return parseRunnerReceipt(data,intent);
}
export function claimRunner(client:Client,intent:RunnerClaim,signal:AbortSignal){return send(client,'op_tournament_claim_runner_v2',{p_table_id:intent.tableId,p_session_id:intent.sessionId,p_runtime_epoch:intent.runtimeEpoch,p_table_epoch:intent.tableEpoch,p_expected_lease_epoch:intent.expectedLeaseEpoch,p_takeover_reason:intent.takeoverReason,p_request_id:intent.requestId,p_expected_actor_id:intent.actorId},intent,signal);}
export function renewRunner(client:Client,intent:RunnerRenew,signal:AbortSignal){return send(client,'op_tournament_renew_runner_v1',{p_table_id:intent.tableId,p_session_id:intent.sessionId,p_runtime_epoch:intent.runtimeEpoch,p_table_epoch:intent.tableEpoch,p_lease_epoch:intent.leaseEpoch,p_request_id:intent.requestId,p_expected_actor_id:intent.actorId},intent,signal);}
