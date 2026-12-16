import type { AdminClient } from './dealNextHand.ts';
import { buildTournamentHand, type TournamentStartContext } from './tournamentHand.ts';
import type { Card } from '../pokerEngine/types.ts';
import { cryptoRng32, shuffledDeck } from '../pokerEngine/shuffle.ts';
import { serializeAuthoritative } from '../pokerAdapter/serialize.ts';

export type TournamentRunnerAuthority = Omit<TournamentStartContext['authority'], 'roundNo'>;
export type TournamentDealResult = {
  status: 'started' | 'replayed' | 'already_started' | 'waiting' | 'failed';
  tableId: string;
  handId?: string;
  handNo?: string;
  roundNo?: string;
  reason?: string;
};

export async function dealTournamentHand(
  admin: AdminClient, authority: TournamentRunnerAuthority, requestId: string,
  makeDeck: () => Card[] = () => shuffledDeck(cryptoRng32),
  expectedHandNo?: string,
): Promise<TournamentDealResult> {
  const fail = (reason: string): TournamentDealResult => ({ status: 'failed', tableId: authority.tableId, reason });
  const publicReceipt = (receipt: Record<string, unknown>, status: 'started' | 'replayed' | 'already_started'): TournamentDealResult => ({
    status, tableId: authority.tableId,
    ...(typeof receipt.handId === 'string' ? { handId: receipt.handId } : {}),
    ...(typeof receipt.handNo === 'string' ? { handNo: receipt.handNo } : {}),
    ...(typeof receipt.roundNo === 'string' ? { roundNo: receipt.roundNo } : {}),
  });
  try {
    const { data: context, error } = await admin.rpc(expectedHandNo===undefined?'op_tournament_prepare_tick_v1':'op_tournament_prepare_tick_v2', {
      p_authority: authority, p_request_id: requestId,
      ...(expectedHandNo===undefined?{}:{p_expected_hand_no:expectedHandNo}),
    });
    if (error || !context) return fail('context_unavailable');
    if (context.status === 'replayed' && ['started', 'already_started'].includes(context.receipt?.status)) {
      return publicReceipt(context.receipt, 'replayed');
    }
    if (context.status === 'already_started') return publicReceipt(context, 'already_started');
    if (context.status === 'waiting') {
      const reasons = ['blind_placement_required', 'clock_not_running', 'arrival_not_confirmed', 'result_required', 'round_not_open'];
      return { status: 'waiting', tableId: authority.tableId,
        reason: reasons.includes(context.reason) ? context.reason : 'not_ready' };
    }
    if (context.status !== 'ready' || Object.entries(authority).some(([key, value]) => context.authority?.[key] !== value)) {
      return fail('context_invalid');
    }
    const deck = makeDeck();
    const built = buildTournamentHand(context, crypto.randomUUID(), deck);
    const split = serializeAuthoritative(built.state);
    const { data: receipt, error: startError } = await admin.rpc('op_tournament_start_hand_v1', {
      p_authority: context.authority, p_request_id: requestId,
      p_state: split.stateJson, p_deck: deck, p_board_future: split.liveDeck,
      p_holes: split.holes, p_events: built.events,
    });
    if (startError || !receipt) return fail('start_hand_failed');
    if (receipt.status === 'already_started') return publicReceipt(receipt, 'already_started');
    if (receipt.status !== 'started') return fail('start_hand_failed');
    return publicReceipt(receipt, receipt.replayed === true ? 'replayed' : 'started');
  } catch {
    // Engine/context/RPC messages can contain private state. Return a fixed code.
    return fail('could_not_start_hand');
  }
}
