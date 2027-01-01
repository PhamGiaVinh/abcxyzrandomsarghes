import { receipt } from "./journey.ts";
Deno.test("expired bookings offer a fresh quote without suggesting that a seat was held", () => {
  const id = crypto.randomUUID(), replies = new Set<string>();
  for (const code of ["vi","en","ja","ko","th","zh-CN"]) {
    const [text] = receipt({id,status:"EXPIRED"},id,code);
    if (!text.includes("/book") || text.includes("/arrival")) throw Error(code);
    replies.add(text);
  }
  if (replies.size!==6) throw Error("expired translations");
});
const roomTerms = {
  kind: "room", resource: crypto.randomUUID(),
  slots: [
    { id: crypto.randomUUID(), start: 1893456000, price: 200 },
    { id: crypto.randomUUID(), start: 1893542400, price: 300 },
  ],
};
const rideTerms = {
  kind: "ride", resource: crypto.randomUUID(),
  slots: [{ id: crypto.randomUUID(), start: 1893459600, price: 80 }],
};
Deno.test("only verified stock loss offers reselection, in all six languages", () => {
  const id = crypto.randomUUID();
  const ride = { ...rideTerms, id: crypto.randomUUID(), label: "Airport", price: 80,
    status: "NEEDS_REVIEW", reason: "SOLD_OUT" };
  const draft = { id, orders: [ride], status: "DRAFT", confirmed_total: 0, currency: "VND" };
  for (const code of ["vi", "en", "ja", "ko", "th", "zh-CN"]) {
    const lines = receipt(draft, id, code);
    if (lines[0].includes("VND") || !lines[0].includes(ride.id) || !lines[0].includes("/book") || !lines[1]?.includes("0 VND")) {
      throw Error(code);
    }
    for (const patch of [{ status: "NEEDS_REVIEW" }, { orders: [{ ...ride, reason: null }] },
      { status: "CONFIRMED", confirmed_total: 80, orders: [{ ...ride, status: "CONFIRMED" }] }]) {
      if (receipt({ ...draft, ...patch }, id, code).length !== 1) throw Error("conflict");
    }
  }
});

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
          ...roomTerms,
          label: "Twin",
          status: "CONFIRMED",
          price: 500,
        },
        {
          id: crypto.randomUUID(),
          ...rideTerms,
          label: "Airport",
          status: "NEEDS_REVIEW",
          price: 80,
        },
      ],
    };
  for (const patch of [
    { kind: "unknown" }, { resource: null }, { slots: [] },
    { slots: [{ ...roomTerms.slots[0], price: 499 }] },
    { slots: [{ ...rideTerms.slots[0], price: 500 }] },
    { slots: [{ ...roomTerms.slots[0], price: 500, start: -1 }] },
  ]) {
    const orders = [{ ...r.orders[0], ...patch }, r.orders[1]];
    if (receipt({ ...r, orders }, id, "vi").length !== 1) throw Error("invalid recovery");
  }
  const seen = new Set<string>();
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"]) {
    const lines = receipt(r, id, locale);
    if (
      lines.length !== 3 || !lines[2].endsWith("500 VND") ||
      !lines[0].includes("🏨 500 VND") || lines[1].includes("VND") ||
      !lines[0].includes("2030-01-01 00:00 UTC") ||
      !lines[0].includes("2030-01-02 00:00 UTC") ||
      !lines[1].includes("2030-01-01 01:00 UTC") || !lines[1].includes(r.orders[1].id)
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
        ...roomTerms,
        label: "Twin",
        price: 500,
        status: "CONFIRMED",
        cancellation: "CANCELLED",
      },
      {
        id: ride,
        ...rideTerms,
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
      lines[0].includes("VND") || !lines[1].includes("🚐 80 VND") ||
      !lines[1].includes("/arrival " + ride) || !lines[2].endsWith("80 VND")
    ) throw Error(code);
    const short = receipt(v, id, code, undefined, "compact");
    if (short.length !== 5 || !lines[0].startsWith("Twin · " + short[0] + "\n") ||
      short[1] !== "🏨 " + room || !lines[1].startsWith("Airport · " + short[2] + "\n") ||
      short[3] !== "🚐 " + ride + " · 80 VND" || short[4] !== lines[2]) {
      throw Error("compact cancellation " + code);
    }
    for (const patch of [{ active_total:580 }, { confirmed_total:80 },
      { orders:[v.orders[0], {...v.orders[1], id:room}] }]) {
      const rejected = receipt({...v,...patch}, id, code, undefined, "compact");
      if (rejected.length !== 1 || rejected[0].includes(room) || rejected[0].includes("VND")) {
        throw Error("conflicting compact receipt " + code);
      }
    }
    seen.add(lines[0]);
    if (receipt({ ...v, active_total: 580 }, id, code).length !== 1) {
      throw Error("stale total");
    }
  }
  if (seen.size !== 6) throw Error("missing translation");
});
