import { createOwnerRuntime } from "./ownerRuntime.ts";
import { createClubTransport } from "./clubTransport.ts";

export function ownerService(
  { origin, token, ...config }: Parameters<typeof createOwnerRuntime>[0] & {
    origin: string;
    token: string;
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
    createClubTransport(origin, token, "owner"),
  );
  return {
    webhook: (req: Request) => track(runtime.webhook(req)),
    tick: () => track(runtime.dispatch()),
    async stop() {
      stopped = true;
      await Promise.allSettled(active);
    },
  };
}
