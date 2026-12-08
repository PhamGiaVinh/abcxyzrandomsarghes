import { buildDigestAiContext, DigestAiContractError, DIGEST_AI_PROMPT_VERSION, parseDigestAiRequest,
  renderDigestAiObservations, validateDigestAiNarrative, type DigestAiContext } from "./contracts.ts";
import { createDigestAiProvider, type DigestAiProvider, type DigestAiProviderReceipt } from "./provider.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
export interface DigestAiEnvironment {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  geminiApiKey: string;
  modelId: string;
}
interface Options {
  env: DigestAiEnvironment;
  fetchImpl?: typeof fetch;
  providerFactory?: () => DigestAiProvider;
}
class HandlerError extends Error {
  constructor(readonly code: string, readonly status: number, readonly retryAfterSeconds?: number) { super(code); }
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const fail = (code: string, status: number): never => { throw new HandlerError(code, status); };
const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const safeCount = (value: unknown) => value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);

async function readIntent(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return fail("DIGEST_AI_INVALID_REQUEST", 400);
  const decoder = new TextDecoder(); let size = 0, text = "";
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > 4096) { await reader.cancel(); return fail("DIGEST_AI_INVALID_REQUEST", 400); }
    text += decoder.decode(part.value, { stream: true });
  }
  try { return parseDigestAiRequest(JSON.parse(text + decoder.decode())); }
  catch { return fail("DIGEST_AI_INVALID_REQUEST", 400); }
}
function providerFailure(error: unknown): { code: string; status: number } {
  const code = error instanceof Error ? error.message : "";
  const codes: Record<string, number> = { DIGEST_AI_PROVIDER_NOT_CONFIGURED: 503, DIGEST_AI_PROVIDER_CANCELLED: 499,
    DIGEST_AI_PROVIDER_TIMEOUT: 504, DIGEST_AI_PROVIDER_RATE_LIMITED: 429, DIGEST_AI_PROVIDER_UNAVAILABLE: 503, DIGEST_AI_PROVIDER_RESPONSE_REJECTED: 502 };
  return Object.hasOwn(codes, code) ? { code, status: codes[code] } : { code: "DIGEST_AI_PROVIDER_UNAVAILABLE", status: 503 };
}
function storageError(value: unknown): never {
  const error = record(value).error;
  if (error === "actor_not_allowed" || error === "unauthenticated") return fail("DIGEST_AI_FORBIDDEN", 403);
  if (error === "rate_limited") {
    const retry = record(value).retryAfterSeconds;
    throw new HandlerError("DIGEST_AI_RATE_LIMITED", 429, typeof retry === "number" && Number.isInteger(retry) && retry >= 0 && retry <= 600 ? retry : undefined);
  }
  if (["source_changed", "stale_attempt", "idempotency_conflict"].includes(String(error))) return fail(`DIGEST_AI_${String(error).toUpperCase()}`, 409);
  return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503);
}
function validateState(value: unknown, context: DigestAiContext) {
  const state = record(value);
  if (state.ok !== true) return storageError(value);
  if (state.version !== "owner-digest-ai-state-v1" || state.artifactId !== context.source.artifactId
    || state.sourceSha256 !== context.source.contentSha256 || state.locale !== context.locale || state.promptVersion !== DIGEST_AI_PROMPT_VERSION
    || !["absent", "running", "ready", "failed", "retry_required", "reserved"].includes(String(state.status))) return fail("DIGEST_AI_STATE_REJECTED", 502);
  if (state.status !== "absent" && (!isId(state.jobId) || !isId(state.attemptId))) return fail("DIGEST_AI_STATE_REJECTED", 502);
  if (["running", "reserved"].includes(String(state.status)) && (typeof state.leaseUntil !== "string" || !Number.isFinite(Date.parse(state.leaseUntil)))) return fail("DIGEST_AI_STATE_REJECTED", 502);
  if (["ready", "failed"].includes(String(state.status)) && (typeof state.finishedAt !== "string" || !Number.isFinite(Date.parse(state.finishedAt)))) return fail("DIGEST_AI_STATE_REJECTED", 502);
  return state;
}
function validateReceipt(value: unknown, context: DigestAiContext): DigestAiProviderReceipt {
  const receipt = record(value);
  if (receipt.provider !== "gemini" || receipt.validation !== "accepted" || receipt.sourceSha256 !== context.source.contentSha256
    || receipt.promptVersion !== DIGEST_AI_PROMPT_VERSION || typeof receipt.modelId !== "string"
    || !/^[a-z0-9][a-z0-9._-]{2,100}$/.test(receipt.modelId) || /latest/i.test(receipt.modelId)
    || typeof receipt.latencyMs !== "number" || !Number.isSafeInteger(receipt.latencyMs) || receipt.latencyMs < 0
    || !safeCount(receipt.inputTokens) || !safeCount(receipt.outputTokens)) return fail("DIGEST_AI_STATE_REJECTED", 502);
  return { provider: "gemini", validation: "accepted", sourceSha256: context.source.contentSha256,
    promptVersion: DIGEST_AI_PROMPT_VERSION, modelId: receipt.modelId, latencyMs: receipt.latencyMs,
    inputTokens: receipt.inputTokens as number | null, outputTokens: receipt.outputTokens as number | null };
}
function publicState(state: Record<string, unknown>, context: DigestAiContext) {
  const base = { version: "owner-digest-ai-state-v1", status: state.status, source: context.source, locale: context.locale,
    promptVersion: DIGEST_AI_PROMPT_VERSION, jobId: state.jobId, leaseUntil: state.leaseUntil, errorCode: state.errorCode, finishedAt: state.finishedAt };
  if (state.status !== "ready") return base;
  return { ...base, humanReviewRequired: true, observations: renderDigestAiObservations(validateDigestAiNarrative(state.narrative, context), context),
    providerReceipt: validateReceipt(state.providerReceipt, context) };
}

export function createDigestAiHandler(options: Options): (request: Request) => Promise<Response> {
  const { env } = options, fetchImpl = options.fetchImpl ?? fetch;
  const root = env.supabaseUrl.replace(/\/$/, "");
  async function transport(path: string, auth: string, key: string, body?: unknown, signal?: AbortSignal, missingFunction = false) {
    const timeout = AbortSignal.timeout(10_000);
    let response: Response;
    try {
      response = await fetchImpl(root + path, { method: body === undefined ? "GET" : "POST",
        headers: { Authorization: auth, apikey: key, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
    } catch {
      if (signal?.aborted) return fail("DIGEST_AI_CANCELLED", 499);
      return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503);
    }
    if (response.status === 401) return fail("DIGEST_AI_UNAUTHENTICATED", 401);
    if (response.status === 403) return fail("DIGEST_AI_FORBIDDEN", 403);
    if (missingFunction && response.status === 404) {
      let missing: unknown;
      try { missing = await response.json(); } catch { return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503); }
      if (["PGRST202", "42883"].includes(String(record(missing).code))) return undefined;
      return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503);
    }
    if (!response.ok) return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503);
    try { return await response.json(); } catch { return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503); }
  }
  const rpc = (name: string, args: unknown, auth: string, server = false, signal?: AbortSignal) => transport(`/rest/v1/rpc/${name}`,
    server ? `Bearer ${env.supabaseServiceRoleKey}` : auth, server ? env.supabaseServiceRoleKey : env.supabaseAnonKey, args, signal);

  return async request => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);
    try {
      if (!root || !env.supabaseAnonKey) return fail("DIGEST_AI_BACKEND_NOT_CONFIGURED", 503);
      const intent = await readIntent(request), auth = request.headers.get("Authorization") ?? "";
      if (!/^Bearer\s+\S+$/i.test(auth)) return fail("DIGEST_AI_UNAUTHENTICATED", 401);
      let actorId: string | null = null;
      async function currentContext(): Promise<DigestAiContext> {
        const user = record(await transport("/auth/v1/user", auth, env.supabaseAnonKey, undefined, request.signal));
        if (!isId(user.id) || (actorId !== null && actorId !== user.id)) return fail("DIGEST_AI_UNAUTHENTICATED", 401);
        actorId = user.id;
        // Read canonical availability under the human's current authority. Only
        // an absent API or an exact artifact without V3 history uses the legacy path.
        const canonical = await transport("/rest/v1/rpc/get_owner_daily_digest_v3", auth, env.supabaseAnonKey,
          { p_club_id: intent.clubId, p_business_date: intent.businessDate, p_artifact_id: intent.artifactId }, request.signal, true);
        if (canonical !== undefined) {
          const envelope = record(canonical);
          if (envelope.version !== "owner-digest-read-v3" || !("artifact" in envelope)) return fail("DIGEST_AI_STORAGE_UNAVAILABLE", 503);
          if (envelope.artifact !== null) return buildDigestAiContext(envelope.artifact, intent);
        }
        // Exact immutable artifact, not whichever snapshot became latest while
        // inference was pending. The existing table SELECT policy is authoritative.
        const query = new URLSearchParams({ artifact_id: `eq.${intent.artifactId}`, club_id: `eq.${intent.clubId}`, business_date: `eq.${intent.businessDate}`,
          select: "artifact_id,club_id,business_date,generated_at,content_sha256,money_state,freshness_state,registrations,attendance,entries,staff_count,rake_retained_vnd,fnb_net_revenue_vnd,pending_liabilities_vnd,payroll_provisional_vnd,warning_codes,action_codes" });
        const rows = await transport(`/rest/v1/owner_daily_digest_reports?${query}`, auth, env.supabaseAnonKey, undefined, request.signal);
        if (!Array.isArray(rows) || rows.length !== 1) return fail("DIGEST_AI_FORBIDDEN", 403);
        const row = record(rows[0]);
        return buildDigestAiContext({ artifact_type: "OWNER_DAILY_DIGEST", schema_version: 1, artifact_id: row.artifact_id, club_id: row.club_id,
          generated_at: row.generated_at, content_sha256: row.content_sha256, content_payload: {
            business_date: row.business_date, money_state: row.money_state, freshness_state: row.freshness_state,
            warning_codes: row.warning_codes, action_codes: row.action_codes, metrics: {
              registrations: row.registrations, attendance: row.attendance, entries: row.entries, staff: row.staff_count,
              rake_retained_vnd: row.rake_retained_vnd, fnb_net_revenue_vnd: row.fnb_net_revenue_vnd,
              pending_liabilities_vnd: row.pending_liabilities_vnd, payroll_provisional_vnd: row.payroll_provisional_vnd,
            },
          } }, intent);
      }
      const context = await currentContext();
      const existing = validateState(await rpc("get_owner_daily_digest_ai_v1", { p_artifact_id: intent.artifactId, p_locale: intent.locale }, auth, false, request.signal), context);
      if (intent.action === "read" || existing.status === "ready" || existing.status === "running") {
        await currentContext();
        return reply(publicState(existing, context));
      }
      if (!env.supabaseServiceRoleKey) return fail("DIGEST_AI_BACKEND_NOT_CONFIGURED", 503);
      if (!Object.keys(context.provider.metrics).length) return fail("DIGEST_AI_SOURCE_UNAVAILABLE", 503);
      let provider: DigestAiProvider;
      try { provider = options.providerFactory?.() ?? createDigestAiProvider({ apiKey: env.geminiApiKey, modelId: env.modelId }); }
      catch (error) { const failure = providerFailure(error); return reply({ error: failure.code }, failure.status); }
      const reserved = validateState(await rpc("begin_owner_daily_digest_ai_v1", { p_artifact_id: intent.artifactId,
        p_source_sha256: intent.sourceSha256, p_locale: intent.locale, p_request_id: intent.requestId }, auth, false, request.signal), context);
      if (reserved.status !== "reserved") { await currentContext(); return reply(publicState(reserved, context)); }
      const finishArgs = { p_job_id: reserved.jobId, p_attempt_id: reserved.attemptId, p_actor_id: actorId };
      async function recordFailure(code: string) {
        try { await rpc("finish_owner_daily_digest_ai_v1", { ...finishArgs, p_narrative: null, p_provider_receipt: null, p_error_code: code }, auth, true); }
        catch { /* The durable lease remains discoverable if cleanup loses its ACK. */ }
      }
      let generated: Awaited<ReturnType<DigestAiProvider["generate"]>>;
      try {
        const result = await provider.generate(context, request.signal);
        generated = { narrative: validateDigestAiNarrative(result.narrative, context), receipt: validateReceipt(result.receipt, context) };
      } catch (error) {
        const failure = error instanceof DigestAiContractError || error instanceof HandlerError
          ? { code: "DIGEST_AI_PROVIDER_RESPONSE_REJECTED", status: 502 } : providerFailure(error);
        await recordFailure(failure.code);
        return reply({ error: failure.code }, failure.status);
      }
      try { await currentContext(); }
      catch (error) {
        if (error instanceof HandlerError && [401,403,499].includes(error.status)) await recordFailure(error.status === 499 ? "DIGEST_AI_PROVIDER_CANCELLED" : "DIGEST_AI_AUTH_LOST");
        throw error;
      }
      // Never resend inference or mark failure on an unknown final-commit ACK.
      const committed = validateState(await rpc("finish_owner_daily_digest_ai_v1", { ...finishArgs,
        p_narrative: generated.narrative, p_provider_receipt: generated.receipt, p_error_code: null }, auth, true, request.signal), context);
      if (committed.status !== "ready") return fail("DIGEST_AI_STATE_REJECTED", 502);
      await currentContext();
      return reply(publicState(committed, context));
    } catch (error) {
      if (error instanceof HandlerError) return reply({ error: error.code, ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }) }, error.status);
      if (error instanceof DigestAiContractError) return reply({ error: error.message }, error.message === "DIGEST_AI_SOURCE_CHANGED" ? 409 : 502);
      return reply({ error: "DIGEST_AI_UNAVAILABLE" }, 503);
    }
  };
}
