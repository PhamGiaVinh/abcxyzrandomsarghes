import { describe, expect, it, vi } from 'vitest';
import { makeDeck } from '@engine/index.ts';
import { deserializeAuthoritative } from '../../supabase/functions/_shared/pokerAdapter/serialize.ts';
import { dealTournamentHand } from '../../supabase/functions/_shared/pokerRuntime/dealTournamentHand.ts';
import type { TournamentStartContext } from '../../supabase/functions/_shared/pokerRuntime/tournamentHand.ts';
import type { AdminClient } from '../../supabase/functions/_shared/pokerRuntime/dealNextHand.ts';

const authority = { tableId: 'table', actorId: 'floor', sessionId: 'session', runtimeEpoch: '2', tableEpoch: '3', leaseEpoch: '4' };
const level = { level: 1, smallBlind: '50', bigBlind: '100', ante: '100', durationSeconds: 1200, isBreak: false };
const context: TournamentStartContext = {
  status: 'ready', expectedHandNo: '2', authority: { ...authority, roundNo: '2' }, level,
  rules: { version: 'online-tournament-rules-v1', engineVersion: 'ge-1.7', buttonPolicy: 'dead-button-v1', anteMode: 'big-blind', shortStackPriority: 'blinds_first', maxSeats: 9, levels: [level] },
  seats: [1, 2, 3, 7].map(seat => ({ entryId: `e${seat}`, playerId: `p${seat}`, entryEpoch: '1', seat, stack: '1000' })),
  previousHand: { handNo: '1', buttonSeat: 3, sbSeat: 3, bbSeat: 7, dealtSeats: [3, 7] },
  confirmedPlacement: { decisionId: 'decision', handNo: '2', roundNo: '2', runtimeEpoch: '2', tableEpoch: '3', buttonSeat: 3, sbPosition: 7, sbSeat: 7, bbSeat: 1, deadButton: false, deadSb: false },
};
const admin = (rpc: AdminClient['rpc']) => ({ rpc, from: vi.fn(() => { throw new Error('No generic table/seat queries'); }) }) as AdminClient;

describe('controlled shared manual/automatic deal', () => {
  it('passes the click-time target to the service-only admission contract before dealing', async () => {
    const rpc=vi.fn(async()=>({data:{status:'waiting',reason:'clock_not_running'},error:null})),deck=vi.fn(makeDeck);
    expect(await dealTournamentHand(admin(rpc),authority,'request',deck,'2')).toMatchObject({status:'waiting'});
    expect(rpc.mock.calls[0]).toEqual(['op_tournament_prepare_tick_v2',{p_authority:authority,p_request_id:'request',p_expected_hand_no:'2'}]);
    expect(deck).not.toHaveBeenCalled();
  });
  it('uses confirmed frozen positions and persists only through the controlled start', async () => {
    let captured: Record<string, unknown> | undefined;
    const rpc = vi.fn(async (name: string, params?: Record<string, unknown>) => {
      if (name === 'op_tournament_prepare_tick_v1') return { data: structuredClone(context), error: null };
      expect(name).toBe('op_tournament_start_hand_v1'); captured = params;
      return { data: { status: 'started', handId: 'saved', handNo: '2', roundNo: '2', deck: ['secret'] }, error: null };
    });
    const result = await dealTournamentHand(admin(rpc), authority, 'request', makeDeck);
    expect(result).toEqual({ status: 'started', tableId: 'table', handId: 'saved', handNo: '2', roundNo: '2' });
    expect(rpc.mock.calls[0]).toEqual(['op_tournament_prepare_tick_v1', { p_authority: authority, p_request_id: 'request' }]);
    expect(captured).toMatchObject({ p_authority: context.authority, p_request_id: 'request' });
    const state = deserializeAuthoritative(captured!.p_state as never, captured!.p_board_future as never, captured!.p_holes as never);
    expect(state.config.blindPlacement).toEqual({ buttonSeat: 3, sbSeat: 7, bbSeat: 1, deadButton: false, deadSb: false });
    expect(state.config.bigBlindAnte?.seat).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(/deck|holes|state|cards|secret/);
  });

  it.each(['blind_placement_required', 'clock_not_running', 'arrival_not_confirmed', 'result_required'])('waits without shuffling or writing for %s', async reason => {
    const rpc = vi.fn(async () => ({ data: { status: 'waiting', reason, holes: ['secret'] }, error: null }));
    const deck = vi.fn(makeDeck);
    expect(await dealTournamentHand(admin(rpc), authority, 'request', deck)).toEqual({ status: 'waiting', tableId: 'table', reason });
    expect(deck).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('recovers the original start without creating a second hand or shuffling', async () => {
    const rpc = vi.fn(async () => ({ data: { status: 'replayed', receipt: { status: 'started', handId: 'original', handNo: '2', roundNo: '2', deck: ['secret'] } }, error: null }));
    const deck = vi.fn(makeDeck);
    expect(await dealTournamentHand(admin(rpc), authority, 'request', deck)).toEqual({ status: 'replayed', tableId: 'table', handId: 'original', handNo: '2', roundNo: '2' });
    expect(deck).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('recovers a different-key already-started attempt against its original hand without shuffling', async () => {
    const rpc = vi.fn(async () => ({ data: { status: 'replayed', receipt: {
      status: 'already_started', handId: 'original', handNo: '9', roundNo: '9', holes: ['secret'],
    } }, error: null }));
    const deck = vi.fn(makeDeck);
    expect(await dealTournamentHand(admin(rpc), authority, 'alias-request', deck)).toEqual({
      status: 'replayed', tableId: 'table', handId: 'original', handNo: '9', roundNo: '9',
    });
    expect(deck).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('refuses context for a different authority before shuffling or persisting', async () => {
    const rpc = vi.fn(async () => ({ data: { ...context, authority: { ...context.authority, sessionId: 'other' } }, error: null }));
    const deck = vi.fn(makeDeck);
    expect(await dealTournamentHand(admin(rpc), authority, 'request', deck)).toMatchObject({ status: 'failed', reason: 'context_invalid' });
    expect(deck).not.toHaveBeenCalled(); expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('sanitizes a failed persistence response instead of returning private engine input', async () => {
    const rpc = vi.fn(async (name: string) => name === 'op_tournament_prepare_tick_v1'
      ? { data: structuredClone(context), error: null }
      : { data: null, error: { message: 'deck/holes secret' } });
    const result = await dealTournamentHand(admin(rpc), authority, 'request', makeDeck);
    expect(result).toEqual({ status: 'failed', tableId: 'table', reason: 'start_hand_failed' });
  });
});
