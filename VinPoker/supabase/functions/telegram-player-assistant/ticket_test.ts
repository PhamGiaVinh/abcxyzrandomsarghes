import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("private ticket uses server evidence only", async () => {
  const bot = new Bot("fixture", {
    botInfo: {
      id: 12,
      is_bot: true,
      first_name: "Fixture",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  const sent: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      !("protect_content" in payload) || !payload.protect_content
    ) throw Error("privacy");
    sent.push(String(payload.text));
    return Promise.resolve({ ok: true, result: { message_id: 1 } }) as never;
  });
  let calls = 0;
  const handle = createServerWebhook(
    { bot, clubId: "A", secret: "local", ticketEnabled: () => true },
    (path, init) => {
      const b = JSON.parse(String(init.body));
      if (
        !path.endsWith("assistant_ticket") || b.p_club !== "A" ||
        b.p_bot !== 12 || b.p_chat !== 81 ||
        b.p_reference !==
          (calls === 1 ? "REENTRY-12345678" : "VINREG12345678") ||
        b.p_sent !== 123
      ) throw Error("scope");
      calls++;
      return Promise.resolve(Response.json(
        calls === 1
          ? {
            registration: "pending",
            payment: "paid_waiting_seat",
            seat: "waiting",
            seatNumber: 8,
            tableNumber: 9,
          }
          : calls === 2
          ? {
            registration: "confirmed",
            payment: "confirmed",
            seat: "current",
            seatNumber: 8,
            tableNumber: 9,
          }
          : null,
      ));
    },
  );
  for (
    const [i, text] of [
      "/ticket vinreg12345678",
      "REENTRY-12345678",
      "/ticket VINREG12345678",
      "/ticket ???",
    ].entries()
  ) {
    const res = await handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
        body: JSON.stringify({
          update_id: i,
          message: {
            chat: { id: 81, type: "private" },
            from: { id: 81, is_bot: false, language_code: "vi" },
            text,
            date: 123,
          },
        }),
      }),
    );
    if (!res.ok) throw Error("routing");
  }
  if (
    calls !== 3 || sent.length !== 4 || !sent[0].includes("đủ") ||
    sent[0].includes("8") || !sent[1].includes("9") || !sent[1].includes("8") ||
    sent[2].includes("8")
  ) throw Error("unsafe answer");
});
import { ticketText } from "./ticket.ts";
Deno.test("six locales distinguish review, refunds, prior entries and current seats", () => {
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"] as const) {
    const row = {
      registration: "confirmed",
      payment: "confirmed",
      seat: "current",
      tableNumber: 427,
      seatNumber: 6,
    };
    const labels = new Set<string>();
    for (
      const override of [
        { payment: "refunded" },
        { registration: "cancelled" },
        { seat: "review" },
        {
          registration: "pending",
          seat: "waiting",
          payment: "paid_waiting_seat",
        },
        { registration: "pending", payment: "partial", seat: "unverified" },
        { registration: "pending", payment: "unverified", seat: "unverified" },
      ]
    ) {
      const label = ticketText(locale, { ...row, ...override });
      if (!label || label.includes("427")) throw Error(locale);
      labels.add(label);
    }
    if (labels.size !== 6 || !ticketText(locale, row).includes("427")) {
      throw Error(locale);
    }
  }
});

Deno.test("collection and seat evidence remain independent in six languages", () => {
  for (const locale of ["vi", "en", "ja", "ko", "th", "zh-CN"] as const) {
    const current = {
      registration: "confirmed",
      payment: "confirmed",
      seat: "current",
      tableNumber: 427,
      seatNumber: 6,
    };
    const review = ticketText(locale, {
      registration: "pending",
      payment: "paid_review",
    });
    for (const collection of ["unverified", "partial", "review"]) {
      const text = ticketText(locale, {
        ...current,
        collection,
        payment: "paid_review",
      });
      if (!text.includes("427") || !text.includes(review)) throw Error(locale);
      const pending = ticketText(locale, {
        registration: "pending",
        payment: "paid_waiting_seat",
        seat: "waiting",
        collection,
      });
      if (pending !== review) throw Error("contradictory collection " + locale);
    }
    for (const collection of ["matched", "no_charge"]) {
      if (
        ticketText(locale, { ...current, collection }) !==
          ticketText(locale, current)
      ) throw Error(locale);
    }
  }
});

Deno.test("T182 partial receipt displays only complete server amounts in six locales", () => {
  const row = {
    registration: "pending",
    payment: "partial",
    collection: "partial",
    seat: "unverified",
    received: "400000",
    remaining: "600000",
  };
  for (const locale of ["vi", "en", "zh-CN", "ja", "ko", "th"] as const) {
    const text = ticketText(locale, row);
    if (!text.includes("400,000 VND") || !text.includes("600,000 VND")) {
      throw Error(locale);
    }
    for (
      const patch of [
        { refund: "pending" },
        { collection: "review" },
        { registration: "confirmed" },
        { seat: "review" },
        { seat: "current" },
        { received: null },
        { remaining: "0" },
        { received: "-1" },
        { remaining: "1e6" },
        { received: "400000.5" },
        { remaining: 600000 },
        { collection: undefined },
        { payment: "refunded" },
        {
          payment: "paid_waiting_seat",
          collection: "matched",
          seat: "waiting",
        },
      ]
    ) {
      if (ticketText(locale, { ...row, ...patch }).includes("VND")) {
        throw Error("stale or invalid balance");
      }
    }
  }
});
