// Bind in server code only. The URL and credentials come from trusted config.
export function createClubTransport(
  origin: string,
  token: string,
  channel: "customer" | "owner" = "customer",
) {
  const base = new URL(origin);
  const local = base.protocol === "http:" && base.hostname === "127.0.0.1";
  if (
    (!local && base.protocol !== "https:") || base.username || base.password ||
    base.pathname !== "/" || base.search || base.hash || !token.trim()
  ) throw Error("invalid server configuration");
  return async (path: string, init: RequestInit) => {
    const target = new URL(path, base);
    const route = target.pathname;
    const read = channel === "customer" && route === "/rest/v1/tournaments" &&
      init.method === "GET";
    const rpc = channel === "owner"
      ? /^\/rest\/v1\/rpc\/assistant_owner_(claim|authorize|finish|subscribe|shifts)$/.test(
        route,
      ) && init.method === "POST"
      : /^\/rest\/v1\/rpc\/assistant_(direct_begin|direct_end|reminder_set|reminder_claim|reminder_authorize|reminder_finish|lookup_accepted|private_react|private_response|private_authorize|private_claim_due|private_claim|private_finish|reserve_model|settle_model|service_cancel_request|arrival_preview|arrival_confirm|arrival_withdraw|request_journey_help|keep_journey|keep_preview|bundle_select|bundle_status|bundle_cancel|bundle_confirm|fnb_status|fnb_menu|fnb_quote|fnb_confirm|journey_options|journey_quote|journey_cancel|journey_confirm|journey_status|reentry_options|reentry_quote|reentry_confirm|register_options|register_quote|register_confirm|quote_ticket|ticket|feedback|pair|read_faq|route_inbound|support_decision|reply_context|queue_reply|clarify_reply|options_reply|pending_question|claim_staff_reply|authorize_staff_reply|finish_staff_reply|claim_reply|finish_reply|finish_feedback_reply)$/
        .test(route) && init.method === "POST";
    if (target.origin !== base.origin || (!read && !rpc)) {
      throw Error("unexpected server route");
    }
    if (local) target.pathname = route.slice("/rest/v1".length);
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + token);
    if (!local) headers.set("apikey", token);
    return await fetch(target, {
      ...init,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
  };
}
