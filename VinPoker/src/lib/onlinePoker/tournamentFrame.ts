import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import type {WirePublicHandState} from './wire';
import {parsePlayContext,parseTournamentCards} from './tournamentReads';

const id=z.string().uuid(),integer=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),seat=z.number().int().min(1).max(10),chip=z.string().regex(/^(0|[1-9][0-9]*)$/),card=z.string().regex(/^[2-9TJQKA][cdhs]$/);
// Parse only the public server contract. Unknown/private overlays cannot reach the felt.
const publicWire=z.object({
 config:z.object({handId:id,tableId:id,handNo:integer,buttonSeat:seat,sb:chip,bb:chip,schemaVersion:integer}),
 street:z.enum(['preflop','flop','turn','river','showdown','complete']),board:z.array(card).max(5),
 seats:z.array(z.object({seat,playerId:id,startingStack:chip,stack:chip,committed:chip,totalCommitted:chip,status:z.enum(['empty','sitting_out','active','allin','folded']),hasActedThisRound:z.boolean(),canRaise:z.boolean(),revealedCards:z.array(card).max(2).optional()})).max(10),
 buttonSeat:seat,toAct:seat.nullable(),currentBet:chip,lastFullRaiseSize:chip,aggressor:seat.nullable(),pot:chip,
 sidePots:z.array(z.object({amount:chip,eligibleSeats:z.array(seat)})),status:z.enum(['dealing','betting','complete','voided']),
 result:z.object({endedBy:z.enum(['fold','showdown']),potTotal:chip,potAwards:z.array(z.object({potIndex:integer,amount:chip,winners:z.array(seat)})),payouts:z.record(chip),refund:z.object({seat,amount:chip}).optional()}).optional(),
});
const row=z.object({id,hand_no:z.string().regex(/^[1-9][0-9]*$/),state_version:integer,state:publicWire});
function requireFrame(ok:unknown):asserts ok {if(!ok)throw Error('TOURNAMENT_FRAME_CHANGED');}
export function parseTournamentHand(value:unknown,tableId:string,maxSeats:number){
 const r=row.parse(value),w=r.state;
 requireFrame(r.id===w.config.handId&&w.config.tableId===tableId&&r.hand_no===String(w.config.handNo));
 requireFrame(w.seats.every(s=>s.seat<=maxSeats)&&new Set(w.seats.map(s=>s.seat)).size===w.seats.length&&new Set(w.seats.map(s=>s.playerId)).size===w.seats.length);
 return {handId:r.id,handNo:r.hand_no,stateVersion:r.state_version,wire:w as WirePublicHandState};
}
const liveSeat=z.object({seat_no:seat,user_id:id,stack:chip,status:z.enum(['sitting','sitting_out','active','folded','allin']),entryStatus:z.literal('seated'),displayName:z.string().nullable()});
const envelope=z.object({version:z.literal(1),actorId:id,tableId:id,context:z.record(z.unknown()),hand:z.record(z.unknown()).nullable(),cards:z.record(z.unknown()).nullable(),seats:z.array(liveSeat)});
type Client=SupabaseClient<Database>;
export async function readTournamentFrame(client:Client,tableId:string,actorId:string,signal:AbortSignal){
 const {data,error}=await client.rpc('op_tournament_table_frame_v1' as never,{p_table_id:tableId,p_expected_actor_id:actorId} as never).abortSignal(signal);
 if(error)throw Object.assign(new Error('Chưa đọc được trạng thái bàn.'),{code:error.code});
 if(signal.aborted)throw new DOMException('Aborted','AbortError');
 const result=envelope.parse(data);requireFrame(result.actorId===actorId&&result.tableId===tableId);
 const context=parsePlayContext(result.context,tableId,actorId);requireFrame(context.mode==='tournament');
 const hand=result.hand?parseTournamentHand(result.hand,tableId,context.table.maxSeats):null;
 requireFrame(hand||!context.tournament.handId);
 const seats=result.seats;requireFrame(seats.length<=context.table.maxSeats&&seats.every(s=>s.seat_no<=context.table.maxSeats)&&new Set(seats.map(s=>s.seat_no)).size===seats.length&&new Set(seats.map(s=>s.user_id)).size===seats.length);
 const cards=hand?parseTournamentCards(result.cards,hand.handId,actorId):null;
 requireFrame(hand||result.cards===null);
 if(hand&&hand.wire.status!=='complete')requireFrame(context.tournament.handId===hand.handId);
 if(cards?.outcome==='ok'&&hand)requireFrame(hand.wire.seats.some(s=>s.seat===cards.seat&&s.playerId===actorId));
 return {context,hand,seats,cards,handCurrent:!!hand&&context.tournament.handId===hand.handId};
}
export type TournamentFrame=Awaited<ReturnType<typeof readTournamentFrame>>;
