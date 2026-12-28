import { receipt } from "./journey.ts";
Deno.test("six locales, partial recovery and mismatched totals", () => {
  const id = crypto.randomUUID(),
    r = {
      id,
      status: "PARTIALLY_CONFIRMED",
      currency: "VND",
      confirmed_total: 500,
      orders: [
        {
          id: crypto.randomUUID(),
          label: "Twin",
          status: "CONFIRMED",
          price: 500,
        },
        {
          id: crypto.randomUUID(),
          label: "Airport",
          status: "NEEDS_REVIEW",
          price: 80,
        },
      ],
    };
  const seen = new Set<string>();
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"]) {
    const lines = receipt(r, id, locale);
    if (
      lines.length !== 3 || !lines[2].endsWith("500 VND") ||
      !lines[1].includes(r.orders[1].id)
    ) throw Error(locale);
    seen.add(lines[2]);
    if (
      receipt({ ...r, confirmed_total: 580 }, id, locale).join().includes(
        "Twin",
      )
    ) throw Error("bad amount");
  }
  if (seen.size !== 6) throw Error("locale");
});
Deno.test("room cancellation retains the ride and verifies server totals in all locales", () => {
  const id = crypto.randomUUID(),
    room = crypto.randomUUID(),
    ride = crypto.randomUUID();
  const v = {
    id,
    currency: "VND",
    confirmed_total: 580,
    active_total: 80,
    status: "CONFIRMED",
    orders: [
      {
        id: room,
        kind: "room",
        label: "Twin",
        price: 500,
        status: "CONFIRMED",
        cancellation: "CANCELLED",
      },
      {
        id: ride,
        kind: "ride",
        label: "Airport",
        price: 80,
        status: "CONFIRMED",
      },
    ],
  };
  const seen = new Set<string>();
  for (const code of ["vi", "en", "ja", "ko", "th", "zh-CN"]) {
    const lines = receipt(v, id, code);
    if (
      lines.length !== 3 || lines[0].includes("/cancelservice") ||
      !lines[1].includes("/arrival " + ride) || !lines[2].endsWith("80 VND")
    ) throw Error(code);
    seen.add(lines[0]);
    if (receipt({ ...v, active_total: 580 }, id, code).length !== 1) {
      throw Error("stale total");
    }
  }
  if (seen.size !== 6) throw Error("missing translation");
});
