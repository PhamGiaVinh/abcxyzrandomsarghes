import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { readRegisteredForecastIntents, registeredForecastIntentKey, verifiedRegisteredForecastResult,
  type RegisteredForecastIntent } from "./registeredForecastIssueV1";

const client = supabase as unknown as SupabaseClient;
export type RegisteredForecastAction = "issue" | "read" | "cancel";
export async function resolveRegisteredForecastIntent(intent: RegisteredForecastIntent, action: RegisteredForecastAction, signal: AbortSignal) {
  try {
    // No transport before the exact request is durable. Errors or not_recorded
    // never erase the journal: an earlier request may still be committing.
    const saved = readRegisteredForecastIntents(intent.actorId, intent.clubId)
      .find(v => registeredForecastIntentKey(v) === registeredForecastIntentKey(intent));
    if (!saved || JSON.stringify(saved) !== JSON.stringify(intent) || signal.aborted)
      return { ok: false as const, reason: "unverified" as const };
    const { data, error } = await client.rpc("resolve_series_forecast_issue_v1", {
      p_club_id: saved.clubId, p_request_id: saved.requestId, p_snapshot: saved.snapshot,
      p_baseline: saved.baseline, p_action: action,
    }).abortSignal(signal);
    if (signal.aborted || error || !verifiedRegisteredForecastResult(saved, data))
      return { ok: false as const, reason: error?.code === "42501" ? "denied" as const : "unverified" as const };
    return { ok: true as const, value: data };
  } catch {
    return { ok: false as const, reason: "unverified" as const };
  }
}
