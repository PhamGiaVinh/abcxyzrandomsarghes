import type { AdminClient } from './dealNextHand.ts';
import { dealTournamentHand } from './dealTournamentHand.ts';
import { applyAction, actionFromRequest, classifyActionError, toWireLegalActions } from '../pokerEngine/index.ts';
import { actionToRow, deserializeAuthoritative, privateView, serializeAuthoritative } from '../pokerAdapter/index.ts';

export interface TournamentExpectation {
  tableId: string; entryId: string; entryEpoch: string; runtimeEpoch: string;
  tableEpoch: string; roundNo: string; leaseEpoch: string;
}
interface ActionFields {
  expectedActorId: string; handId: string; expectedStateVersion: number;
  seat: number; type: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
  amount?: string; idempotencyKey: string; tournament: TournamentExpectation;
}
export type TournamentIntent =
  | { op: 'tournament_start_hand'; expectedActorId: string; tableId: string; sessionId: string;
      runtimeEpoch: string; tableEpoch: string; leaseEpoch: string; requestId: string; expectedHandNo: string }
  | ({ op: 'tournament_submit_action' | 'get_tournament_action_receipt' } & ActionFields)
  | { op: 'tournament_legal_actions'; expectedActorId: string; handId: string; tournament: TournamentExpectation };
type Json = (data: unknown, status?: number) => Response;
type Log = (outcome: string, extra?: Record<string, unknown>) => void;

/** Actual Edge consumer: JWT identity is supplied by getUser, never by intent. */
export async function handleTournamentAction(
  admin: AdminClient, user: AdminClient, uid: string, body: TournamentIntent, json: Json, log: Log,
): Promise<Response> {
  const refuse = (code: string, http = 409) => {
    log(code, { http }); return json({ ok: false, code }, http);
  };
  if (body.expectedActorId !== uid) return refuse('actor_context_changed', 403);
  if (body.op === 'tournament_start_hand') {
    const result = await dealTournamentHand(admin, {
      tableId: body.tableId, actorId: uid, sessionId: body.sessionId,
      runtimeEpoch: body.runtimeEpoch, tableEpoch: body.tableEpoch, leaseEpoch: body.leaseEpoch,
    }, body.requestId, undefined, body.expectedHandNo);
    const http = result.status === 'failed' ? 409 : 200;
    log(result.status, { http, table_id: body.tableId });
    return json(result, http);
  }

  const readReceipt = async (intent: ActionFields) => {
    const { data, error } = await user.rpc('op_tournament_get_action_receipt_v1', {
      p_hand_id: intent.handId, p_expectation: intent.tournament, p_action: actionToRow(actionFromRequest(intent)),
      p_expected_state_version: intent.expectedStateVersion, p_request_key: intent.idempotencyKey,
    });
    if (error) return { kind: error.code === '42501' ? 'denied' : error.code === '22023' ? 'conflict' : 'unavailable' } as const;
    if (data?.status === 'missing') return { kind: 'missing' } as const;
    if (data?.status !== 'found' || data.receipt?.outcome !== 'ok' || data.receipt.hand_id !== intent.handId
      || data.receipt.state_version !== intent.expectedStateVersion + 1) return { kind: 'unavailable' } as const;
    return { kind: 'found', stateVersion: data.receipt.state_version as number } as const;
  };
  const receiptReply = (stored: Awaited<ReturnType<typeof readReceipt>>) => {
    if (stored.kind === 'found') {
      log('ok', { http: 200, hand_id: body.handId });
      return json({ ok: true, handId: body.handId, stateVersion: stored.stateVersion, replayed: true }, 200);
    }
    return refuse(stored.kind === 'denied' ? 'not_allowed' : stored.kind === 'conflict' ? 'intent_conflict'
      : stored.kind === 'missing' ? 'receipt_not_found' : 'receipt_unavailable',
    stored.kind === 'denied' ? 403 : stored.kind === 'conflict' ? 409 : stored.kind === 'missing' ? 200 : 503);
  };
  if (body.op === 'get_tournament_action_receipt') return receiptReply(await readReceipt(body));
  if (body.op === 'tournament_submit_action') {
    const stored = await readReceipt(body);
    if (stored.kind !== 'missing') return receiptReply(stored);
  }
  const { data: context, error } = await admin.rpc('op_tournament_action_context_v1', {
    p_player_id: uid, p_hand_id: body.handId, p_expectation: body.tournament,
  });
  if (error || context?.outcome !== 'ok') return refuse('context_unavailable', error?.code === '42501' ? 403 : 409);
  let state;
  try { state = deserializeAuthoritative(context.state, context.live_deck ?? [], context.holes ?? []); }
  catch { return refuse('state_unavailable', 503); }
  const seat = state.seats.find(value => value.playerId === uid);
  if (!seat) return refuse('not_allowed', 403);
  if (body.op === 'tournament_legal_actions') {
    log('ok', { http: 200, hand_id: body.handId });
    return json({ ok: true, handId: body.handId, stateVersion: context.state_version,
      mySeat: seat.seat, legal: toWireLegalActions(state, seat.seat) }, 200);
  }
  if (seat.seat !== body.seat) return refuse('not_allowed', 403);
  if (context.state_version !== body.expectedStateVersion) {
    const raced = await readReceipt(body);
    return raced.kind === 'missing' ? refuse('stale_state') : receiptReply(raced);
  }
  let action;
  try { action = actionFromRequest(body); } catch { return refuse('bad_request', 400); }
  const result = applyAction(state, action);
  if (result.error) return refuse(classifyActionError(result.error));
  const wire = serializeAuthoritative(result.state);
  const { data: committed, error: commitError } = await admin.rpc('op_tournament_submit_action_v1', {
    p_authority: context.authority, p_hand_id: body.handId, p_actor_user_id: uid,
    p_action: actionToRow(action), p_new_state: wire.stateJson, p_board_future: wire.liveDeck,
    p_events: result.events, p_expected_state_version: body.expectedStateVersion, p_idempotency_key: body.idempotencyKey,
  });
  if (commitError || committed?.outcome !== 'ok') return refuse('submit_failed');
  const verified = await readReceipt(body);
  if (verified.kind !== 'found') return receiptReply(verified.kind === 'missing' ? { kind: 'unavailable' } : verified);
  log('ok', { http: 200, hand_id: body.handId });
  return json({ ok: true, handId: body.handId, stateVersion: verified.stateVersion,
    view: privateView(result.state, seat.seat) }, 200);
}
