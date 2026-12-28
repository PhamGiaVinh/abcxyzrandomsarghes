import { createCustomerWebhook } from "./webhook.ts";
import { tournamentReader } from "./tournamentReader.ts";

// Only bind to an authenticated, fixed-origin server transport.
export function createServerWebhook(
  config: Omit<
    Parameters<typeof createCustomerWebhook>[0],
    "loadArticles" | "readSchedule"
  >,
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  return createCustomerWebhook({
    ...config,
    readSchedule: tournamentReader((path) =>
      request(path, { method: "GET", cache: "no-store" })
    ),
    async loadArticles(clubId) {
      const response = await request("/rest/v1/rpc/assistant_read_faq", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p_club: clubId }),
      });
      if (!response.ok) throw Error("FAQ unavailable");
      const rows = await response.json();
      if (
        !Array.isArray(rows) ||
        rows.some((row) =>
          row?.clubId !== clubId || row.visibility !== "public"
        )
      ) throw Error("invalid FAQ projection");
      return rows;
    },
  });
}
