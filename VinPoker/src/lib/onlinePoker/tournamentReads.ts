import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';

// Manual boundary for forward400; generated Database stays unchanged until release.
export const TOURNAMENT_PLAY_UI_ENABLED=import.meta.env.VITE_SATELLITE_PLAY_UI_V1==='true';
const id=z.string().uuid(),epoch=z.string().regex(/^(0|[1-9][0-9]*)$/),seat=z.number().int().min(1).max(10);
const lease=z.object({leaseEpoch:epoch,expiresAt:z.string().datetime({offset:true}),current:z.boolean(),actorId:id.optional(),sessionId:id.optional()});
const meta=z.object({version:z.literal(1),tableId:id,tournamentId:id,phase:z.string(),runtimeEpoch:epoch,tableEpoch:epoch,roundNo:epoch.nullable(),handId:id.nullable(),memberState:z.string().nullable(),operator:z.boolean(),lease:lease.nullable(),entry:z.object({entryId:id,entryEpoch:epoch,seat,status:z.string()}).nullable()});
const table=z.object({id,name:z.string().nullable(),tableNumber:z.number().int().positive(),tournamentTableId:id,maxSeats:z.number().int().min(2).max(10),sb:epoch,bb:epoch,status:z.enum(['open','paused','closed']),clubId:id});
const identity={version:z.literal(1),tableId:id,actorId:id.nullable()};
const controlledContext=z.object({...identity,mode:z.literal('tournament'),actorId:id,table,tournament:meta,clock:z.object({status:z.enum(['unavailable','paused','not_running','break','expired','running']),remainingSeconds:z.number().nonnegative().optional(),observedAt:z.string().optional()})});
const context=z.discriminatedUnion('mode',[
 z.object({...identity,mode:z.literal('practice')}),z.object({...identity,mode:z.literal('missing')}),
 controlledContext,
]);
export type PlayContext=z.infer<typeof context>;
export type TournamentPlayContext=z.infer<typeof controlledContext>;
function requireMatch(value:unknown):asserts value {if(!value)throw Error('TOURNAMENT_READ_SCOPE_MISMATCH');}
export function parsePlayContext(value:unknown,tableId:string,actorId:string|null):PlayContext{
 const r=context.parse(value);requireMatch(r.tableId===tableId&&r.actorId===actorId);
 if(r.mode==='tournament'){
  requireMatch(r.table.id===tableId&&r.tournament.tableId===tableId);
  if(!r.tournament.operator)requireMatch(!r.tournament.lease?.actorId&&!r.tournament.lease?.sessionId);
 }
 return r;
}
const indexIdentity={version:z.literal(1),actorId:id,clubId:id,tournamentId:id,tournamentName:z.string()};
const indexTable=z.object({tableId:id,tableEpoch:epoch,name:z.string().nullable(),tableNumber:z.number().int().positive(),status:z.enum(['open','paused','closed']),maxSeats:z.number().int().min(2).max(10),tournamentTableId:id,tableSessionId:id});
const tableIndex=z.discriminatedUnion('status',[
 z.object({...indexIdentity,status:z.literal('not_prepared'),tables:z.array(indexTable).max(0)}),
 z.object({...indexIdentity,status:z.literal('prepared'),phase:z.string(),runtimeEpoch:epoch,tables:z.array(indexTable)}),
]);
export type TournamentTables=z.infer<typeof tableIndex>;
export function parseTournamentTables(value:unknown,tournamentId:string,actorId:string):TournamentTables{
 const r=tableIndex.parse(value);requireMatch(r.tournamentId===tournamentId&&r.actorId===actorId);
 requireMatch(new Set(r.tables.map(t=>t.tableId)).size===r.tables.length);return r;
}
const card=z.string().regex(/^[2-9TJQKA][cdhs]$/);
const cards=z.discriminatedUnion('outcome',[
 z.object({actorId:id,handId:id,outcome:z.literal('ok'),seat,cards:z.tuple([card,card])}),
 z.object({actorId:id,handId:id,outcome:z.literal('not_seated'),cards:z.never().optional()}),
]);
export type TournamentCards=z.infer<typeof cards>;
export function parseTournamentCards(value:unknown,handId:string,actorId:string):TournamentCards{
 const r=cards.parse(value);requireMatch(r.actorId===actorId&&r.handId===handId);
 if(r.outcome==='ok')requireMatch(r.cards[0]!==r.cards[1]);return r;
}
type Client=SupabaseClient<Database>;
// Cast only the RPC name/args boundary; all response data is unknown and parsed above.
async function read(client:Client,name:string,args:Record<string,string>,signal:AbortSignal):Promise<unknown>{
 const {data,error}=await client.rpc(name as never,args as never).abortSignal(signal);
 if(error)throw Object.assign(new Error('Không đọc được trạng thái giải.'),{code:error.code});
 if(signal.aborted)throw new DOMException('Aborted','AbortError');return data;
}
export async function readPlayContext(client:Client,tableId:string,actorId:string|null,signal:AbortSignal){return parsePlayContext(await read(client,'op_table_play_context_v1',{p_table_id:tableId},signal),tableId,actorId);}
export async function readTournamentTables(client:Client,tournamentId:string,actorId:string,signal:AbortSignal){return parseTournamentTables(await read(client,'op_tournament_list_tables_v1',{p_tournament_id:tournamentId},signal),tournamentId,actorId);}
export async function readTournamentCards(client:Client,handId:string,actorId:string,signal:AbortSignal){return parseTournamentCards(await read(client,'op_tournament_get_my_hole_cards_v1',{p_hand_id:handId,p_expected_actor_id:actorId},signal),handId,actorId);}
