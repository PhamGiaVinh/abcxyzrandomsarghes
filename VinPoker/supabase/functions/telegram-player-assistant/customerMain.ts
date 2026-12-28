import { Bot } from "grammy";
import { createCustomerRuntime } from "./customerRuntime.ts";

type Env = (key: string) => string | undefined;
export async function customerService(
  env: Env,
  makeBot = (token: string) => new Bot(token),
) {
  const flag = (key: string) => () =>
    env("VP_CUSTOMER_" + key + "_ENABLED") === "true";
  const enabled = () => env("VP_CUSTOMER_ENABLED") === "true";
  if (!enabled()) return null;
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
  const bot = makeBot(required("VP_CUSTOMER_BOT_TOKEN"));
  await bot.init();
  if (bot.botInfo.id !== customer) throw Error("wrong customer bot");
  const campaigns = flag("PRIVATE_CAMPAIGNS");
  const app = createCustomerRuntime({
    bot,
    origin,
    token,
    clubId,
    secret,
    enabled,
    registrationEnabled: flag("REGISTRATION"),
    reentryEnabled: flag("REENTRY"),
    menuEnabled: flag("MENU"),
    foodOrdersEnabled: flag("FOOD_ORDERS"),
    journeyEnabled: flag("JOURNEY"),
    bundleEnabled: flag("BUNDLE"),
    privateCampaignsEnabled: campaigns,
  });
  return {
    handle(req: Request) {
      return new URL(req.url).pathname === "/telegram/customer"
        ? app.webhook(req)
        : new Response(null, { status: 404 });
    },
    async run(signal: AbortSignal) {
      async function replies() {
        while (!signal.aborted && enabled()) {
          await app.dispatchOne();
          if (signal.aborted || !enabled()) break;
          await app.dispatchStaffOne();
          if (!signal.aborted) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
      }
      await Promise.all([
        replies(),
        ...(campaigns() ? [app.runPrivateSchedule(signal)] : []),
      ]);
    },
  };
}

if (import.meta.main) {
  try {
    const service = await customerService((key) => Deno.env.get(key));
    if (service) {
      const stop = new AbortController();
      const server = Deno.serve({
        hostname: "127.0.0.1",
        port: 8090,
        signal: stop.signal,
      }, service.handle);
      try {
        await Promise.race([server.finished, service.run(stop.signal)]);
      } finally {
        stop.abort();
      }
    }
  } catch {
    console.error(
      "Customer bot stopped. Check configuration and pending deliveries.",
    );
    Deno.exit(1);
  }
}
