import { z } from "zod";
import type { ForecastSnapshotInsert } from "./captureTypes";
import { prepareRegisteredForecastBaselineV1, REGISTERED_BASELINE_VERSION } from "./registeredForecastBaselineV1";

type Snapshot = Omit<ForecastSnapshotInsert, "club_id">;
type Baseline = Awaited<ReturnType<typeof prepareRegisteredForecastBaselineV1>>;
export interface RegisteredForecastIntent {
  version: "series-forecast-pending-v1";
  actorId: string;
  clubId: string;
  requestId: string;
  snapshot: Snapshot;
  baseline: Baseline;
}
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const baselineSchema = z.object({
  version: z.literal(REGISTERED_BASELINE_VERSION), clubId: z.string().uuid(), eventId: z.string().uuid(),
  eventType: z.string(), horizon: z.enum(["T-21", "T-7", "T-1", "T-0"]), unit: z.literal("entries"),
  asOfTs: z.string(), issuedAt: z.string(), inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  estimate: count.nullable(), count: count.max(3), sameType: z.boolean(), historyPoolIds: z.array(z.string()).max(10_000),
  excluded: z.object({ unavailable: count, afterCutoff: count, noOutcome: count }).strict(),
}).strict();
export { baselineSchema as registeredBaselineSchemaV1 };
const intentSchema = z.object({
  version: z.literal("series-forecast-pending-v1"), actorId: z.string().uuid(), clubId: z.string().uuid(),
  requestId: z.string().uuid(), baseline: baselineSchema,
  snapshot: z.object({ event_id: z.string().uuid(), horizon: z.enum(["T-21", "T-7", "T-1", "T-0"]),
    as_of_ts: z.string(), forecast_issued_at: z.string(), target_event_ts: z.string(),
    forecast_base: count, forecast_low: count, forecast_high: count,
    forecast_input_payload: z.object({ event: z.object({ clubId: z.string().uuid(), event_id: z.string().uuid() }).passthrough() }).passthrough(),
  }).passthrough(),
}).strict().superRefine((v, ctx) => {
  if (v.clubId !== v.baseline.clubId || v.snapshot.event_id !== v.baseline.eventId
    || v.snapshot.horizon !== v.baseline.horizon || v.snapshot.as_of_ts !== v.baseline.asOfTs
    || v.snapshot.forecast_issued_at !== v.baseline.issuedAt
    || v.snapshot.forecast_input_payload.event.clubId !== v.clubId
    || v.snapshot.forecast_input_payload.event.event_id !== v.snapshot.event_id) {
    ctx.addIssue({ code: "custom", message: "pending_forecast_scope_mismatch" });
  }
});
const prefix = (actor: string, club: string) => `vp:series-forecast-intent:v1:${encodeURIComponent(actor)}:${encodeURIComponent(club)}:`;
export const registeredForecastIntentKey = (v: RegisteredForecastIntent) =>
  `${prefix(v.actorId, v.clubId)}${encodeURIComponent(v.snapshot.event_id)}:${encodeURIComponent(v.snapshot.horizon)}`;

// Exact JSON equality, including raw Unicode string values. Server JSONB binds
// the entire payload; the provenance serializer's NFC equivalence is too broad.
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a).sort(), bk = Object.keys(b).sort();
  return ak.length === bk.length && ak.every((k, n) => k === bk[n] && sameJson(a[k], b[k]));
}
function parseIntent(raw: string): RegisteredForecastIntent {
  if (raw.length > 5_242_880) throw new Error("pending_forecast_too_large");
  // Parsing does not re-estimate an old baseline or enforce today's deadline.
  // Recovery always sends the original frozen request to the current authority.
  return intentSchema.parse(JSON.parse(raw)) as RegisteredForecastIntent;
}

export async function createRegisteredForecastIntent(actorId: string, clubId: string, snapshot: Snapshot): Promise<RegisteredForecastIntent> {
  const copy = JSON.parse(JSON.stringify(snapshot)) as Snapshot;
  const baseline = await prepareRegisteredForecastBaselineV1({ payload: copy.forecast_input_payload,
    asOfTs: copy.as_of_ts, issuedAt: copy.forecast_issued_at, horizon: copy.horizon as Baseline["horizon"] });
  return parseIntent(JSON.stringify({ version: "series-forecast-pending-v1", actorId, clubId,
    requestId: crypto.randomUUID(), snapshot: copy, baseline }));
}

export function readRegisteredForecastIntents(actorId: string, clubId: string): RegisteredForecastIntent[] {
  const values: RegisteredForecastIntent[] = [];
  for (let n = 0; n < sessionStorage.length; n++) {
    const key = sessionStorage.key(n);
    if (!key?.startsWith(prefix(actorId, clubId))) continue;
    const value = parseIntent(sessionStorage.getItem(key) ?? "");
    if (value.actorId !== actorId || value.clubId !== clubId || registeredForecastIntentKey(value) !== key)
      throw new Error("pending_forecast_scope_mismatch");
    values.push(value);
  }
  return values;
}

export function saveRegisteredForecastIntent(value: RegisteredForecastIntent): void {
  const raw = JSON.stringify(value), checked = parseIntent(raw);
  const existing = readRegisteredForecastIntents(value.actorId, value.clubId).find(v => registeredForecastIntentKey(v) === registeredForecastIntentKey(checked));
  if (existing && !sameJson(existing, checked)) throw new Error("pending_forecast_unresolved");
  const key = registeredForecastIntentKey(checked);
  sessionStorage.setItem(key, raw);
  if (sessionStorage.getItem(key) !== raw) throw new Error("pending_forecast_storage_refused");
}

export function verifiedRegisteredForecastResult(intent: RegisteredForecastIntent, data: unknown): data is Record<string, unknown> & { status: "issued" | "cancelled" | "not_recorded" } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const r = data as Record<string, unknown>;
  if (r.version !== "series-forecast-issue-result-v1" || r.actorId !== intent.actorId || r.clubId !== intent.clubId
    || r.eventId !== intent.snapshot.event_id || r.requestId !== intent.requestId || r.matchesIntent !== true
    || typeof r.replayed !== "boolean") return false;
  if (r.status === "cancelled" || r.status === "not_recorded") return true;
  // An old, correctly bound receipt can clear the journal even if its immutable
  // scientific policy is now unqualified. Quality is assessed separately.
  return r.status === "issued" && z.string().uuid().safeParse(r.snapshotId).success
    && typeof r.registeredAt === "string" && Number.isFinite(Date.parse(r.registeredAt))
    && sameJson(r.baseline, intent.baseline) && !!r.policy && typeof r.policy === "object";
}

export function clearVerifiedRegisteredForecastIntent(intent: RegisteredForecastIntent, response: unknown): void {
  if (!verifiedRegisteredForecastResult(intent, response) || response.status === "not_recorded")
    throw new Error("pending_forecast_proof_unverified");
  const existing = readRegisteredForecastIntents(intent.actorId, intent.clubId).find(v => registeredForecastIntentKey(v) === registeredForecastIntentKey(intent));
  if (!existing || !sameJson(existing, intent)) throw new Error("pending_forecast_changed");
  const key = registeredForecastIntentKey(intent);
  sessionStorage.removeItem(key);
  if (sessionStorage.getItem(key) !== null) throw new Error("pending_forecast_clear_refused");
}
