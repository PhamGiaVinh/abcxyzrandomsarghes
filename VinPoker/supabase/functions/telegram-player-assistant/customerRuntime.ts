import { createPrivateSender, pollPrivateSchedule } from "./privateSender.ts";
import { createServerWebhook } from "./serverWebhook.ts";
import { createReplyWorker } from "./replyWorker.ts";
import { createClubTransport } from "./clubTransport.ts";

type Config = Parameters<typeof createServerWebhook>[0] & {
  origin: string;
  token: string;
  enabled: () => boolean;
  privateCampaignsEnabled?: () => boolean;
};

// One dedicated customer bot per binding. Expose only webhook to Telegram.
// The private worker is invoked independently by the server.
export function createCustomerRuntime(
  { origin, token, enabled, privateCampaignsEnabled, ...config }: Config,
) {
  const request = createClubTransport(origin, token);
  const handle = createServerWebhook(config, request);
  const worker = createReplyWorker(config.bot, config.clubId, request, enabled);
  const campaignsOn = () =>
    enabled() === true && privateCampaignsEnabled?.() === true;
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
          () => !signal.aborted && campaignsOn(),
        );
        await pollPrivateSchedule(poll, signal);
      } finally {
        running = false;
      }
    },
    async dispatchStaffOne() {
      if (enabled() !== true) return "disabled";
      return await worker.dispatchStaffOne();
    },
    async dispatchOne() {
      if (enabled() !== true) return "disabled";
      return await worker.dispatchOne();
    },
  };
}
