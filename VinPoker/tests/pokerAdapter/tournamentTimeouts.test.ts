import { describe, expect, it, vi } from 'vitest';
import { freshHand } from '../pokerEngine/fixtures.ts';
import { applyAction } from '@engine/index.ts';
import { serializeAuthoritative } from '../../supabase/functions/_shared/pokerAdapter/serialize.ts';
import { sweepTournamentTimeouts, timeoutScope } from '../../supabase/functions/_shared/pokerRuntime/tournamentTimeouts.ts';
import type { AdminClient } from '../../supabase/functions/_shared/pokerRuntime/dealNextHand.ts';

const authority = { tableId: 't1', actorId: 'floor', sessionId: 'session', runtimeEpoch: '1', tableEpoch: '1',
  leaseEpoch: '2', roundNo: '3', entryId: 'entry', entryEpoch: '1' };
function client(context: Record<string, unknown>, commit = { outcome: 'ok' }, jobs: unknown = [{ handId: 'h1', expectedStateVersion: 4 }]) {
  const rpc = vi.fn(async (name: string) => ({ data: name === 'op_tournament_timeout_jobs_v1' ? { jobs }
    : name === 'op_tournament_timeout_context_v1' ? context : commit, error: null }));
  return { rpc, admin: { rpc, from: () => { throw Error('Generic writer forbidden'); } } as AdminClient };
}
function ready(free = false) {
  const initial = freshHand([1000n, 1000n]);
  const hand = free ? applyAction(initial, { type: 'call', seat: initial.toAct! }).state : initial;
  const split = serializeAuthoritative(hand);
  return { outcome: 'ok', authority, state: split.stateJson, live_deck: split.liveDeck, holes: split.holes,
    state_version: 4, actorUserId: hand.seats.find(s => s.seat === hand.toAct)!.playerId };
}

describe('controlled tournament timeout engine consumer', () => {
  it.each([[false, 'fold'], [true, 'check']] as const)('uses forced %s policy and only the controlled writer', async (free, type) => {
    const context = ready(free), { admin, rpc } = client(context);
    expect(await sweepTournamentTimeouts(admin)).toEqual({ outcome: 'ok', expired: 1, forced: 1, raceLost: 0, skipped: 0 });
    expect(rpc.mock.calls.map(call => call[0])).toEqual(['op_tournament_timeout_jobs_v1', 'op_tournament_timeout_context_v1', 'op_tournament_timeout_commit_v1']);
    const commit = rpc.mock.calls[2] as unknown as [string, Record<string, unknown>];
    expect(commit[1]).toMatchObject({ p_authority: authority, p_hand_id: 'h1', p_actor_user_id: context.actorUserId,
      p_expected_state_version: 4, p_action: { type, seat: context.state.toAct } });
    expect(commit[1]).not.toHaveProperty('p_idempotency_key');
  });

  it.each(['waiting', 'not_due', 'race_lost'])('does not commit when the server returns %s', async outcome => {
    const { admin, rpc } = client({ outcome });
    const result = await sweepTournamentTimeouts(admin);
    expect(result.forced).toBe(0); expect(result.raceLost).toBe(outcome === 'race_lost' ? 1 : 0);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('counts a player winning the commit race without pretending a timeout happened', async () => {
    const { admin } = client(ready(), { outcome: 'race_lost' });
    expect(await sweepTournamentTimeouts(admin)).toEqual({ outcome: 'ok', expired: 1, forced: 0, raceLost: 1, skipped: 0 });
  });

  it('refuses a stale context or different to-act owner before applying an action', async () => {
    for (const invalid of [{ ...ready(), actorUserId: 'foreign' }, { ...ready(), state_version: 5 }]) {
      const { admin, rpc } = client(invalid);
      expect((await sweepTournamentTimeouts(admin)).forced).toBe(0); expect(rpc).toHaveBeenCalledTimes(2);
    }
  });

  it('fails closed on malformed jobs and returns no private state', async () => {
    const { admin, rpc } = client(ready(), { outcome: 'ok' }, 'secret deck');
    const result = await sweepTournamentTimeouts(admin);
    expect(result.outcome).toBe('sweep_failed'); expect(rpc).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toMatch(/secret|deck|holes|cards|authority/);
  });
});
describe('cron timeout scope', () => {
  it('preserves the existing empty cron request and isolates explicit tournament jobs', () => {
    expect(timeoutScope('{}')).toBe('cash');
    expect(timeoutScope('')).toBe('cash');
    expect(timeoutScope('{"onlyTournament":true}')).toBe('tournament');
  });
  it('never falls back to a cash sweep on ambiguous input', () => {
    for (const body of ['{', 'null', '[]', '{"onlyTournament":"true"}', '{"onlyTournament":true,"other":1}']) {
      expect(timeoutScope(body)).toBe('invalid');
    }
  });
});
