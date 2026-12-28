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
