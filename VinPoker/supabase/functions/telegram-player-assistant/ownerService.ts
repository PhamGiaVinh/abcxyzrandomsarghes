import { createOwnerRuntime } from "./ownerRuntime.ts";
import { createClubTransport } from "./clubTransport.ts";

export function ownerService(
  { origin, token, ...config }: Parameters<typeof createOwnerRuntime>[0] & {
    origin: string;
    token: string;
  },
) {
  const runtime = createOwnerRuntime(
    config,
    createClubTransport(origin, token, "owner"),
  );
  return { webhook: runtime.webhook, tick: runtime.dispatch };
}
