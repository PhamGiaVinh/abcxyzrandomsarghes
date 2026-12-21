import { describe, expect, it } from 'vitest';
import { applyAction, checkInvariants, createHand, forcedTimeoutAction, legalActions, makeDeck, replayHand, shuffle, toWirePublicState } from '@engine/index.ts';
import type { HandConfig, HandState } from '@engine/index.ts';
import { deserializeAuthoritative, serializeAuthoritative } from '../../supabase/functions/_shared/pokerAdapter/serialize.ts';
import { mulberry32, play, riggedDeck, si, totalChips } from './fixtures.ts';

const config = (priority = 'blinds_first', amount = 100n) => ({
  handId: 'ante-hand', tableId: 'ante-table', handNo: 1, buttonSeat: 1, sb: 50n, bb: 100n,
  bigBlindAnte: { amount, priority },
}) as Omit<HandConfig, 'schemaVersion'>;
const start = (stacks = [1000n, 1000n, 1000n], priority = 'blinds_first') =>
  createHand(config(priority), makeDeck(), si(stacks));
const ante = (s: HandState, seat: number) =>
  (s.seats.find(x => x.seat === seat) as typeof s.seats[number] & { anteCommitted?: bigint }).anteCommitted;

describe('locked big-blind ante accounting', () => {
  it('charges only the resolved BB, as dead money, without increasing the call', () => {
    const { state, events } = start();
    expect(state.seats.map(s => s.stack)).toEqual([1000n, 950n, 800n]);
    expect(ante(state, 3)).toBe(100n);
    expect(state.seats[2].committed).toBe(100n);
    expect(state.pot).toBe(250n);
    expect(state.currentBet).toBe(100n);
    expect(state.config.schemaVersion).toBe(2);
    expect(events.find(e => e.type === 'ante_posted')).toEqual({
      type: 'ante_posted', payload: { seat: 3, amount: '100', priority: 'blinds_first' },
    });
    expect(checkInvariants(state, 3000n)).toEqual([]);
  });

  it.each([
    ['blinds_first', 100n, 50n], ['ante_first', 50n, 100n],
  ])('honors %s for a BB short of blind plus ante', (priority, blind, paidAnte) => {
    const { state } = start([1000n, 1000n, 150n], priority);
    expect(state.seats[2].committed).toBe(blind);
    expect(ante(state, 3)).toBe(paidAnte);
    expect(state.seats[2].totalCommitted).toBe(150n);
    expect(state.seats[2].holeCards).toHaveLength(2);
    expect(checkInvariants(state, 2150n)).toEqual([]);
  });

  it.each(['blinds_first', 'ante_first'])('records the actual %s payment order', priority => {
    const { events } = start(undefined, priority);
    const anteIndex = events.findIndex(e => e.type === 'ante_posted');
    const blindIndex = events.findIndex(e => e.type === 'blinds_posted');
    expect(anteIndex < blindIndex).toBe(priority === 'ante_first');
  });

  it('keeps the full ante heads-up and never refunds it as an unmatched wager', () => {
    const { state } = start([1000n, 1000n]);
    const end = play(state, [{ seat: 1, type: 'raise', amount: 300n }, { seat: 2, type: 'fold' }]).state;
    expect(end.result?.refund).toEqual({ seat: 1, amount: 200n });
    expect(end.result?.potTotal).toBe(300n);
    expect(end.seats.map(s => s.stack)).toEqual([1200n, 800n]);
    expect(ante(end, 2)).toBe(100n);
    expect(checkInvariants(end, 2000n)).toEqual([]);
  });

  it('allows an ante-only BB to win dead money but none of the live side pot', () => {
    const deck = riggedDeck({ button: 1,
      holeBySeat: { 1: ['Kh', 'Kd'], 2: ['Qh', 'Qd'], 3: ['As', 'Ad'] },
      board: ['2s', '3h', '4d', '8c', '9s'],
    });
    const initial = createHand(config('ante_first'), deck, si([1000n, 1000n, 60n])).state;
    const end = play(initial, [{ seat: 1, type: 'allin' }, { seat: 2, type: 'allin' }]).state;
    expect(end.result?.payouts).toEqual({ 1: 2000n, 3: 60n });
    expect(end.result?.refund).toBeUndefined();
    expect(end.seats.map(s => s.stack)).toEqual([2000n, 0n, 60n]);
    expect(checkInvariants(end, 2060n)).toEqual([]);
  });

  it('runs out two all-ins from forced payments with a separate dead ante pot', () => {
    const { state } = start([50n, 60n], 'ante_first');
    expect(state.status).toBe('complete');
    expect(state.result?.refund).toEqual({ seat: 1, amount: 50n });
    expect(state.result?.potTotal).toBe(60n);
    expect(totalChips(state)).toBe(110n);
    expect(checkInvariants(state, 110n)).toEqual([]);
  });

  it('never refunds a folded small blind when the only survivor paid ante only', () => {
    const initial = start([1000n, 60n], 'ante_first').state;
    const end = play(initial, [{ seat: 1, type: 'fold' }]).state;
    expect(end.result?.refund).toBeUndefined();
    expect(end.result?.potTotal).toBe(110n);
    expect(end.seats.map(s => s.stack)).toEqual([950n, 110n]);
    expect(checkInvariants(end, 1060n)).toEqual([]);
  });

  it('charges the live BB when the tournament small blind is dead', () => {
    const c = { ...config(), blindPlacement: { buttonSeat: 2, sbSeat: null, bbSeat: 4, deadButton: true, deadSb: true } };
    const { state } = createHand(c, makeDeck(), [{ seat: 1, playerId: 'u1', stack: 1000n }, { seat: 4, playerId: 'u4', stack: 1000n }]);
    expect(state.seats.map(s => s.stack)).toEqual([1000n, 800n]);
    expect(ante(state, 4)).toBe(100n);
    expect(checkInvariants(state, 2000n)).toEqual([]);
  });

  it('round trips dead contributions and frozen policy without exposing private cards', () => {
    const { state } = start();
    const split = serializeAuthoritative(state);
    const wire = JSON.parse(JSON.stringify(split.stateJson));
    expect(wire.config.bigBlindAnte).toEqual({ amount: '100', priority: 'blinds_first', seat: 3 });
    expect(wire.seats[2].anteCommitted).toBe('100');
    expect(JSON.stringify(wire)).not.toMatch(/holeCards|liveDeck|"deck"/);
    expect(deserializeAuthoritative(wire, split.liveDeck, split.holes)).toEqual(state);
    const original = JSON.stringify(toWirePublicState(state));
    const next = applyAction(state, { seat: 1, type: 'call' }).state;
    (next.config as HandConfig & { bigBlindAnte: { amount: bigint } }).bigBlindAnte.amount = 200n;
    expect(JSON.stringify(toWirePublicState(state))).toBe(original);
    wire.seats[2].anteCommitted = '201';
    expect(() => deserializeAuthoritative(wire, split.liveDeck, split.holes)).toThrow(/ante/i);
  });

  it.each(['invalid', ''])('refuses an unrecognized short-stack priority (%s)', priority => {
    expect(() => start(undefined, priority)).toThrow(/ante/i);
  });
  it.each([-1n, 0n])('refuses nonpositive ante %s', amount => {
    expect(() => createHand(config('blinds_first', amount), makeDeck(), si([1000n, 1000n]))).toThrow(/ante/i);
  });

  it('rejects corrupted paid ante even if pot conservation was preserved', () => {
    const split = serializeAuthoritative(start().state);
    const wire = JSON.parse(JSON.stringify(split.stateJson));
    wire.seats[2].anteCommitted = '99';
    expect(() => deserializeAuthoritative(wire, split.liveDeck, split.holes)).toThrow(/ante/i);
  });

  it('replays the locked ante policy and a timeout exactly', () => {
    const deck = makeDeck(), seats = si([1000n, 1000n]);
    const first = createHand(config('ante_first'), deck, seats);
    const action = forcedTimeoutAction(first.state, first.state.toAct!);
    const end = applyAction(first.state, action);
    const replay = replayHand({ config: config('ante_first'), deck, seats, actions: [action] });
    expect(replay.state).toEqual(end.state);
    expect(replay.events).toEqual([...first.events, ...end.events]);
    expect(checkInvariants(end.state, 2000n)).toEqual([]);
  });

  it('preserves conservation and resumability across 320 short-stack action lines', () => {
    let showdowns = 0, folded = 0, multiplePots = 0, anteOnly = 0;
    for (let seed = 1; seed <= 320; seed++) {
      const rng = mulberry32(seed);
      const n = 2 + seed % 8;
      const stacks = Array.from({ length: n }, () => BigInt(1 + Math.floor(rng() * 2400)));
      // Force coverage of ante-only and partial-blind payments, plus both policies.
      if (seed % 4 === 0) stacks[n === 2 ? 1 : 2] = BigInt(1 + seed % 90);
      let state = createHand(config(seed % 2 ? 'blinds_first' : 'ante_first'), shuffle(makeDeck(), rng), si(stacks)).state;
      const total = stacks.reduce((a, x) => a + x, 0n);
      if (state.seats.some(s => s.totalCommitted > 0n && s.totalCommitted === ante(state, s.seat))) anteOnly++;
      let steps = 0;
      while (true) {
        expect(checkInvariants(state, total), `seed ${seed} step ${steps}`).toEqual([]);
        const split = serializeAuthoritative(state);
        expect(deserializeAuthoritative(JSON.parse(JSON.stringify(split.stateJson)), split.liveDeck, split.holes)).toEqual(state);
        if (state.status === 'complete') break;
        expect(steps++).toBeLessThan(100);
        const seat = state.toAct!;
        const legal = legalActions(state, seat).types;
        const type = (seed % 5 === 0 || rng() < 0.2) && legal.includes('fold') ? 'fold' :
          legal.includes('allin') ? 'allin' : legal.includes('call') ? 'call' : 'check';
        const next = applyAction(state, { seat, type });
        expect(next.error).toBeUndefined();
        state = next.state;
      }
      expect(totalChips(state)).toBe(total);
      if (state.result?.endedBy === 'showdown') showdowns++;
      if (state.result?.endedBy === 'fold') folded++;
      if ((state.result?.potAwards.length ?? 0) > 1) multiplePots++;
    }
    expect(showdowns).toBeGreaterThan(100);
    expect(folded).toBeGreaterThan(0);
    expect(multiplePots).toBeGreaterThan(50);
    expect(anteOnly).toBeGreaterThan(20);
  });
});
