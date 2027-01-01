import { Bot } from "grammy";
import { createCustomerRuntime } from "./customerRuntime.ts";
import { readBotStops } from "./toolRegistry.ts";

type Env = (key: string) => string | undefined;
export async function customerService(
  env: Env,
  // Direct replies start within 90s of the two-minute server reservation.
  makeBot = (token: string) => new Bot(token, { client: { timeoutSeconds: 20 } }),
) {
  const flag = (key: string) => () =>
    env("VP_CUSTOMER_" + key + "_ENABLED") === "true";
  // One service instance owns one worker lifetime. A restart needs fresh bindings.
  const lifetime = new AbortController();
  let started = false;
  const enabled = () => !lifetime.signal.aborted && env("VP_CUSTOMER_ENABLED") === "true";
  if (!enabled()) return null;
  const pausedTools = readBotStops(env, env("VP_CUSTOMER_CLUB")?.trim() ?? "");
  if (!pausedTools) return null;
  function required(key: string) {
    const value = env(key)?.trim();
    if (!value) throw Error("missing customer configuration: " + key);
    return value;
  }
  const origin = required("SUPABASE_URL");
  const token = required("SUPABASE_SERVICE_ROLE_KEY");
  const clubId = required("VP_CUSTOMER_CLUB");
  const secret = required("VP_CUSTOMER_WEBHOOK_SECRET");
  const customer = Number(required("VP_CUSTOMER_BOT_ID"));
  const owner = Number(required("VP_OWNER_BOT_ID"));
  if (
    !origin.startsWith("https://") || customer === owner ||
    ![customer, owner].every((n) => Number.isSafeInteger(n) && n > 0) ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(clubId)
  ) throw Error("invalid customer configuration");
  const modelEnabled = flag("MODEL");
  function readTariff() {
    const model = required("VP_CUSTOMER_MODEL_NAME");
    function rate(key: string) {
      const raw = required("VP_CUSTOMER_MODEL_" + key);
      if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
        throw Error("invalid local tariff");
      }
      return Number(raw);
    }
    const maxMicros = rate("MAX_MICROS");
    const promptNano = rate("PROMPT_NANO");
    const completionNano = rate("COMPLETION_NANO");
    if (
      !/^[A-Za-z0-9_./:-]{1,128}$/.test(model) || !maxMicros ||
      (!promptNano && !completionNano)
    ) throw Error("invalid local tariff");
    return { model, maxMicros, promptNano, completionNano };
  }
  const localTariff = modelEnabled() ? readTariff() : undefined;
  const bot = makeBot(required("VP_CUSTOMER_BOT_TOKEN"));
  await bot.init();
  if (bot.botInfo.id !== customer) throw Error("wrong customer bot");
  // Existing reply queues inherit the bot switch unless explicitly configured.
  // A malformed override must never start sending.
  const repliesEnabled = (lane: "AUTO" | "STAFF") => () =>
    (env("VP_CUSTOMER_" + lane + "_REPLIES_ENABLED") ?? "true") === "true";
  const campaigns = flag("PRIVATE_CAMPAIGNS");
  const reminders = flag("REMINDERS");
  // A stopped sender requires reconciliation and restart. Keep withdrawals available.
  let reminderWorkerReady = false;
  const app = createCustomerRuntime({
    bot,
    pausedTools,
    origin,
    token,
    clubId,
    secret,
    enabled,
    localTariff,
    modelEnabled,
    lookupMetricsEnabled: flag("LOOKUP_METRICS"),
    ticketEnabled: flag("TICKET"),
    remindersEnabled: reminders,
    reminderEnrollmentEnabled: () => reminderWorkerReady,
    pairEnabled: flag("PAIR"),
    registrationEnabled: flag("REGISTRATION"),
    reentryEnabled: flag("REENTRY"),
    menuEnabled: flag("MENU"),
    foodOrdersEnabled: flag("FOOD_ORDERS"),
    journeyEnabled: flag("JOURNEY"),
    bundleEnabled: flag("BUNDLE"),
    privateCampaignsEnabled: campaigns,
    autoRepliesEnabled: repliesEnabled("AUTO"),
    staffRepliesEnabled: repliesEnabled("STAFF"),
  });
  const inFlight = new Set<Promise<Response>>();
  return {
    handle(req: Request) {
      if (new URL(req.url).pathname !== "/telegram/customer") return new Response(null, { status: 404 });
      const pending = app.webhook(req);
      inFlight.add(pending);
      const release = () => inFlight.delete(pending);
      pending.then(release, release);
      return pending;
    },
    async run(shutdown: AbortSignal) {
      if (started) throw Error("Customer service already started");
      started = true;
      const close = () => lifetime.abort();
      if (shutdown.aborted) close();
      else shutdown.addEventListener("abort", close, { once: true });
      const signal = lifetime.signal;
      async function replies() {
        // Keep the original dispatch order. Never reclaim an uncertain delivery.
        let customerActive = true, staffActive = true;
        while (!signal.aborted && enabled()) {
          if (customerActive) {
            try {
              await app.dispatchOne();
            } catch {
              if (signal.aborted || !enabled()) return;
              customerActive = false;
              console.error(
                "Customer reply worker stopped. Reconcile pending deliveries before restart.",
              );
            }
          }
          if (signal.aborted || !enabled()) break;
          if (staffActive) {
            try {
              await app.dispatchStaffOne();
            } catch {
              if (signal.aborted || !enabled()) return;
              staffActive = false;
              console.error(
                "Staff reply worker stopped. Reconcile pending deliveries before restart.",
              );
            }
          }
          if (!customerActive && !staffActive) {
            throw Error("Support delivery unavailable");
          }
          if (!signal.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
      }
      async function scheduledReminders() {
        reminderWorkerReady = true;
        while (enabled() && reminders()) {
          try {
            await app.dispatchReminder();
          } catch {
            reminderWorkerReady = false;
            console.error("Reminder worker stopped. Reconcile pending receipts before restart.");
            return;
          }
          if (!signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        reminderWorkerReady = false;
      }
      const workers = [
        replies(),
        ...(reminders() ? [scheduledReminders()] : []),
        ...(campaigns()
          ? [
            app.runPrivateSchedule(signal).catch(() => {
              // Leave uncertain attempts for reconciliation. Never replay on a worker error.
              if (!signal.aborted) {
                console.error(
                  "Private campaign worker stopped. Reconcile pending deliveries before restart.",
                );
              }
            }),
          ]
          : []),
      ];
      try {
        await Promise.all(workers);
      } finally {
        close();
        shutdown.removeEventListener("abort", close);
        // Stop admission before draining private sends, their receipts and turn releases.
        await Promise.allSettled([...workers, ...inFlight]);
      }
    },
  };
}

export function serveCustomerWebhook(
  handle: (req: Request) => Response | Promise<Response>,
  signal: AbortSignal,
  port = 8090,
) {
  // An abrupt listener abort can drop the HTTP acknowledgement after a private
  // message was sent. Stop accepting connections and flush active responses.
  const server = Deno.serve({ hostname: "127.0.0.1", port }, handle);
  const close = () => { void server.shutdown().catch(() => { /* observed via server.finished */ }); };
  if (signal.aborted) close();
  else signal.addEventListener("abort", close, { once: true });
  return server;
}

if (import.meta.main) {
  try {
    const service = await customerService((key) => Deno.env.get(key));
    if (service) {
      const stop = new AbortController();
      const server = serveCustomerWebhook(service.handle, stop.signal);
      const shutdown = () => stop.abort();
      const signals: Deno.Signal[] = Deno.build.os === "windows"
        ? ["SIGINT", "SIGBREAK"]
        : ["SIGINT", "SIGTERM"];
      for (const signal of signals) Deno.addSignalListener(signal, shutdown);
      const workers = service.run(stop.signal);
      try {
        await Promise.race([server.finished, workers]);
      } finally {
        stop.abort();
        await Promise.allSettled([server.finished, workers]);
        for (const signal of signals) Deno.removeSignalListener(signal, shutdown);
      }
    }
  } catch {
    console.error(
      "Customer bot stopped. Check configuration and pending deliveries.",
    );
    Deno.exit(1);
  }
}
