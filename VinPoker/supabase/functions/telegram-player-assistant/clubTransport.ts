import { type Binding, permits } from "./toolRegistry.ts";

// Bind in server code only. The URL and credentials come from trusted config.
export function createClubTransport(
  origin: string,
  token: string,
  binding: Binding,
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
    if (target.origin !== base.origin || !permits(binding, target, init)) {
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
