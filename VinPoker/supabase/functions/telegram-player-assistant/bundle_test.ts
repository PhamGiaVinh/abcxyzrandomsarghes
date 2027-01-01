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
    resource: crypto.randomUUID(),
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
  const selections: number[] = [];
  let recovered: unknown, liveFood: unknown;
  let stopOnRead = false;
  let privateReads = 0;
  let tickets = true;
  const paid = {
    reference: "REENTRY-12345678",
    ticket: { reentry: true, registration: "pending", payment: "paid_waiting_seat",
      seat: "waiting", collection: "matched", remaining: "0", received: "1000" },
  };
  let liveTicket: unknown = paid;
  let disableTicket = false;
  let stop = false, fault = "", statusReads = 0;
  let result: unknown = null, enabled = true, text = "", writes = 0;
  const metrics: string[] = [];
  let recipient = 81, tracking = true;
  let markup = { inline_keyboard: [] as { callback_data: string; text?: string }[][] };
  let editFailure = "", stopDuringEdit = false;
  const recovery: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    const p = JSON.parse(JSON.stringify(payload));
    if (editFailure && method === "editMessageText") {
      if (stopDuringEdit) enabled = false;
      return Promise.resolve({ ok: false, error_code: 400, description: "Bad Request: " + editFailure }) as never;
    }
    if (editFailure && method === "sendMessage") {
      if (!p.protect_content || !p.disable_notification || p.reply_markup) throw Error("unsafe recovery");
      recovery.push(p.text);
    }
    if (p.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data?.startsWith("bun_rd:") &&
        (method!=="sendMessage" || !p.protect_content || !p.disable_notification || p.reply_markup.inline_keyboard.flat().length!==1))
      throw Error("unsafe read-only action");
    if (p.text) text = p.text;
    if (p.reply_markup) markup = p.reply_markup;
    return Promise.resolve({ ok: true, result: p.text ? { message_id: 37, chat: { type: "private", id: recipient } } : true }) as never;
  });
  let zone = "Asia/Ho_Chi_Minh";
  const handle = createServerWebhook({
    bot,
    clubId: "a",
    secret: "fixture",
    serviceZone: async () => zone,
    lookupMetricsEnabled: () => tracking,
    ticketEnabled: () => tickets,
    journeyEnabled: () => true,
    bundleEnabled: () => true,
    reentryEnabled: () => true,
    registrationEnabled: () => recovered !== undefined,
    menuEnabled: () => true,
    foodOrdersEnabled: () => enabled,
  }, (path, init) => {
    const p = JSON.parse(String(init.body));
    if (/assistant_(ticket|fnb_status|journey_status)$/.test(path)) privateReads++;
    if (p.p_chat !== 81 || p.p_bot !== 12 || p.p_club !== "a") {
      throw Error("scope");
    }
    if (path.endsWith("assistant_lookup_accepted")) {
      metrics.push([p.p_kind, p.p_update, p.p_message].join("/"));
      return Promise.resolve(Response.json(true));
    }
    if (path.endsWith("assistant_ticket") && p.p_reference === paid.reference && p.p_sent === date) {
      return Promise.resolve(Response.json(paid.ticket));
    }
    if (path.endsWith("bundle_select") && p.p_kind === "reentry") return Promise.resolve(Response.json(null));
    if (path.endsWith("bundle_select") && p.p_kind === "reentry+food") {
      selections.push(p.p_sent);
      return Promise.resolve(
        Response.json(p.p_sent === date - 121 ? null : preview),
      );
    }
    if (path.endsWith("assistant_fnb_status") && p.p_quote === meal) {
      if (stopOnRead) enabled = false;
      return Promise.resolve(Response.json(liveFood));
    }
    if (path.endsWith("assistant_quote_ticket") && p.p_quote === preview.registration.id && p.p_reentry === true) {
      if (disableTicket) tickets = false;
      return Promise.resolve(Response.json(liveTicket));
    }
    if (p.p_journey !== id) throw Error("id");
    if (path.endsWith("assistant_journey_status")) return Promise.resolve(Response.json(
      (result as { services: object }).services,
    ));
    if (path.endsWith("bundle_status")) {
      statusReads++;
      if (fault && result) {
        if (fault === "offline") return Promise.reject(Error("lost read"));
        if (fault === "pending") return Promise.resolve(Response.json({ preview, result: null }));
        if (fault === "changed") return Promise.resolve(Response.json({
          preview: { ...preview, food: { ...preview.food, tableNumber: 12 } }, result,
        }));
        if (fault === "shutdown") enabled = false;
      }
      return Promise.resolve(Response.json(recovered ?? { preview, result }));
    }
    if (path.endsWith("bundle_cancel")) {
      writes++;
      result = { id, status: "CANCELLED" };
      if (fault === "cancel") return Promise.reject(Error("lost cancellation"));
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
  const guidance = new Set<string>();
  const labels = new Set<string>();
  for (const language_code of ["en", "zh-CN", "ja", "ko", "th", "vi"]) {
    markup = { inline_keyboard: [] };
    await send({message:{...message,from:{...from,language_code},text:"/bundle reentry"}});
    if (!text.includes("/book") || !text.endsWith("/bundle") || markup.inline_keyboard.length || writes) {
      throw Error("ambiguous quote guidance " + language_code);
    }
    guidance.add(text);
    await send({
      message: {
        ...message,
        from: { ...from, language_code },
        text: "/bundle",
      },
    });
    const buttons = markup.inline_keyboard.flat();
    if (
      buttons.map((b) => b.callback_data).join(",") !==
        "bun_pick:reentry,bun_pick:food,bun_pick:reentry+food"
    ) throw Error("service flags");
    labels.add((buttons[2] as { text?: string }).text ?? "");
  }
  if (guidance.size !== 6 || labels.size !== 6 || labels.has("")) throw Error("missing translations");
  const pick = {
    id: "pick",
    from,
    data: "bun_pick:reentry+food",
    message: {
      ...message,
      text,
      from: { id: 12, is_bot: true },
      reply_markup: markup,
    },
  };
  for (
    const invalid of [
      { ...pick, from: { ...from, id: 82 } },
      { ...pick, data: "bun_pick:register" },
      { ...pick, message: { ...pick.message, text: "changed" } },
      {
        ...pick,
        message: { ...pick.message, forward_origin: { type: "user" } },
      },
    ]
  ) await send({ callback_query: invalid });
  enabled = false;
  await send({ callback_query: pick });
  enabled = true;
  if (selections.length || writes) throw Error("unexpected quote");
  await send({
    callback_query: { ...pick, message: { ...pick.message, date: date - 121 } },
  });
  if (selections[0] !== date - 121 || !text.endsWith("/bundle") || !text.includes("Nếu có nhiều báo giá") || writes) {
    throw Error("stale menu recovery");
  }
  await send({ callback_query: pick });
  if (
    selections[1] !== date || writes || !text.includes("GMT+07:00") || !text.includes("41,500 VND") ||
    markup.inline_keyboard[0][0].callback_data !== "bundle:" + id ||
    markup.inline_keyboard[1][0].callback_data !== "bun_no:" + id
  ) throw Error("separate consent");
  const menuPreview = text;
  await send({ message });
  if (text !== menuPreview || selections[2] !== date) {
    throw Error("command parity");
  }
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
  zone = "Asia/Tokyo";
  await send({ callback_query: cb });
  if (writes || !text.includes("/bundle " + id)) throw Error("stale club clock");
  zone = "Asia/Ho_Chi_Minh";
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
  editFailure = "message is not modified";
  if ((await send({ callback_query: cb })).status !== 204 || recovery.length) throw Error("duplicate bundle receipt");
  editFailure = "message can't be edited";
  if ((await send({ callback_query: decline })).status !== 204 || recovery.join() !== "/bundle " + id ||
    Number(writes) !== 1 || metrics.length) throw Error("lost partial bundle recovery");
  stopDuringEdit = true;
  if ((await send({ callback_query: cb })).status !== 204 || enabled ||
    recovery.join() !== "/bundle " + id || Number(writes) !== 1) throw Error("late recovery after shutdown");
  enabled = true;
  stopDuringEdit = false;
  editFailure = "";
  await send({ message: { ...message, text: "/bundle " + id } });
  if (
    Number(writes) !== 1 || !text.includes("/ticket REENTRY-12345678") ||
    !text.includes("F&B · Cần nhân viên") || !text.includes(room.id)
  ) throw Error("result");
  if (!text.includes("Không cần thanh toán thêm.") || text.includes("Đã tạo yêu cầu, chưa xác minh")) {
    throw Error("stale registration receipt");
  }
  const expectedLookup = "journey/" + update + "/37";
  if (metrics.join() !== expectedLookup) throw Error("expected only the parent receipt");
  recipient = 82;
  await send({ message: { ...message, text: "/bundle " + id } });
  recipient = 81;
  tracking = false;
  await send({ message: { ...message, text: "/bundle " + id } });
  tracking = true;
  for (liveTicket of [null, { state: "unrecorded" }, { ...paid, reference: "REENTRY-99999999" },
    { ...paid, ticket: { ...paid.ticket, reentry: false } }]) {
    await send({ message: { ...message, text: "/bundle " + id } });
    if (!text.startsWith("Chưa xác minh") || text.includes("REENTRY-")) throw Error("wrong ticket");
  }
  liveTicket = paid;
  disableTicket = true;
  await send({ message: { ...message, text: "/bundle " + id } });
  if (tickets || text.includes("Không cần thanh toán thêm.") || text.includes("/ticket")) throw Error("ticket shutdown");
  if (metrics.join() !== expectedLookup) throw Error("unexpected private receipt");
  tickets = true;
  disableTicket = false;
  const ride = {
    ...room,
    kind: "ride",
    label: "Airport TEST",
    price: 80000,
    slots: [{ ...room.slots[0], price: 80000 }],
  };
  const closedFlight = {
    preview: {
      id,
      services: { ...preview.services, orders: [ride], total: 80000 },
      registration: { ...preview.registration, reentry: false, total: "100000" },
    },
    result: {
      id,
      status: "PARTIALLY_CONFIRMED",
      services: {
        id,
        status: "CONFIRMED",
        currency: "VND",
        confirmed_total: 80000,
        orders: [{ ...ride, status: "CONFIRMED" }],
      },
      registration: { status: "NEEDS_REVIEW" },
    },
  };
  recovered = closedFlight;
  for (const [language_code, heading, registration] of [
    ["vi", "Hành trình được xác nhận một phần", "Đăng ký giải chưa được xác nhận"],
    ["en", "Partially confirmed", "Tournament registration is unconfirmed"],
    ["zh-CN", "行程已部分确认", "赛事报名尚未确认"],
    ["ja", "一部のみ確定しました", "大会への登録は未確定です"],
    ["ko", "일부만 확정되었습니다", "대회 등록이 확정되지 않았습니다"],
    ["th", "ยืนยันบางรายการแล้ว", "ยังไม่ได้ยืนยันการลงทะเบียนแข่งขัน"],
  ]) {
    text = "";
    await send({ message: { ...message, from: { ...from, language_code }, text: "/bundle " + id } });
    if (!text.startsWith(heading) || !text.includes(registration) ||
      !text.includes("/arrival " + ride.id) || !text.includes("GMT+07:00") || !text.includes("80,000 VND") ||
      !text.includes("/triphelp " + id) || !text.includes("/tripkeep " + id) ||
      text.includes("/ticket") || text.includes("100,000") || Number(writes) !== 1) {
      throw Error("unclear partial receipt " + language_code);
    }
  }
  const rides = Array.from({ length: 24 }, () => ({
    ...ride,
    id: crypto.randomUUID(),
    label: "Airport TEST ".repeat(8),
    slots: [{ ...ride.slots[0], id: crypto.randomUUID() }],
  }));
  recovered = {
    preview: {
      ...closedFlight.preview,
      services: { ...closedFlight.preview.services, orders: rides, total: 24 * 80000 },
    },
    result: {
      ...closedFlight.result,
      services: {
        ...closedFlight.result.services,
        orders: rides.map((order) => ({ ...order, status: "CONFIRMED" })),
        confirmed_total: 24 * 80000,
      },
    },
  };
  await send({ message: { ...message, text: "/bundle " + id } });
  if (text.length > 4000 || !text.includes("/journey " + id) ||
    !text.includes("Đăng ký giải chưa được xác nhận") || !text.includes("/triphelp " + id) ||
    Number(writes) !== 1) throw Error("long receipt lost recovery instructions");
  for (const language_code of ["vi", "en", "zh-CN", "ko", "th", "ja"]) {
    const count = metrics.length;
    await send({ message: { ...message, from: { ...from, language_code }, text: "/bundle " + id } });
    if (text.length > 4000 || !text.includes("1,920,000 VND") || text.split("80,000 VND").length !== 25 ||
      !text.includes("/journey " + id) || !text.includes("/triphelp " + id) || !text.includes("/tripkeep " + id) ||
      rides.some(o => text.split(o.id).length !== 2) || !text.includes("🚐") ||
      text.includes("/ticket") || text.includes("100,000") || Number(writes) !== 1 ||
      metrics.length !== count + 1 || metrics.at(-1) !== "journey/" + update + "/37") {
      throw Error("missing compact ride receipt " + language_code);
    }
  }
  recovered = undefined;
  const original = result as {
    services: { orders: typeof room[] };
    registration: object;
  };
  const changed = (order: typeof room) => ({
    ...original,
    services: { ...original.services, orders: [order] },
  });
  const food = {
    quote: meal,
    method: "cash",
    order: crypto.randomUUID(),
    total: 40000,
  };
  for (
    const conflict of [
      { ...original, status: "CONFIRMED" },
      { ...original, status: "CANCELLED" },
      { ...original, status: "EXPIRED" },
      {
        ...original,
        registration: { ...original.registration, status: "refunded" },
      },
      {
        ...original,
        status: "CONFIRMED",
        food: { ...food, status: "cancelled" },
      },
      { ...original, status: "CONFIRMED", food: { ...food, method: "credit" } },
      { ...original, services: { id: crypto.randomUUID(), status: "EXPIRED" } },
      changed({ ...original.services.orders[0], id: crypto.randomUUID() }),
      changed({
        ...original.services.orders[0],
        slots: [{ ...room.slots[0], start: date }],
      }),
    ]
  ) {
    result = conflict;
    text = "";
    await send({ message: { ...message, text: "/bundle " + id } });
    if (
      !text.startsWith("Chưa xác minh") || text.includes("REENTRY-") ||
      text.includes("/food") || text.includes("/tripkeep") ||
      Number(writes) !== 1
    ) throw Error("conflicting receipt");
  }
  result = { ...original, status: "CONFIRMED", food };
  liveFood = { status: "paid", order: food.order, total: food.total, destination: "review" };
  await send({ message: { ...message, text: "/bundle " + id } });
  if (
    !text.includes("/food " + meal) || !text.includes("/ticket REENTRY-") ||
    text.includes("/tripkeep")
  ) throw Error("full receipt");
  if (!text.includes("F&B · Đã thanh toán") || !text.includes(food.order) ||
      !text.includes("Liên hệ nhân viên") || /Bàn 7|Ghế 4/.test(text)) throw Error("stale bundle meal");
  const parent = { ...message, text, from: bot.botInfo, has_protected_content: true };
  const ask = async (question: string, source = parent, locale = "vi") => {
    text = "";
    await send({ message: { ...message, from: { ...from, language_code: locale },
      message_id: 300, text: question, reply_to_message: source } });
    return text;
  };
  const beforeQuestions = privateReads;
  for (const [locale, question] of [
    ["vi", "Đã hoàn tiền chưa?"], ["en", "Have I paid?"], ["zh-CN", "我付款了吗？"],
    ["ja", "支払いは完了していますか？"], ["ko", "결제가 완료됐나요?"], ["th", "ชำระเงินแล้วหรือยัง"],
  ]) {
    const guidance = await ask(question, parent, locale);
    if (!guidance.includes("/ticket") || !guidance.includes("/food") || !guidance.includes("/journey") ||
      guidance.includes("REENTRY-") || privateReads !== beforeQuestions) throw Error("payment scope " + locale);
  }
  const clarification = await ask("Đã thanh toán chưa?");
  if (!clarification.includes("khoản nào") || clarification.includes("REENTRY-")) throw Error("ambiguous payment");
  liveFood = { status: "shipped", order: food.order, total: food.total };
  for (const [locale, mealQuestion, tripQuestion] of [
    ["vi", "Món của tôi giao chưa?", "Xe đón lúc mấy giờ?"],
    ["en", "Where is my food?", "When is my pickup?"],
    ["zh-CN", "我的餐送到了吗？", "几点接我？"],
    ["ja", "料理は届きましたか？", "迎えは何時ですか？"],
    ["ko", "음식이 도착했나요?", "픽업은 몇 시인가요?"],
    ["th", "อาหารมาถึงหรือยัง", "รถมารับกี่โมง"],
  ]) {
    const mealAnswer = await ask(mealQuestion, parent, locale);
    const tripAnswer = await ask(tripQuestion, parent, locale);
    if (!mealAnswer.includes(food.order) || mealAnswer.includes(room.id) || mealAnswer.includes("REENTRY-") ||
      !tripAnswer.includes(room.id) || tripAnswer.includes(food.order) || tripAnswer.includes("REENTRY-") ||
      Number(writes) !== 1) throw Error("service routing " + locale);
  }
  for (const patch of [{ has_protected_content: false }, { chat: { ...chat, id: 82 } },
    { from: { ...bot.botInfo, id: 89 } }, { message_id: 301 }, { forward_origin: { type: "user" } },
    { text: parent.text + "\n/food " + crypto.randomUUID() + "\n/journey " + crypto.randomUUID() }]) {
    const source = { ...parent, ...patch };
    if ((await ask("Where is my food?", source)).includes(food.order) ||
      (await ask("When is my pickup?", source)).includes(room.id)) throw Error("untrusted receipt");
  }
  if (privateReads !== beforeQuestions + 12) throw Error("unexpected private lookup");
  const startReads = privateReads;
  for (const [locale, question, entry, dish] of [
    ["vi", "Đã thanh toán chưa?", "Tiền vé", "Tiền món"],
    ["en", "Have I paid?", "Entry fee", "Food"],
    ["zh-CN", "我付款了吗？", "报名费", "餐费"],
    ["ja", "支払いは完了していますか？", "参加費", "飲食代"],
    ["ko", "결제가 완료됐나요?", "참가비", "음식값"],
    ["th", "ชำระเงินแล้วหรือยัง", "ค่าสมัคร", "ค่าอาหาร"],
  ]) {
    markup = { inline_keyboard: [] };
    const prompt = { ...parent, text: await ask(question, parent, locale), reply_markup: markup };
    const buttons = markup.inline_keyboard.flat() as { text: string; callback_data: string }[];
    if (buttons.length !== 2 || buttons[0].text !== entry || buttons[1].text !== dish) throw Error("payment buttons " + locale);
    for (const [i, b] of buttons.entries()) {
      const callback = { id: "pay", from, data: b.callback_data, message: prompt };
      text = "";
      await send({ callback_query: callback });
      if (i === 0 ? !text.includes("Không cần thanh toán thêm") : !text.includes(food.order)) throw Error("payment choice " + locale);
      const answer = await ask(b.text, prompt);
      if (i === 0 ? !answer.includes("Không cần thanh toán thêm") : !answer.includes(food.order)) throw Error("typed choice " + locale);
      if (i === 0) {
        const old = { ...prompt, date: date - 120 };
        const count = privateReads, recorded = metrics.length;
        text = "";
        await send({ callback_query: { ...callback, message: old, from: { ...from, language_code: locale } } });
        if (privateReads !== count || !text.includes(entry) || !text.includes("/ticket") ||
          text.includes("REENTRY-") || text.includes(food.order)) throw Error("expired bill guidance " + locale);
        if (locale === "ja") {
          text = "";
          await send({ callback_query: { ...callback, message: old, from: { ...from, language_code: "vi" } } });
          if (!text.includes("Nút đã hết hạn") || !text.includes(entry)) throw Error("changed locale lost original label");
        }
        if (metrics.length !== recorded) throw Error("expired button counted as a lookup");
        if (!(await ask(entry, old)).includes("Không cần thanh toán thêm") || privateReads !== count + 1 ||
          metrics.length !== recorded + 1 || metrics.at(-1) !== "ticket/" + update + "/37") {
          throw Error("fresh payment reply " + locale);
        }
      }
      const reads = privateReads;
      for (const patch of [{ from: { ...from, id: 82 } }, { data: b.callback_data + "X" },
        { message: { ...prompt, has_protected_content: false } }, { message: { ...prompt, reply_markup: undefined } },
        { message: { ...prompt, forward_origin: { type: "user" } } }]) {
        await send({ callback_query: { ...callback, ...patch } });
      }
      if (privateReads !== reads) throw Error("untrusted payment choice");
    }
  }
  if (privateReads !== startReads + 30 || Number(writes) !== 1) throw Error("payment read count");
  for (const patch of [{ order: crypto.randomUUID() }, { total: 50000 }, { status: "quoted" }]) {
    liveFood = { status: "paid", order: food.order, total: food.total, ...patch };
    await send({ message: { ...message, text: "/bundle " + id } });
    if (text.includes(food.order) || text.includes("/ticket") || !text.startsWith("Chưa xác minh")) {
      throw Error("conflicting meal evidence");
    }
  }
  liveFood = { status: "shipped", order: food.order, total: food.total };
  stopOnRead = true;
  text = "";
  await send({ message: { ...message, text: "/bundle " + id } });
  if (enabled || text) throw Error("disclosed after shutdown");
  enabled = true;
  stopOnRead = false;
  result = original;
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

  tickets = true;
  liveTicket = paid;
  recovered = undefined;
  fault = "cancel";
  result = null;
  const beforeCancel = { writes, statusReads };
  if ((await send({ callback_query: decline })).status !== 204 || writes !== beforeCancel.writes + 1 ||
    statusReads !== beforeCancel.statusReads + 2 || !text.endsWith("/bundle " + id) ||
    text.includes("Chưa xác minh") || text.includes("REENTRY-")) throw Error("lost cancellation");
  for (fault of ["", "offline", "pending", "changed", "shutdown"]) {
    result = null;
    text = "";
    const start = { writes, statusReads, metrics: metrics.length };
    if ((await send({ callback_query: cb })).status !== 204 || writes !== start.writes + 1 ||
      statusReads !== start.statusReads + 2 || metrics.length !== start.metrics) {
      throw Error("expected one confirmation and one recovery read " + fault);
    }
    if (fault==="offline") {
      const read=markup.inline_keyboard[0]?.[0]?.callback_data;
      if (read!=="bun_rd:"+id || text.includes(room.id) || text.includes("REENTRY-")) throw Error("missing bundle read");
      const warning={...cb.message,text,reply_markup:markup,has_protected_content:true};
      const tap=(language_code:string,patch:object={})=>send({callback_query:{
        ...cb,from:{...from,language_code},data:read,message:{...warning,...patch},
      }});
      const reads=statusReads;
      await tap("vi",{has_protected_content:false});
      await tap("vi",{text:"changed"});
      if (statusReads!==reads) throw Error("unverified prompt");
      fault="";
      recovered={};
      markup={inline_keyboard:[]};
      await tap("vi");
      if (text.includes(id) || markup.inline_keyboard.length || metrics.length!==start.metrics) throw Error("unlinked bundle retry");
      recovered=undefined;
      fault="offline";
      const labels=new Set<string>();
      for (const language of ["vi","en","zh-CN","ko","ja","th"]) {
        markup={inline_keyboard:[]};
        await tap(language);
        const button=markup.inline_keyboard[0]?.[0];
        if (button?.callback_data!==read || text.includes("VND") || text.includes(room.id) ||
          !text.endsWith("/bundle "+id)) throw Error("lost bundle retry");
        if (!button.text) throw Error("missing retry label");
        labels.add(button.text);
      }
      if (labels.size!==6) throw Error("missing localized labels");
      fault="pending";
      await tap("vi");
      if (text.includes("VND") || markup.inline_keyboard.flat().some(b=>b.callback_data!==read) ||
        metrics.length!==start.metrics) throw Error("pending restored a write or counted a lookup");
      fault="";
      await tap("vi");
      if (writes!==start.writes+1 || statusReads!==reads+9 || metrics.length!==start.metrics+1 ||
        metrics.at(-1)!=="journey/"+update+"/37" || !text.includes(room.id) || !text.includes("/ticket REENTRY-12345678") ||
        !text.includes("F&B · Cần nhân viên") || !text.endsWith("/bundle "+id)) throw Error("partial read-only result");
      continue;
    }
    if (!fault) {
      if (!text.includes(room.id) || !text.includes("/ticket REENTRY-12345678") ||
        !text.includes("F&B · Cần nhân viên") || !text.includes("/bundle " + id)) throw Error("missing partial receipt");
    } else if (fault === "shutdown" ? text || enabled :
      !text.includes("Chưa xác minh được") || !text.endsWith("/bundle " + id) ||
      text.includes(room.id) || text.includes("REENTRY-")) throw Error("unsafe automatic recovery " + fault);
  }
});
