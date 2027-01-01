import { localSelector } from "./localSelector.ts";
import type { Selector } from "./publicKnowledge.ts";

// Trusted server configuration only. Internal USD nanorates per token, rounded
// up once per call to USD millionths. No hosted endpoint or default tariff.
export type LocalTariff = {
  model: string;
  maxMicros: number;
  promptNano: number;
  completionNano: number;
};
type Requester = (path: string, init: RequestInit) => Promise<Response>;
function valid(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}
async function requestId(club: string, key: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify(["concierge", club.toLowerCase(), key]),
      ),
    ),
  );
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes.slice(0, 16),
    (n, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + n.toString(16).padStart(2, "0"),
  ).join("");
}

export function budgetSelector(
  club: string,
  key: string,
  tariff: LocalTariff,
  rpc: Requester,
  inference: Requester = fetch,
  enabled: () => boolean = () => true,
): Selector {
  const { model, maxMicros, promptNano, completionNano } = tariff;
  return localSelector(model, async (url, init) => {
    if (
      !valid(maxMicros) || !maxMicros || !valid(promptNano) ||
      !valid(completionNano) ||
      (!promptNano && !completionNano) || !/^\d+:\d+$/.test(key)
    ) throw Error("invalid tariff or key");
    const id = await requestId(club, key);
    async function record(action: string, args: Record<string, unknown>) {
      const response = await rpc(
        "/rest/v1/rpc/assistant_" + action + "_model",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ p_club: club, p_id: id, ...args }),
        },
      );
      if (!response.ok || await response.json() !== true) {
        throw Error("cost control refused");
      }
    }
    if (enabled() !== true) throw Error("disabled before reservation");
    await record("reserve", {
      p_dept: "concierge",
      p_max: maxMicros,
      p_model: model,
      p_prompt_nano: promptNano,
      p_completion_nano: completionNano,
    });
    if (init.signal?.aborted || enabled() !== true) {
      await record("settle", { p_actual: 0, p_prompt_tokens: 0, p_completion_tokens: 0 });
      throw Error("cancelled before inference");
    }
    const response = await inference(url, init);
    if (!response.ok) return response;
    const result = await response.json();
    const usage = result?.usage;
    if (
      result?.model !== model || !valid(usage?.prompt_tokens) ||
      !valid(usage?.completion_tokens) || !valid(usage?.total_tokens) ||
      usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens ||
      usage.total_tokens === 0
    ) {
      throw Error("unverified model usage");
    }
    const nano = BigInt(promptNano) * BigInt(usage.prompt_tokens) +
      BigInt(completionNano) * BigInt(usage.completion_tokens);
    const actual = Number((nano + 999n) / 1000n);
    if (!valid(actual)) throw Error("usage out of range");
    await record("settle", {
      p_actual: actual,
      p_prompt_tokens: usage.prompt_tokens,
      p_completion_tokens: usage.completion_tokens,
    });
    if (enabled() !== true) throw Error("disabled after inference");
    return Response.json(result);
  });
}
