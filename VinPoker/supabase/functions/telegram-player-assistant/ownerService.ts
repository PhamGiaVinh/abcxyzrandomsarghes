import { createOwnerRuntime } from "./ownerRuntime.ts";
import { createClubTransport } from "./clubTransport.ts";

export function ownerService(
  { origin, token, pausedTools, ...config }: Parameters<typeof createOwnerRuntime>[0] & {
    origin: string;
    token: string;
    pausedTools?: ReadonlySet<string>;
  },
) {
  let stopped = false;
  const active = new Set<Promise<unknown>>();
  function track<T>(work: Promise<T>) {
    active.add(work);
    const clear = () => active.delete(work);
    work.then(clear, clear);
    return work;
  }
  const runtime = createOwnerRuntime(
    { ...config, enabled: () => !stopped && config.enabled() },
    createClubTransport(origin, token, {
      channel: "owner", club: config.club, bot: config.bot.botInfo.id, customerBot: config.customerBot, pausedTools,
    }),
  );
  return {
    webhook: (req: Request) => track(runtime.webhook(req)),
    tick: () => pausedTools?.has("owner_claim")
      ? Promise.resolve("disabled" as const)
      : track(runtime.dispatch()),
    async stop() {
      stopped = true;
      await Promise.allSettled(active);
    },
  };
}
