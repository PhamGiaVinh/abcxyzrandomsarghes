// Server-side policy for the two bot transports. SQL remains authoritative for
// actor links, grants, revisions, confirmation, capacity and durable receipts.
// L2 staff drafts and L4 approval happen in VinPoker Web. No bot grants them.
// L5 money, awards, chips, assignments and results stay in native workflows.
export type Binding = { pausedTools?: ReadonlySet<string> } & (
  | { channel: "customer"; club: string; bot: number }
  | { channel: "owner"; club: string; bot: number; customerBot: number }
);

type Scope = "club" | "chat" | "update" | "worker" | "receipt" | "internal";
type Role = "public" | "guest" | "player" | "staff" | "owner" | "worker" | "campaign";
type Gate = "public" | "private" | "linked" | "consent" | "quote" | "approval" | "claim" | "budget";

type Tool = {
  version: 1;
  channel: Binding["channel"];
  level: 0 | 1 | 3 | 4;
  mode: "read" | "draft" | "execute";
  role: Role;
  scope: Scope;
  gate: Gate;
  // Required request fields in addition to the bound club and scope.
  keys: string[];
  event: string;
  disclosure: "public" | "private" | "internal" | "none";
};

// Each group shares the same RPC contract. Read references describe the
// lookup, not a new order. Never include their values in the application log.
const registry = new Map<string, Tool>();
function declare(
  names: string, level: Tool["level"], mode: Tool["mode"], role: Role,
  scope: Scope, gate: Gate, keys: string, event: string, disclosure: Tool["disclosure"] = "none",
) {
  for (const name of names.split(" ")) {
    if (registry.has(name)) throw Error("duplicate assistant tool");
    const channel = name.startsWith("owner_") ? "owner" : "customer";
    registry.set(name, {
      version: 1, channel, level, mode, role, scope, gate,
      keys: keys ? keys.split(" ") : [], event, disclosure,
    });
  }
}

declare("tournaments read_faq", 0, "read", "public", "club", "public", "", "knowledge.source", "public");
declare("pair", 1, "execute", "guest", "chat", "private", "token", "link.confirmation");
declare("direct_begin", 1, "execute", "guest", "chat", "private", "", "turn.reserved");
declare("direct_end", 1, "execute", "guest", "chat", "claim", "token", "turn.released");
declare("route_inbound", 1, "execute", "guest", "update", "private", "key", "support.inbound");
declare("support_decision", 1, "execute", "guest", "update", "consent", "key accept", "support.decision");
declare("reply_context pending_question", 1, "read", "guest", "chat", "private", "message", "support.context");
declare("queue_reply clarify_reply options_reply", 1, "execute", "guest", "update", "private", "key", "reply.queued");
declare("feedback", 1, "execute", "guest", "chat", "private", "message vote", "feedback.vote");
declare("claim_reply claim_staff_reply", 1, "execute", "worker", "worker", "claim", "", "reply.claim", "private");
declare("authorize_staff_reply", 1, "read", "staff", "chat", "claim", "key attempt", "reply.authorization");
declare("finish_reply finish_feedback_reply finish_staff_reply", 1, "execute", "worker", "receipt", "claim", "key attempt", "reply.receipt");
declare("reserve_model settle_model", 1, "execute", "worker", "receipt", "budget", "id", "model.usage");

declare("service_zone", 1, "read", "player", "chat", "linked", "", "journey.timezone", "private");
declare("ticket", 1, "read", "player", "chat", "linked", "reference", "registration.lookup", "private");
declare("quote_ticket fnb_status", 1, "read", "player", "chat", "linked", "quote", "order.lookup", "private");
declare("lookup_accepted", 1, "execute", "player", "chat", "linked", "update message kind", "lookup.receipt");
declare("register_options reentry_options journey_options", 1, "read", "player", "chat", "linked", "sent", "offer.options", "private");
declare("fnb_menu", 1, "read", "player", "chat", "linked", "reference sent", "menu.source", "private");
declare("register_quote reentry_quote", 1, "draft", "player", "chat", "linked", "tour request", "registration.quote", "private");
declare("fnb_quote", 1, "draft", "player", "chat", "linked", "reference request", "food.quote", "private");
declare("journey_quote", 1, "draft", "player", "chat", "linked", "slots request", "journey.quote", "private");
declare("bundle_select", 1, "draft", "player", "chat", "linked", "kind sent", "bundle.selection", "private");
declare("journey_older", 1, "read", "player", "chat", "linked", "sent journey", "journey.lookup", "private");
declare("journey_recent", 1, "read", "player", "chat", "linked", "sent", "journey.lookup", "private");
declare("bundle_status journey_status keep_preview", 1, "read", "player", "chat", "linked", "journey", "journey.lookup", "private");
declare("register_confirm reentry_confirm fnb_confirm", 3, "execute", "player", "chat", "quote", "quote", "order.receipt", "private");
declare("journey_confirm bundle_confirm journey_cancel bundle_cancel", 3, "execute", "player", "chat", "quote", "journey", "journey.receipt", "private");
declare("service_cancel_request", 3, "execute", "player", "chat", "consent", "order submit", "cancellation.request", "private");
declare("keep_journey request_journey_help", 3, "execute", "player", "chat", "consent", "journey offer update", "journey.decision", "private");
declare("arrival_preview", 1, "draft", "player", "chat", "linked", "ride request", "arrival.preview", "private");
declare("arrival_confirm", 3, "execute", "player", "chat", "quote", "id", "arrival.confirmed");
declare("arrival_withdraw", 3, "execute", "player", "chat", "consent", "ride request", "arrival.withdrawn");
declare("reminder_set", 1, "execute", "player", "chat", "consent", "reference enabled message", "reminder.choice");
declare("reminder_claim", 1, "execute", "worker", "worker", "claim", "", "reminder.claim");
declare("reminder_authorize", 1, "read", "worker", "worker", "consent", "attempt", "reminder.authorization", "private");
declare("reminder_finish", 1, "execute", "worker", "worker", "claim", "attempt", "reminder.receipt");

declare("private_react", 1, "execute", "guest", "chat", "private", "parent attempt update", "campaign.reaction");
declare("private_response", 1, "execute", "guest", "chat", "private", "parent reply", "campaign.response");
declare("private_claim", 4, "execute", "campaign", "worker", "approval", "batch", "campaign.claim");
declare("private_claim_due", 4, "execute", "campaign", "worker", "approval", "", "campaign.claim");
declare("private_authorize", 4, "read", "campaign", "chat", "approval", "attempt body", "campaign.authorization", "private");
declare("private_finish", 4, "execute", "campaign", "receipt", "approval", "attempt state", "campaign.receipt");

declare("owner_shifts", 1, "read", "staff", "internal", "linked", "command sent", "shift.lookup", "internal");
declare("owner_subscribe", 1, "execute", "owner", "internal", "consent", "command sent enabled", "digest.preference");
declare("owner_claim", 1, "execute", "owner", "worker", "claim", "", "digest.claim");
declare("owner_authorize", 1, "read", "owner", "internal", "consent", "attempt day revision", "digest.authorization", "internal");
declare("owner_finish", 1, "execute", "owner", "worker", "claim", "attempt", "digest.receipt");

export function botTools() {
  return [...registry].map(([name, tool]) => ({ name, ...tool, keys: [...tool.keys] }));
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Read before initializing either bot. Changes take effect on a coordinated
// restart. A stop never enables a bot or overrides an existing feature gate.
export function readBotStops(env: (key: string) => string | undefined, club: string) {
  const list = (key: string) => {
    const value = env(key)?.trim();
    return value ? value.split(",").map((v) => v.trim()) : [];
  };
  const clubs = list("VP_AI_PAUSED_CLUBS");
  const tools = list("VP_AI_PAUSED_TOOLS");
  if ((env("VP_AI_PAUSED") ?? "false") !== "false" ||
    clubs.some((id) => !uuid.test(id) || id.toLowerCase() === club.toLowerCase()) ||
    tools.some((name) => !registry.has(name))) return null;
  const paused = new Set(tools);
  // A bundle can commit any of these orders inside one database transaction.
  // Preserve status and cancellation even when creation has been suspended.
  if (["register_confirm", "reentry_confirm", "journey_confirm", "fnb_confirm"]
    .some((name) => paused.has(name))) paused.add("bundle_confirm");
  // Stop new claims before a receipt or authorization path becomes unavailable.
  for (const [finalizer, admission] of [
    ["direct_end", "direct_begin"], ["settle_model", "reserve_model"],
    ["finish_reply", "claim_reply"], ["finish_feedback_reply", "claim_reply"],
    ["finish_staff_reply", "claim_staff_reply"], ["authorize_staff_reply", "claim_staff_reply"],
    ["owner_finish", "owner_claim"], ["owner_authorize", "owner_claim"],
    ["reminder_finish", "reminder_claim"], ["reminder_authorize", "reminder_claim"],
    ["private_finish", "private_claim"], ["private_authorize", "private_claim"],
  ]) {
    if (paused.has(finalizer)) paused.add(admission);
  }
  if (paused.has("journey_recent")) paused.add("journey_older");
  if (paused.has("private_claim")) paused.add("private_claim_due");
  return paused;
}

function positive(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

export function permits(binding: Binding, target: URL, init: RequestInit): boolean {
  const calendar = target.pathname === "/rest/v1/tournaments";
  const name = calendar ? "tournaments" :
    /^\/rest\/v1\/rpc\/assistant_([a-z_]+)$/.exec(target.pathname)?.[1];
  const tool = name && registry.get(name);
  if (!name || !tool || tool.channel !== binding.channel ||
    binding.pausedTools?.has(name) || !binding.club.trim() || !positive(binding.bot)) return false;
  if (calendar) {
    const clubs = target.searchParams.getAll("club_id");
    return init.method === "GET" && clubs.length === 1 && clubs[0] === "eq." + binding.club;
  }
  if (name === "tournaments" || init.method !== "POST" || target.search || typeof init.body !== "string") return false;
  let args;
  try {
    args = JSON.parse(init.body);
  } catch {
    return false;
  }
  if (args?.p_club !== binding.club || ("p_bot" in args && args.p_bot !== binding.bot)) return false;
  const scope = tool.scope;
  if (scope === "update") {
    if (typeof args.p_key !== "string" || !args.p_key.startsWith(binding.bot + ":") ||
      !/^\d+:\d+$/.test(args.p_key)) return false;
  } else if (scope !== "club" && scope !== "receipt" && args.p_bot !== binding.bot) return false;
  if (scope === "internal" &&
    (binding.channel !== "owner" || args.p_customer_bot !== binding.customerBot)) return false;
  if (["chat", "internal", "update"].includes(scope) && !positive(args.p_chat)) return false;
  if (tool.level === 3 && (tool.role !== "player" || !["quote", "consent"].includes(tool.gate))) return false;
  if (tool.level === 4 && (tool.role !== "campaign" || tool.gate !== "approval")) return false;
  return tool.keys.every((key) => {
    const value = args["p_" + key];
    if (["accept", "enabled", "submit"].includes(key)) return typeof value === "boolean";
    if (tool.level === 3 && ["id", "ride", "quote", "order", "journey"].includes(key)) {
      return typeof value === "string" && uuid.test(value);
    }
    if (key === "slots") return Array.isArray(value) && value.length > 0;
    return typeof value === "string" ? value.trim().length > 0 : Number.isSafeInteger(value);
  });
}
