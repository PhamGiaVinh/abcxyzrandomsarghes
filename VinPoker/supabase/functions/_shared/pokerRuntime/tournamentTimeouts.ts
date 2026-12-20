import type { AdminClient } from './dealNextHand.ts';
import { applyAction, forcedTimeoutAction } from '../pokerEngine/index.ts';
import { actionToRow, deserializeAuthoritative, serializeAuthoritative } from '../pokerAdapter/index.ts';

export interface TournamentTimeoutResult {
  outcome: 'ok' | 'sweep_failed';
  expired: number;
  forced: number;
  raceLost: number;
  skipped: number;
}

/** Cron-only engine consumer. Deadline, authority and nonce are verified in DB. */
export async function sweepTournamentTimeouts(admin: AdminClient, limit = 50): Promise<TournamentTimeoutResult> {
  const result: TournamentTimeoutResult = { outcome: 'ok', expired: 0, forced: 0, raceLost: 0, skipped: 0 };
  const cap = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 200) : 50;
  const { data: due, error } = await admin.rpc('op_tournament_timeout_jobs_v1', { p_limit: cap });
  if (error || !Array.isArray(due?.jobs)) return { ...result, outcome: 'sweep_failed' };
  const jobs = due.jobs.slice(0, cap);
  result.expired = jobs.length;
  for (const job of jobs) {
    try {
      if (typeof job?.handId !== 'string' || !Number.isInteger(job.expectedStateVersion) || job.expectedStateVersion < 0) {
        result.skipped++; continue;
      }
      const { data: context, error: contextError } = await admin.rpc('op_tournament_timeout_context_v1', {
        p_hand_id: job.handId, p_expected_state_version: job.expectedStateVersion,
      });
      if (!contextError && context?.outcome === 'race_lost') { result.raceLost++; continue; }
      if (contextError || context?.outcome !== 'ok' || context.state_version !== job.expectedStateVersion) {
        result.skipped++; continue;
      }
      const state = deserializeAuthoritative(context.state, context.live_deck ?? [], context.holes ?? []);
      const seat = state.seats.find(value => value.seat === state.toAct);
      if (state.config.handId !== job.handId || state.status !== 'betting' || !seat || seat.status !== 'active'
        || seat.playerId !== context.actorUserId) { result.skipped++; continue; }
      const action = forcedTimeoutAction(state, seat.seat);
      const applied = applyAction(state, action);
      if (applied.error) { result.skipped++; continue; }
      const wire = serializeAuthoritative(applied.state);
      const { data: committed, error: commitError } = await admin.rpc('op_tournament_timeout_commit_v1', {
        p_authority: context.authority, p_hand_id: job.handId, p_actor_user_id: seat.playerId,
        p_action: actionToRow(action), p_new_state: wire.stateJson, p_board_future: wire.liveDeck,
        p_events: applied.events, p_expected_state_version: job.expectedStateVersion,
      });
      if (!commitError && committed?.outcome === 'ok') result.forced++;
      else if (!commitError && committed?.outcome === 'race_lost') result.raceLost++;
      else result.skipped++;
    } catch {
      // Private context and engine errors must never enter sweep telemetry.
      result.skipped++;
    }
  }
  return result;
}
/** Existing cron sends {}. A malformed tournament request must never reach the cash writer. */
export function timeoutScope(raw: string): 'cash' | 'tournament' | 'invalid' {
  if (!raw.trim()) return 'cash';
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return 'invalid';
    const keys = Object.keys(body);
    if (!keys.length) return 'cash';
    if (keys.length === 1 && body.onlyTournament === true) return 'tournament';
  } catch { /* reject malformed requests */ }
  return 'invalid';
}
