import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleOptions, jsonResp } from "../_shared/cors.ts";
import {
  computeAuthoritativeSettlement,
  normalizeSettlementSourceRpcResult,
  type SettlementDbAction,
  type SettlementDbHand,
  type SettlementDbPlayer,
  type SettlementEdit,
} from "../_shared/trackerSettlement/compute.ts";
import {
  assertExpectedTargetEndingStacks,
  redactedTargetEndingStacks,
  type ExpectedTargetEndingStack,
} from "../_shared/trackerSettlement/expectedEndingStacks.ts";
import { canonicalJsonV1 } from "../_shared/trackerSettlement/outcomeV1.ts";

type Body = {
  mode?: unknown;
  tournament_id?: unknown;
  hand_id?: unknown;
  idempotency_key?: unknown;
  correction_reason?: unknown;
  expected_target_ending_stacks?: unknown;
  edit?: unknown;
  expected_source_revision?: unknown;
  expected_source_chain_hash?: unknown;
  expected_outcome_hash?: unknown;
  expected_request_hash?: unknown;
  expected_actor_id?: unknown;
};

type RecordValue = Record<string, unknown>;

const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
const isRecord = (value: unknown): value is RecordValue => typeof value === "object" && value !== null && !Array.isArray(value);
const isChip = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isEntry = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
const CARD = /^(?:[2-9TJQKA][cdhs])$/;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicFailure(
  req: Request,
  code: string,
  status = 409,
  draftStatus?: "INCOMPLETE" | "INVALID",
) {
  return jsonResp(req, {
    ok: false,
    code,
    ...(draftStatus ? { draft_status: draftStatus } : {}),
    message: "Hand correction was not accepted",
  }, status);
}

function parseCards(value: unknown, maximum: number): string[] | null {
  if (!Array.isArray(value) || value.length > maximum || !value.every((card) => typeof card === "string" && CARD.test(card))) {
    return null;
  }
  return [...value];
}

function parseEdit(value: unknown): SettlementEdit | null {
  if (!isRecord(value)) return null;
  const edit: SettlementEdit = {};
  let hasEdit = false;

  if ("communityCards" in value) {
    const cards = parseCards(value.communityCards, 5);
    if (!cards) return null;
    edit.communityCards = cards;
    hasEdit = true;
  }
  if ("holeCards" in value) {
    if (!Array.isArray(value.holeCards)) return null;
    const holes: NonNullable<SettlementEdit["holeCards"]> = [];
    for (const row of value.holeCards) {
      if (!isRecord(row)) return null;
      const cards = parseCards(row.hole_cards, 2);
      const playerId = text(row.player_id);
      if (!playerId || !cards || ("entry_number" in row && !isEntry(row.entry_number))) return null;
      holes.push({ player_id: playerId, entry_number: row.entry_number as number | undefined, hole_cards: cards });
    }
    edit.holeCards = holes;
    hasEdit = true;
  }
  if ("actions" in value) {
    if (!Array.isArray(value.actions)) return null;
    const actions: SettlementDbAction[] = [];
    for (const row of value.actions) {
      if (!isRecord(row)) return null;
      const playerId = text(row.player_id);
      const street = text(row.street);
      const actionType = text(row.action_type);
      if (!playerId || !street || !actionType || !isEntry(row.entry_number) || !isChip(row.action_amount) || !isEntry(row.action_order)) {
        return null;
      }
      actions.push({
        hand_id: "",
        player_id: playerId,
        entry_number: row.entry_number,
        street,
        action_type: actionType,
        action_amount: row.action_amount,
        action_order: row.action_order,
      });
    }
    edit.actions = actions;
    hasEdit = true;
  }
  return hasEdit ? edit : null;
}

function parseExpectedTargetEndingStacks(value: unknown): ExpectedTargetEndingStack[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ExpectedTargetEndingStack[] = [];
  for (const row of value) {
    if (!isRecord(row)) return null;
    const playerId = text(row.player_id);
    if (!playerId || !isEntry(row.entry_number) || !isChip(row.ending_stack)) return null;
    rows.push({ player_id: playerId, entry_number: row.entry_number, ending_stack: row.ending_stack });
  }
  return rows;
}

function computeFailureCode(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("edited_action_invalid:")) return "invalid_edited_action";
  if (message.startsWith("expected_target_stack_")) return message;
  if (message === "bust_state_change_requires_void") return message;
  if (message === "reentry_boundary") return message;
  if (message === "invalid_chain_state") return message;
  return "settlement_recompute_rejected";
}

function computeFailureDraftStatus(error: unknown): "INCOMPLETE" | "INVALID" {
  const message = error instanceof Error ? error.message : "";
  return message.includes("incomplete") || message.includes("not_terminal")
    ? "INCOMPLETE"
    : "INVALID";
}

function rpcFailureCode(error: { message?: string } | null): string {
  const allowed = new Set([
    "service_role_only",
    "idempotency_mismatch",
    "stale_source_revision",
    "stale_live_stack",
    "active_hand_blocks_resettle",
    "actor_not_authorized",
    "invalid_correction_reason",
    "invalid_target_hand",
    "outcome_hash_mismatch",
  ]);
  return error?.message && allowed.has(error.message) ? error.message : "hand_correction_commit_rejected";
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResp(req, { ok: false, message: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization) return jsonResp(req, { ok: false, message: "Unauthorized" }, 401);

  try {
    const body = await req.json() as Body;
    const mode = text(body.mode);
    const tournamentId = text(body.tournament_id);
    const handId = text(body.hand_id);
    const idempotencyKey = text(body.idempotency_key);
    const correctionReason = text(body.correction_reason);
    const edit = parseEdit(body.edit);
    const expectedEndingStacks = parseExpectedTargetEndingStacks(body.expected_target_ending_stacks);
    const receiptMode = mode === "receipt" || mode === "resolve";
    if ((mode !== "preview" && mode !== "commit" && !receiptMode) || !tournamentId || !handId
      || ((mode === "commit" || receiptMode) && (idempotencyKey.length < 12 || idempotencyKey.length > 255))
      || (!receiptMode && (correctionReason.length < 8 || correctionReason.length > 500 || !edit || !expectedEndingStacks))) {
      return publicFailure(req, "invalid_hand_correction_intent", 400);
    }
    if (receiptMode && (!text(body.expected_actor_id)
      || !Number.isSafeInteger(body.expected_source_revision) || Number(body.expected_source_revision) < 1
      || ![body.expected_source_chain_hash, body.expected_outcome_hash, body.expected_request_hash]
        .every(value => /^[0-9a-f]{64}$/.test(text(value))))) {
      return publicFailure(req, "invalid_receipt_intent", 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("hand_correction_runtime_not_configured");

    const user = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    let authentication: Awaited<ReturnType<typeof user.auth.getUser>>;
    try { authentication = await user.auth.getUser(); }
    catch { return publicFailure(req, "authentication_unavailable", 503); }
    if (authentication.error) {
      const unavailable = ![400, 401, 403, 422].includes(authentication.error.status ?? 0);
      return publicFailure(req, unavailable ? "authentication_unavailable" : "unauthorized", unavailable ? 503 : 401);
    }
    const authData = authentication.data;
    if (!authData?.user) return jsonResp(req, { ok: false, message: "Unauthorized" }, 401);
    if (body.expected_actor_id !== undefined && body.expected_actor_id !== authData.user.id) {
      return publicFailure(req, "actor_context_changed", 409);
    }
    async function tableAccess() {
      if (Deno.env.get("TRACKER_SESSION_CORRECTIONS") !== "true") return false;
      const { data, error } = await user.rpc("variance_history_access", { p_tournament: tournamentId, p_hand: handId });
      return !error && data === true;
    }
    if (receiptMode) {
      let sessionReceipt = false;
      if (body.expected_actor_id !== authData.user.id) return publicFailure(req, "actor_context_changed", 409);
      try {
        const { data, error } = await user.rpc("authorize_tournament_live_resettle", { p_tournament_id: tournamentId });
        if (error || typeof data !== "boolean") return publicFailure(req, "authorization_unavailable", 503);
        if (!data) {
          sessionReceipt = await tableAccess();
          if (!sessionReceipt) return publicFailure(req, "actor_not_authorized", 403);
        }
      } catch { return publicFailure(req, "authorization_unavailable", 503); }
      // A past receipt may outlive the latest-hand UAT scope. This read grants no
      // correction capability and does not claim that its proof is still current.
      const service = createClient(url, serviceKey);
      try {
        if (mode === "resolve") {
          const { data: resolution, error } = await service.rpc(sessionReceipt ? "variance_history_resolve" : "resolve_tracker_correction_intent_v1", {
            p_hand_id: handId, p_tournament_id: tournamentId, p_actor_user_id: authData.user.id, p_idempotency_key: idempotencyKey,
            p_expected_source_revision: body.expected_source_revision, p_expected_source_chain_hash: text(body.expected_source_chain_hash),
            p_expected_outcome_hash: text(body.expected_outcome_hash), p_expected_request_hash: text(body.expected_request_hash),
          });
          if (error) return publicFailure(req, error.message === "idempotency_mismatch" ? error.message : "correction_resolution_unavailable", error.message === "idempotency_mismatch" ? 409 : 503);
          const r = isRecord(resolution) ? resolution : null;
          const receipt = r && isRecord(r.receipt) ? r.receipt : null;
          const found = r?.status === "receipt_found" && receipt?.ok === true && receipt.idempotent === true
            && Number.isSafeInteger(receipt.settlement_revision) && Number(receipt.settlement_revision) >= 1 && receipt.outcome_hash === body.expected_outcome_hash;
          const missing = r?.receipt === null && ((r.status === "intent_obsolete" && Number(r.current_source_revision) > Number(body.expected_source_revision))
            || (r.status === "receipt_not_found" && Number(r.current_source_revision) <= Number(body.expected_source_revision)));
          if (!r || r.ok !== true || r.actor_id !== authData.user.id || r.tournament_id !== tournamentId || r.hand_id !== handId
            || r.idempotency_key !== idempotencyKey || r.source_revision !== body.expected_source_revision
            || r.source_chain_hash !== body.expected_source_chain_hash || r.outcome_hash !== body.expected_outcome_hash || r.request_hash !== body.expected_request_hash
            || !Number.isSafeInteger(r.current_source_revision) || Number(r.current_source_revision) < 1 || (!found && !missing)) {
            return publicFailure(req, "correction_resolution_unconfirmed", 502);
          }
          return jsonResp(req, { ok: true, status: r.status, actor_id: authData.user.id, tournament_id: tournamentId, hand_id: handId,
            idempotency_key: idempotencyKey, source_revision: body.expected_source_revision, source_chain_hash: body.expected_source_chain_hash,
            outcome_hash: body.expected_outcome_hash, request_hash: body.expected_request_hash, current_source_revision: r.current_source_revision,
            receipt: found && receipt ? { ok: true, idempotent: true, settlement_revision: receipt.settlement_revision, outcome_hash: receipt.outcome_hash } : null });
        }
        const { data, error } = await service.from("tournament_settlement_outcomes")
          .select("hand_id,actor_user_id,request_hash,outcome_hash,public_outcome,settlement_revision,correction_reason,verification_scope")
          .eq("tournament_id", tournamentId).eq("idempotency_key", idempotencyKey).limit(2);
        if (error) return publicFailure(req, "receipt_read_unavailable", 503);
        if (!Array.isArray(data) || data.length > 1) return publicFailure(req, "correction_receipt_unconfirmed", 502);
        const row = data[0];
        if (row) {
          const proof = isRecord(row.public_outcome) ? row.public_outcome : null;
          if (row.hand_id !== handId || row.actor_user_id !== authData.user.id
            || row.request_hash !== body.expected_request_hash || row.outcome_hash !== body.expected_outcome_hash
            || proof?.sourceRevision !== body.expected_source_revision || proof?.sourceChainHash !== body.expected_source_chain_hash
            || !row.correction_reason || row.verification_scope !== "chain") return publicFailure(req, "idempotency_mismatch", 409);
          if (!Number.isSafeInteger(row.settlement_revision) || row.settlement_revision < 1) return publicFailure(req, "correction_receipt_unconfirmed", 502);
        }
        return jsonResp(req, { ok: true, status: row ? "receipt_found" : "receipt_not_found",
          actor_id: authData.user.id, tournament_id: tournamentId, hand_id: handId, idempotency_key: idempotencyKey,
          source_revision: body.expected_source_revision, source_chain_hash: body.expected_source_chain_hash,
          outcome_hash: body.expected_outcome_hash, request_hash: body.expected_request_hash,
          receipt: row ? { ok: true, idempotent: true, settlement_revision: row.settlement_revision, outcome_hash: row.outcome_hash } : null });
      } catch { return publicFailure(req, "receipt_read_unavailable", 503); }
    }
    let authorizationReceipt: RecordValue | null;
    try {
      const { data, error } = await user.rpc("authorize_tracker_completed_hand_correction_uat_v1", {
        p_tournament_id: tournamentId, p_hand_id: handId,
      });
      if (error) return publicFailure(req, "authorization_unavailable", 503);
      authorizationReceipt = isRecord(data) ? data : null;
    } catch { return publicFailure(req, "authorization_unavailable", 503); }
    if (!authorizationReceipt || typeof authorizationReceipt.ok !== "boolean") {
      return publicFailure(req, "authorization_unavailable", 503);
    }
    const sessionCorrection = authorizationReceipt.ok !== true &&
      ["actor_not_authorized", "uat_capability_disabled", "later_hand_scope_not_supported"].includes(text(authorizationReceipt.error)) &&
      await tableAccess();
    if (sessionCorrection) authorizationReceipt = {ok: true, scope: "variance_session"};
    if (authorizationReceipt.ok !== true) {
      return publicFailure(req, text(authorizationReceipt?.error) || "actor_not_authorized", 403);
    }

    if (!edit || !expectedEndingStacks) return publicFailure(req, "invalid_hand_correction_intent", 400);
    const service = createClient(url, serviceKey);
    const { data: hands, error: handError, count: handCount } = await service.from("tournament_hands")
      .select("*", {count:"exact"})
      .eq("tournament_id", tournamentId).eq("is_voided", false).order("hand_number").order("id");
    if (handError) throw handError;
    if (sessionCorrection && handCount !== hands?.length) return publicFailure(req,"incomplete_chain",409);
    const allHands = (hands ?? []) as SettlementDbHand[];
    const targetIndex = allHands.findIndex((hand) => hand.id === handId);
    if (targetIndex < 0) return publicFailure(req, "target_hand_not_found", 404);
    const chain = allHands.slice(targetIndex);
    let epoch: number | undefined;
    if(sessionCorrection){
      const {data,error}=await service.from("table_sessions").select("control_epoch")
        .eq("id",hands![targetIndex].table_session_id).eq("tournament_id",tournamentId).single();
      if(error || !Number.isSafeInteger(data?.control_epoch))return publicFailure(req,"authorization_unavailable",503);
      epoch=data!.control_epoch;
    }
    const ids = chain.map((hand) => hand.id);
    const [{ data: players, error: playerError, count: playerCount }, { data: actions, error: actionError, count: actionCount }, { data: liveStacks, error: stackError, count: stackCount }, { data: source, error: sourceError }, { data: priorOutcome, error: outcomeError }] = await Promise.all([
      service.from("hand_players").select("hand_id,player_id,entry_number,seat_number,starting_stack,ending_stack,hole_cards,is_eliminated", {count:"exact"}).in("hand_id", ids),
      service.from("hand_actions").select("id,hand_id,player_id,entry_number,street,action_type,action_amount,action_order", {count:"exact"}).in("hand_id", ids).order("action_order").order("id"),
      service.from("tournament_chip_counts").select("player_id,entry_number,chip_count", {count:"exact"}).eq("tournament_id", tournamentId),
      service.rpc("get_tournament_settlement_source_hash", { p_hand_id: handId }),
      service.from("tournament_settlement_outcomes").select("settlement_revision").eq("hand_id", handId).order("settlement_revision", { ascending: false }).limit(1),
    ]);
    if (playerError || actionError || stackError || sourceError || outcomeError) throw playerError || actionError || stackError || sourceError || outcomeError;
    if (sessionCorrection && (players?.length !== playerCount || actions?.length !== actionCount || liveStacks?.length !== stackCount)) {
      return publicFailure(req,"incomplete_chain",409);
    }
    const settlementSource = normalizeSettlementSourceRpcResult(source);
    const priorRevision = Number((priorOutcome ?? [])[0]?.settlement_revision ?? 0);
    if (!Number.isSafeInteger(priorRevision) || priorRevision < 0) throw new Error("invalid_prior_settlement_revision");

    let result;
    try {
      result = await computeAuthoritativeSettlement({
        tournamentId,
        targetHandId: handId,
        hands: chain,
        players: (players ?? []) as SettlementDbPlayer[],
        actions: (actions ?? []) as SettlementDbAction[],
        liveStacks: (liveStacks ?? []) as { player_id: string; entry_number: number; chip_count: number }[],
        edit,
        actor: { userId: authData.user.id, role: sessionCorrection ? "table_operator" : "club_owner_or_admin" },
        sourceRevisionOverride: settlementSource.sourceRevision,
        sourceChainHashOverride: settlementSource.sourceChainHash,
        settlementRevisionOverride: priorRevision + 1,
      });
      const targetPlayers = (players ?? [])
        .filter((player: SettlementDbPlayer) => player.hand_id === handId)
        .map((player: SettlementDbPlayer) => ({
          player_id: player.player_id,
          entry_number: player.entry_number,
          starting_stack: player.starting_stack,
        }));
      assertExpectedTargetEndingStacks({ expected: expectedEndingStacks, targetPlayers, outcome: result.privateOutcome });

      const requestHash = await sha256Hex(canonicalJsonV1({
        ...(sessionCorrection ? {epoch} : {}),
        contract: "tracker-hand-correction-commit-v1", tournamentId, handId, actorUserId: authData.user.id,
        sourceRevision: result.privateOutcome.sourceRevision, sourceChainHash: result.privateOutcome.sourceChainHash,
        outcomeHash: result.privateOutcome.outcomeHash, correctionReason, expectedEndingStacks, edit: result.persistedEdit,
      }));
      const preview = {
        ok: true,
        status: "preview",
        draft_status: "READY_TO_APPLY",
        hand_id: handId,
        scope: text(authorizationReceipt.scope),
        source_revision: result.privateOutcome.sourceRevision,
        source_chain_hash: result.privateOutcome.sourceChainHash,
        outcome_hash: result.privateOutcome.outcomeHash,
        request_hash: requestHash,
        public_outcome: result.publicOutcome,
        target_ending_stacks: redactedTargetEndingStacks({ targetPlayers, outcome: result.privateOutcome }),
      };
      if (mode === "preview") return jsonResp(req, preview);
      if ((sessionCorrection && body.expected_request_hash !== requestHash) || body.expected_source_revision !== preview.source_revision
        || body.expected_source_chain_hash !== preview.source_chain_hash
        || body.expected_outcome_hash !== preview.outcome_hash) {
        return publicFailure(req, "stale_correction_preview");
      }

      const { data: receipt, error: commitError } = await service.rpc(sessionCorrection ? "variance_history_commit" : "commit_tracker_hand_correction_outcome", {
        ...(sessionCorrection ? {p_epoch: epoch} : {}),
        p_hand_id: handId,
        p_actor_user_id: authData.user.id,
        p_expected_source_revision: result.privateOutcome.sourceRevision,
        p_expected_source_chain_hash: result.privateOutcome.sourceChainHash,
        p_settlement_revision: result.privateOutcome.settlementRevision,
        p_outcome_hash: result.privateOutcome.outcomeHash,
        p_request_hash: requestHash,
        p_idempotency_key: idempotencyKey,
        p_public_outcome: result.publicOutcome,
        p_edit: result.persistedEdit,
        p_hand_changes: result.handChanges,
        p_final_stacks: result.finalStacks,
        p_correction_reason: correctionReason,
      });
      if (commitError) return publicFailure(req, rpcFailureCode(commitError));
      if (!isRecord(receipt) || receipt.ok !== true || receipt.correction_reason_recorded !== true
        || receipt.outcome_hash !== result.privateOutcome.outcomeHash
        || !Number.isSafeInteger(receipt.settlement_revision)
        || receipt.settlement_revision !== result.privateOutcome.settlementRevision) {
        // The transaction may already have committed. Do not retry it or claim
        // failure/success; the original fingerprint/key can recover its receipt.
        return publicFailure(req, "correction_commit_response_unverified", 502);
      }
      return jsonResp(req, {
        ok: true,
        status: "verified",
        hand_id: handId,
        receipt,
        public_outcome: result.publicOutcome,
        target_ending_stacks: redactedTargetEndingStacks({ targetPlayers, outcome: result.privateOutcome }),
      });
    } catch (error) {
      return publicFailure(req, computeFailureCode(error), 422, computeFailureDraftStatus(error));
    }
  } catch {
    console.error("[tournament-live-resettle-commit] unexpected_request_failure");
    return jsonResp(req, { ok: false, message: "Hand correction failed" }, 500);
  }
});
