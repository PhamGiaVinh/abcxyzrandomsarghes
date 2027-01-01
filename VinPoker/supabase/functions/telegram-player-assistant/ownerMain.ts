import { Bot } from "grammy";
import { ownerService } from "./ownerService.ts";
import { readBotStops } from "./toolRegistry.ts";

export function scheduleOwnerDispatch(
  tick: ReturnType<typeof ownerService>["tick"],
  signal?: AbortSignal,
) {
  // Poll after the five-minute DB snapshot tick. Late snapshots are picked up next run.
  return Deno.cron(
    "VinPoker owner daily dispatch",
    "1-59/5 * * * *",
    { signal },
    async () => {
      try {
        const state = await tick();
        if (state !== "empty") console.info("owner delivery", state);
      } catch {
        throw Error("owner delivery requires reconciliation");
      }
    },
  );
}

// Separate long-running Deno service. Bind loopback behind a trusted HTTPS proxy.
// A scheduled callback is never exposed as a public HTTP route.
export function startOwnerService() {
  function required(key: string) {
    const value = Deno.env.get(key)?.trim();
    if (!value) throw Error("missing internal bot configuration: " + key);
    return value;
  }
  const enabled = () => Deno.env.get("VP_OWNER_ENABLED") === "true";
  if (!enabled()) throw Error("internal bot disabled");
  const club = required("VP_OWNER_CLUB");
  const pausedTools = readBotStops((key) => Deno.env.get(key), club);
  if (!pausedTools) return;
  const origin = required("SUPABASE_URL");
  const internal = Number(required("VP_OWNER_BOT_ID"));
  const customerBot = Number(required("VP_CUSTOMER_BOT_ID"));
  const secret = required("VP_OWNER_WEBHOOK_SECRET");
  const token = required("SUPABASE_SERVICE_ROLE_KEY");
  const bot = new Bot(required("VP_OWNER_BOT_TOKEN"));
  if (
    !origin.startsWith("https://") || !Number.isSafeInteger(internal) ||
    internal <= 0 || internal === customerBot ||
    !Number.isSafeInteger(customerBot) || customerBot <= 0 ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(club)
  ) throw Error("invalid internal bot configuration");
  return (async () => {
    await bot.init();
    if (bot.botInfo.id !== internal) throw Error("wrong internal bot");
    const service = ownerService({
      origin,
      pausedTools,
      token,
      bot,
      club,
      secret,
      enabled,
      customerBot,
      shiftsEnabled: () => Deno.env.get("VP_STAFF_SHIFTS_ENABLED") === "true",
    });
    const stop = new AbortController();
    const server = Deno.serve(
      { hostname: "127.0.0.1", port: 8091 },
      (req) =>
        new URL(req.url).pathname === "/telegram/owner"
          ? service.webhook(req)
          : new Response(null, { status: 404 }),
    );
    const shutdown = () => {
      // Close admission synchronously. The existing claim may still need its receipt.
      void service.stop();
      stop.abort();
    };
    const signals: Deno.Signal[] = Deno.build.os === "windows"
      ? ["SIGINT", "SIGBREAK"]
      : ["SIGINT", "SIGTERM"];
    for (const signal of signals) Deno.addSignalListener(signal, shutdown);
    try {
      const scheduled = scheduleOwnerDispatch(service.tick, stop.signal);
      await Promise.race([scheduled, server.finished]);
    } finally {
      shutdown();
      await Promise.allSettled([server.shutdown(), service.stop()]);
      for (const signal of signals) Deno.removeSignalListener(signal, shutdown);
    }
  })();
}
if (import.meta.main) {
  try {
    await startOwnerService();
  } catch {
    console.error(
      "Internal bot stopped. Check configuration and runtime availability.",
    );
    Deno.exit(1);
  }
}
