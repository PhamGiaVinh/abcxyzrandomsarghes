import { createPrivateSender, pollPrivateSchedule } from "./privateSender.ts";
import { createServerWebhook } from "./serverWebhook.ts";
import { createReplyWorker } from "./replyWorker.ts";
import { createClubTransport } from "./clubTransport.ts";
import { sendReminder } from "./reminder.ts";
import { bindDirectTurn } from "./directTurn.ts";

type Config = Parameters<typeof createServerWebhook>[0] & {
  origin: string;
  token: string;
  enabled: () => boolean;
  pausedTools?: ReadonlySet<string>;
  privateCampaignsEnabled?: () => boolean;
  autoRepliesEnabled?: () => boolean;
  staffRepliesEnabled?: () => boolean;
};

// One dedicated customer bot per binding. Expose only webhook to Telegram.
// The private worker is invoked independently by the server.
export function createCustomerRuntime(
  { origin, token, enabled, pausedTools, privateCampaignsEnabled, autoRepliesEnabled, staffRepliesEnabled, ...config }: Config,
) {
  const request = createClubTransport(origin, token, {
    channel: "customer", club: config.clubId, bot: config.bot.botInfo.id, pausedTools,
  });
  const active = (tool?: () => boolean) => () =>
    enabled() === true && tool?.() === true;
  bindDirectTurn(config.bot, config.clubId, enabled, request);
  const handle = createServerWebhook({
    ...config,
    async serviceZone(chat) {
      if (!enabled() || config.journeyEnabled?.() !== true || pausedTools?.has("service_zone")) return;
      try {
        const response = await request("/rest/v1/rpc/assistant_service_zone", {
          method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ p_club: config.clubId, p_bot: config.bot.botInfo.id, p_chat: chat }),
        });
        const zone = response.ok ? await response.json() : null;
        return typeof zone === "string" && zone.trim() ? zone.trim() : undefined;
      } catch {
        // Keep explicit UTC when the optional reader is unavailable.
        return;
      }
    },
    feedbackEnabled: enabled,
    campaignTrackingEnabled: active(privateCampaignsEnabled),
    modelEnabled: () => enabled() === true && (config.modelEnabled?.() ?? true),
    // Keep the independent metrics switch for receipts of replies already accepted.
    lookupMetricsEnabled: config.lookupMetricsEnabled,
    ticketEnabled: active(config.ticketEnabled),
    remindersEnabled: active(config.remindersEnabled),
    reminderEnrollmentEnabled: () => !pausedTools?.has("reminder_claim") &&
      !pausedTools?.has("reminder_set") && (config.reminderEnrollmentEnabled?.() ?? true),
    pairEnabled: active(config.pairEnabled),
    registrationEnabled: active(config.registrationEnabled),
    reentryEnabled: active(config.reentryEnabled),
    menuEnabled: active(config.menuEnabled),
    foodOrdersEnabled: active(config.foodOrdersEnabled),
    bundleEnabled: active(config.bundleEnabled),
    journeyEnabled: active(config.journeyEnabled),
  }, (path, init) => {
    // Only finish already incurred model usage or an accepted private lookup.
    // Both still pass through the club transport and per-tool pauses.
    if (enabled() !== true && path !== "/rest/v1/rpc/assistant_settle_model" &&
      path !== "/rest/v1/rpc/assistant_lookup_accepted") {
      return Promise.resolve(new Response(null, { status: 503 }));
    }
    return request(path, init);
  });
  const worker = createReplyWorker(config.bot, config.clubId, request, (lane) => {
    const check = lane === "staff" ? staffRepliesEnabled : autoRepliesEnabled;
    const claim = lane === "staff" ? "claim_staff_reply" : "claim_reply";
    return enabled() === true && !pausedTools?.has(claim) && (check === undefined || check() === true);
  });
  const campaignsOn = () =>
    enabled() === true && !pausedTools?.has("private_claim") && privateCampaignsEnabled?.() === true;
  const remindersOn = active(config.remindersEnabled);
  const dispatch = createPrivateSender(
    config.bot,
    config.clubId,
    request,
    campaignsOn,
  );
  let running = false;
  return {
    webhook(req: Request) {
      if (enabled() !== true) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      return handle(req);
    },
    dispatchPrivateOne: (batch: string) => dispatch(batch),
    async runPrivateSchedule(signal: AbortSignal) {
      if (running) throw Error("private schedule already running");
      running = true;
      try {
        const poll = createPrivateSender(
          config.bot,
          config.clubId,
          request,
          () => !signal.aborted && !pausedTools?.has("private_claim_due") && campaignsOn(),
        );
        await pollPrivateSchedule(poll, signal);
      } finally {
        running = false;
      }
    },
    dispatchReminder: () => sendReminder(
      config.bot, config.clubId, () => !pausedTools?.has("reminder_claim") && remindersOn(), request,
    ),
    dispatchStaffOne: worker.dispatchStaffOne,
    dispatchOne: worker.dispatchOne,
  };
}
