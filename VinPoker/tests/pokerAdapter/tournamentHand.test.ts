import { describe, expect, it } from 'vitest';
import { makeDeck, checkInvariants } from '@engine/index.ts';
import { buildTournamentHand, type TournamentStartContext } from '../../supabase/functions/_shared/pokerRuntime/tournamentHand.ts';

function context(): TournamentStartContext {
  const level = { level: 1, smallBlind: '50', bigBlind: '100', ante: '100', durationSeconds: 1200, isBreak: false };
  return {
    status: 'ready', expectedHandNo: '1',
    authority: { tableId: 'table', actorId: 'td', sessionId: 'session', runtimeEpoch: '2', tableEpoch: '1', leaseEpoch: '1', roundNo: '1' },
    rules: { version: 'online-tournament-rules-v1', engineVersion: 'ge-1.7', buttonPolicy: 'dead-button-v1', anteMode: 'big-blind', shortStackPriority: 'blinds_first', maxSeats: 9, levels: [level] },
    level, seats: [
      { entryId: 'e1', entryEpoch: '1', playerId: 'p1', seat: 1, stack: '1000' },
      { entryId: 'e2', entryEpoch: '1', playerId: 'p2', seat: 2, stack: '150' },
    ], previousHand: null,
  };
}

describe('shared authoritative tournament hand builder', () => {
  it('uses frozen round blinds/ante, including a short BB, without mutating the context', () => {
    const input = context(), before = structuredClone(input);
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.state.seats.map(s => s.stack)).toEqual([950n, 0n]);
    expect(built.state.seats[1].anteCommitted).toBe(50n);
    expect(built.state.currentBet).toBe(100n);
    expect(built.state.pot).toBe(200n);
    expect(built.state.config.schemaVersion).toBe(2);
    expect(checkInvariants(built.state, 1150n)).toEqual([]);
    expect(input).toEqual(before);
  });

  it('keeps the round level when the display clock has advanced', () => {
    const input = context();
    input.rules.levels.push({ ...input.level, level: 2, smallBlind: '100', bigBlind: '200', ante: '200' });
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.state.config.bb).toBe(100n);
  });

  it('preserves blind lineage on the transition to heads-up', () => {
    const input = context(); input.expectedHandNo = '2';
    input.previousHand = { handNo: '1', buttonSeat: 3, sbSeat: 1, bbSeat: 2, dealtSeats: [1, 2, 3] };
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.state.buttonSeat).toBe(2);
    expect(built.state.config.blindPlacement?.bbSeat).toBe(1);
    expect(built.state.config.bigBlindAnte?.seat).toBe(1);
  });

  it('uses prior blind positions across empty physical seats', () => {
    const input = context(); input.rules.maxSeats = 6; input.expectedHandNo = '2';
    input.seats = [1, 4, 6].map(seat => ({ entryId: `e${seat}`, entryEpoch: '1', playerId: `p${seat}`, seat, stack: '1000' }));
    input.previousHand = { handNo: '1', buttonSeat: 1, sbSeat: 2, bbSeat: 4, dealtSeats: [1, 2, 4, 6] };
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.state.config.blindPlacement).toEqual({ buttonSeat: 2, sbSeat: 4, bbSeat: 6, deadButton: true, deadSb: false });
  });

  it('refuses changed frozen levels and incomplete blind lineage', () => {
    const changed = context(); changed.level = { ...changed.level, bigBlind: '200' };
    expect(() => buildTournamentHand(changed, 'hand', makeDeck())).toThrow(/level/i);
    const missing = context(); missing.expectedHandNo = '2';
    expect(() => buildTournamentHand(missing, 'hand', makeDeck())).toThrow(/lineage/i);
    const busted = context(); busted.expectedHandNo = '2';
    busted.previousHand = { handNo: '1', buttonSeat: 1, sbSeat: 2, bbSeat: 3, dealtSeats: [1, 2, 3] };
    expect(() => buildTournamentHand(busted, 'hand', makeDeck())).toThrow(/lineage/i);
  });

  it('refuses waiting status, duplicate seats, unsafe hand numbers and mismatched engine versions', () => {
    const waiting = context(); waiting.status = 'waiting';
    expect(() => buildTournamentHand(waiting, 'hand', makeDeck())).toThrow(/ready/i);
    const duplicated = context(); duplicated.seats[1].seat = 1;
    expect(() => buildTournamentHand(duplicated, 'hand', makeDeck())).toThrow(/seat/i);
    const unsafe = context(); unsafe.expectedHandNo = '9007199254740992';
    expect(() => buildTournamentHand(unsafe, 'hand', makeDeck())).toThrow(/hand/i);
    const old = context(); old.rules.engineVersion = 'ge-1.6';
    expect(() => buildTournamentHand(old, 'hand', makeDeck())).toThrow(/engine/i);
  });

  it('uses explicit prior dead-SB position and refuses to infer it from adjacent seats', () => {
    const input = context(); input.expectedHandNo = '3';
    input.seats = [1, 2, 4, 8, 9].map(seat => ({ entryId: `e${seat}`, entryEpoch: '1', playerId: `p${seat}`, seat, stack: '1000' }));
    input.previousHand = { handNo: '2', buttonSeat: 4, sbSeat: null, bbSeat: 8, dealtSeats: [1, 2, 4, 8, 9] };
    expect(() => buildTournamentHand(input, 'hand', makeDeck())).toThrow(/lineage/i);
    input.previousHand.sbPosition = 6;
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.state.config.blindPlacement).toEqual({ buttonSeat: 6, sbSeat: 8, bbSeat: 9, deadButton: true, deadSb: false });
    expect(checkInvariants(built.state, 5000n)).toEqual([]);
  });

  it('retains schema one for a zero-ante level and preserves the injected deck', () => {
    const input = context(); input.level.ante = '0';
    const deck = makeDeck(), before = [...deck];
    const built = buildTournamentHand(input, 'hand', deck);
    expect(built.state.config.schemaVersion).toBe(1);
    expect(built.state.config.bigBlindAnte).toBeUndefined();
    expect(deck).toEqual(before);
    expect(checkInvariants(built.state, 1150n)).toEqual([]);
  });

  it('records the actual initial SB position across empty seat numbers', () => {
    const input = context();
    input.seats = [1, 4, 6, 8].map(seat => ({ entryId: `e${seat}`, entryEpoch: '1', playerId: `p${seat}`, seat, stack: '1000' }));
    const built = buildTournamentHand(input, 'hand', makeDeck());
    expect(built.events.find(e => e.type === 'blinds_posted')?.payload).toMatchObject({ sbSeat: 4, sbPosition: 4, bbSeat: 6 });
  });

  it('records a dead SB position so the following hand can use its real lineage', () => {
    const input = context(); input.expectedHandNo = '2';
    input.seats = [1, 4, 8, 9].map(seat => ({ entryId: `e${seat}`, entryEpoch: '1', playerId: `p${seat}`, seat, stack: '1000' }));
    input.previousHand = { handNo: '1', buttonSeat: 1, sbSeat: 4, bbSeat: 6, dealtSeats: [1, 4, 6, 8, 9] };
    const second = buildTournamentHand(input, 'hand2', makeDeck());
    const event = second.events.find(e => e.type === 'blinds_posted');
    expect(event?.payload).toMatchObject({ sbSeat: null, sbPosition: 6, bbSeat: 8 });
    input.expectedHandNo = '3';
    input.previousHand = { handNo: '2', buttonSeat: 4, sbSeat: null, sbPosition: Number(event?.payload.sbPosition), bbSeat: 8, dealtSeats: [1, 4, 8, 9] };
    const third = buildTournamentHand(input, 'hand3', makeDeck());
    expect(third.state.config.blindPlacement).toEqual({ buttonSeat: 6, sbSeat: 8, bbSeat: 9, deadButton: true, deadSb: false });
    expect(checkInvariants(third.state, 4000n)).toEqual([]);
  });

  it('uses the server-confirmed positions for the exact merged pending hand', () => {
    const input = { ...context(), confirmedPlacement: {
      decisionId: '20050000-0000-4000-8000-000000000395', handNo: '2', roundNo: '2', runtimeEpoch: '2', tableEpoch: '3',
      buttonSeat: 3, sbPosition: 7, sbSeat: 7, bbSeat: 1, deadButton: false, deadSb: false,
    } };
    input.expectedHandNo = '2'; input.authority.roundNo = '2'; input.authority.tableEpoch = '3';
    input.seats = [1, 2, 3, 7].map(seat => ({ entryId: `e${seat}`, entryEpoch: '2', playerId: `p${seat}`, seat, stack: '1000' }));
    input.previousHand = { handNo: '1', buttonSeat: 3, sbSeat: 3, bbSeat: 7, dealtSeats: [3, 7] };
    const before = structuredClone(input), built = buildTournamentHand(input, 'merged', makeDeck());
    expect(built.state.config.blindPlacement).toEqual({ buttonSeat: 3, sbSeat: 7, bbSeat: 1, deadButton: false, deadSb: false });
    expect(built.events.find(e => e.type === 'blinds_posted')?.payload).toMatchObject({ sbSeat: 7, sbPosition: 7, bbSeat: 1 });
    expect(checkInvariants(built.state, 4000n)).toEqual([]);
    expect(input).toEqual(before);
  });

  it('uses confirmed heads-up positions when the previous BB has left', () => {
    const input = { ...context(), confirmedPlacement: {
      decisionId: '20050000-0000-4000-8000-000000000395', handNo: '2', roundNo: '2', runtimeEpoch: '2', tableEpoch: '1',
      buttonSeat: 2, sbPosition: 2, sbSeat: 2, bbSeat: 1, deadButton: false, deadSb: false,
    } };
    input.expectedHandNo = '2'; input.authority.roundNo = '2';
    input.previousHand = { handNo: '1', buttonSeat: 1, sbSeat: 2, bbSeat: 3, dealtSeats: [1, 2, 3] };
    const built = buildTournamentHand(input, 'heads-up', makeDeck());
    expect(built.state.buttonSeat).toBe(2);
    expect(built.state.config.blindPlacement?.bbSeat).toBe(1);
    expect(built.events.find(e => e.type === 'blinds_posted')?.payload.sbPosition).toBe(2);
    expect(checkInvariants(built.state, 1150n)).toEqual([]);
  });

  it('honors a confirmed dead button across sparse occupied seats', () => {
    const input = { ...context(), confirmedPlacement: {
      decisionId: '20050000-0000-4000-8000-000000000395', handNo: '2', roundNo: '2', runtimeEpoch: '2', tableEpoch: '1',
      buttonSeat: 6, sbPosition: 8, sbSeat: 8, bbSeat: 9, deadButton: true, deadSb: false,
    } };
    input.expectedHandNo = '2'; input.authority.roundNo = '2';
    input.seats = [1, 4, 8, 9].map(seat => ({ entryId: `e${seat}`, entryEpoch: '1', playerId: `p${seat}`, seat, stack: '1000' }));
    input.previousHand = { handNo: '1', buttonSeat: 4, sbSeat: 4, bbSeat: 8, dealtSeats: [4, 8] };
    const built = buildTournamentHand(input, 'dead-button', makeDeck());
    expect(built.state.config.blindPlacement).toEqual({ buttonSeat: 6, sbSeat: 8, bbSeat: 9, deadButton: true, deadSb: false });
    expect(checkInvariants(built.state, 4000n)).toEqual([]);
  });

  it('refuses stale or malformed confirmation metadata instead of ignoring it', () => {
    const input = { ...context(), confirmedPlacement: {
      decisionId: '20050000-0000-4000-8000-000000000395', handNo: '2', roundNo: '2', runtimeEpoch: '2', tableEpoch: '1',
      buttonSeat: 2, sbPosition: 2, sbSeat: 2, bbSeat: 1, deadButton: false, deadSb: false,
    } };
    input.expectedHandNo = '2'; input.authority.roundNo = '2';
    input.previousHand = { handNo: '1', buttonSeat: 1, sbSeat: 1, bbSeat: 2, dealtSeats: [1, 2] };
    for (const change of [{ tableEpoch: '99' }, { roundNo: '1' }, { handNo: '3' }, { runtimeEpoch: '1' }, { decisionId: '' },
      { sbSeat: 9 }, { bbSeat: 2 }, { deadButton: true }, { sbPosition: 1 }]) {
      expect(() => buildTournamentHand({ ...input, confirmedPlacement: { ...input.confirmedPlacement, ...change } }, 'invalid', makeDeck())).toThrow(/confirmed/i);
    }
  });

  it('refuses a confirmation attached to the initial hand', () => {
    const input = { ...context(), confirmedPlacement: {
      decisionId: '20050000-0000-4000-8000-000000000395', handNo: '1', roundNo: '1', runtimeEpoch: '2', tableEpoch: '1',
      buttonSeat: 1, sbPosition: 1, sbSeat: 1, bbSeat: 2, deadButton: false, deadSb: false,
    } };
    expect(() => buildTournamentHand(input, 'initial', makeDeck())).toThrow(/confirmed/i);
  });
});
