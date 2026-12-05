import {
  createClient,
  isAuthSessionMissingError,
} from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/staking-common.ts";
import { loadScheduledRotationForecast } from "../_shared/loadScheduledRotationForecast.ts";

const KIND = "scheduled_rotation_forecast_v1";
const uuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) &&
  value !== "00000000-0000-0000-0000-000000000000";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Vary": "Authorization",
    },
  });

// Dedicated read endpoint. Never add forecast actions to the legacy writer.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const token = /^Bearer ([^\s]+)$/i.exec(
    req.headers.get("authorization") ?? "",
  )?.[1];
  if (!token) return json({ error: "UNAUTHORIZED" }, 401);
  let claims: {
    sub?: unknown;
    session_id?: unknown;
    exp?: unknown;
    role?: unknown;
  };
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return json({ error: "UNAUTHORIZED" }, 401);
    claims = JSON.parse(
      atob(parts[1].replaceAll("-", "+").replaceAll("_", "/")),
    );
    if (
      !claims || !uuid(claims.sub) || !uuid(claims.session_id) ||
      claims.role !== "authenticated" ||
      typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) ||
      claims.exp <= Date.now() / 1000
    ) {
      return json({ error: "UNAUTHORIZED" }, 401);
    }
  } catch {
    return json({ error: "UNAUTHORIZED" }, 401);
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (
      !body || typeof body !== "object" || Array.isArray(body) ||
      body.kind !== KIND ||
      !uuid(body.expected_actor_id) || !uuid(body.expected_club_id) ||
      !uuid(body.request_id) ||
      Object.keys(body).some((k) =>
        !["kind", "expected_actor_id", "expected_club_id", "request_id"]
          .includes(k)
      )
    ) {
      return json({ error: "INVALID_FORECAST_REQUEST" }, 400);
    }
  } catch {
    return json({ error: "INVALID_FORECAST_REQUEST" }, 400);
  }
  const actorId = body.expected_actor_id as string,
    clubId = body.expected_club_id as string;
  try {
    const url = Deno.env.get("SUPABASE_URL"),
      service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !service) return json({ error: "FORECAST_UNAVAILABLE" }, 503);
    const admin = createClient(url, service, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const verifyScope = async (): Promise<Response | null> => {
      // Decoded fields above can only deny access. The Auth server validates the
      // original token; no local decode or user_metadata grants authority.
      const { data, error } = await admin.auth.getUser(token);
      if (error) {
        // Auth JS normalizes GoTrue session_not_found into a session-missing
        // error with status400. It is an expired/revoked login, not an outage.
        const unauthorized = isAuthSessionMissingError(error) ||
          error.status === 401 || error.status === 403;
        return json({
          error: unauthorized ? "UNAUTHORIZED" : "AUTH_UNAVAILABLE",
        }, unauthorized ? 401 : 503);
      }
      if (
        !data.user || data.user.is_anonymous === true ||
        data.user.id !== claims.sub ||
        typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000
      ) return json({ error: "UNAUTHORIZED" }, 401);
      if (data.user.id !== actorId) {
        return json({ error: "FORECAST_ACTOR_MISMATCH" }, 403);
      }
      const { data: allowed, error: authorityError } = await admin.rpc(
        "is_club_dealer_control",
        { _user_id: data.user.id, _club_id: clubId },
      );
      if (authorityError || typeof allowed !== "boolean") {
        return json({ error: "DEALER_AUTHORITY_UNVERIFIED" }, 503);
      }
      return allowed ? null : json({ error: "FORBIDDEN" }, 403);
    };
    const denied = await verifyScope();
    if (denied) return denied;
    const snapshot = await loadScheduledRotationForecast(
      admin,
      clubId,
      Date.now(),
    );
    const revoked = await verifyScope();
    if (revoked) return revoked;
    return json({
      kind: KIND,
      requestId: body.request_id,
      actorId,
      ...snapshot,
    });
  } catch {
    return json({ error: "FORECAST_UNAVAILABLE" }, 503);
  }
});
