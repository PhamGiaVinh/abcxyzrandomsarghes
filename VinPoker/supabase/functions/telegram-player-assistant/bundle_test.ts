import { createServerWebhook } from "./serverWebhook.ts";
import { Bot } from "grammy";
Deno.test("combined quote, changed preview, disabled food, partial confirmation and private replay", async () => {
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
  const from = { id: 81, is_bot: false, language_code: "vi" },
    chat = { type: "private", id: 81 },
    date = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID(), meal = crypto.randomUUID();
  const room = {
    id: crypto.randomUUID(),
    kind: "room",
    label: "Twin",
    price: 500,
    slots: [{ id: crypto.randomUUID(), price: 500, start: date + 86400 }],
  };
  const preview = {
    id,
    expires: new Date(Date.now() + 120000).toISOString(),
    services: {
      orders: [room],
      total: 500,
      currency: "VND",
      status: "AWAITING_CONFIRMATION",
    },
    registration: {
      id: crypto.randomUUID(),
      name: "Main",
      start: date + 90000,
      total: "1000",
      reentry: true,
    },
    food: {
      id: meal,
      method: "cash",
      currency: "VND",
      tableNumber: 7,
      seatNumber: 4,
      total: 40000,
      lines: [{ name: "Tea", qty: 2, price: 20000 }],
    },
  };
  let tickets = true;
  let stop = false;
  let result: unknown = null, enabled = true, text = "", writes = 0;
  let markup = { inline_keyboard: [] as { callback_data: string }[][] };
  bot.api.config.use((_prev, _method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    if (p.text) text = p.text;
    if (p.reply_markup) markup = p.reply_markup;
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const handle = createServerWebhook({
    bot,
    clubId: "a",
    secret: "fixture",
    ticketEnabled: () => tickets,
    journeyEnabled: () => true,
    bundleEnabled: () => true,
    reentryEnabled: () => true,
    menuEnabled: () => true,
    foodOrdersEnabled: () => enabled,
  }, (path, init) => {
    const p = JSON.parse(String(init.body));
    if (p.p_chat !== 81 || p.p_bot !== 12 || p.p_club !== "a") {
      throw Error("scope");
    }
    if (path.endsWith("bundle_select") && p.p_kind === "reentry+food") {
      return Promise.resolve(Response.json(preview));
    }
    if (p.p_journey !== id) throw Error("id");
    if (path.endsWith("bundle_status")) {
      return Promise.resolve(Response.json({ preview, result }));
    }
    if (path.endsWith("bundle_cancel")) {
      writes++;
      result = { id, status: "CANCELLED" };
      return Promise.resolve(Response.json(result));
    }
    if (!path.endsWith("bundle_confirm")) throw Error("route");
    writes++;
    result = {
      id,
      status: "PARTIALLY_CONFIRMED",
      services: {
        id,
        status: "CONFIRMED",
        currency: "VND",
        confirmed_total: 500,
        orders: [{ ...room, status: "CONFIRMED" }],
      },
      registration: {
        status: "pending",
        reference: "REENTRY-12345678",
        total: "1000",
      },
      food: { status: "NEEDS_REVIEW" },
    };
    if (stop) enabled = false;
    return Promise.reject(Error("lost"));
  });
  let update = 0;
  const send = (data: object) =>
    handle(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({ update_id: ++update, ...data }),
      }),
    );
  const message = {
    date,
    chat,
    from,
    message_id: 1,
    text: "/bundle reentry+food",
  };
  await send({ message });
  if (
    !text.includes("41,500 VND") || !text.includes("Re-entry") ||
    !text.includes("Tea") || writes
  ) throw Error("preview");
  const cb = {
    id: "q",
    from,
    data: markup.inline_keyboard[0][0].callback_data,
    message: {
      ...message,
      text,
      from: { id: 12, is_bot: true },
      reply_markup: markup,
    },
  };
  await send({
    callback_query: { ...cb, message: { ...cb.message, text: "changed" } },
  });
  const decline = {
    ...cb,
    data: cb.message.reply_markup.inline_keyboard[1][0].callback_data,
  };
  if (decline.data !== "bun_no:" + id) throw Error("cancel target");
  await send({
    callback_query: { ...decline, message: { ...cb.message, text: "changed" } },
  });
  await send({ callback_query: { ...decline, from: { ...from, id: 82 } } });
  enabled = false;
  await send({ callback_query: decline });
  await send({ callback_query: cb });
  enabled = true;
  await send({ callback_query: { ...cb, from: { ...from, id: 82 } } });
  if (writes) throw Error("early write");
  result = { id, status: "EXPIRED" };
  await send({ callback_query: cb });
  if (
    writes || !text.includes("Hết hạn") || !text.includes("/book") ||
    text.includes("VND") || text.includes("Tea") ||
    markup.inline_keyboard.length
  ) {
    throw Error("expired bundle still actionable or missing recovery");
  }
  await send({ message: { ...message, text: "/bundle " + id } });
  if (writes || !text.includes("/book") || text.includes("🪑")) {
    throw Error("expired lookup");
  }
  result = null;
  stop = true;
  text = "";
  await send({ callback_query: cb });
  if (enabled || text) throw Error("bundle sent after disable");
  await send({ message: { ...message, text: "/bundle " + id } });
  if (text.includes("REENTRY-") || text.includes(room.id)) {
    throw Error("disabled component receipt");
  }
  enabled = true;
  stop = false;
  await send({ callback_query: cb });
  if (!text.includes("/bundle " + id)) throw Error("recovery");
  await send({ message: { ...message, text: "/bundle " + id } });
  if (
    Number(writes) !== 1 || !text.includes("/ticket REENTRY-12345678") ||
    !text.includes("F&B · Cần nhân viên") || !text.includes(room.id)
  ) throw Error("result");
  tickets = false;
  await send({ message: { ...message, text: "/bundle " + id } });
  if (
    text.includes("/ticket") || !text.includes("REENTRY-12345678") ||
    !text.includes("thu ngân")
  ) throw Error("offline lookup");
  await send({ message: { ...message, text: "/bundle" } });
  if (
    text.includes("/bundle register") || !text.includes("/bundle reentry+food")
  ) throw Error("disabled menu item");
  await send({ callback_query: decline });
  if (Number(writes) !== 1 || !text.includes("REENTRY-12345678")) {
    throw Error("partial reversed");
  }
  result = null;
  await send({ callback_query: decline });
  await send({ callback_query: cb });
  if (
    Number(writes) !== 2 || !text.includes("/bundle " + id) ||
    text.includes("REENTRY-12345678")
  ) throw Error("stale callback");
});
