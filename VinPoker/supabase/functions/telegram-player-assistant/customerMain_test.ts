import { Bot } from "grammy";
import { customerService, serveCustomerWebhook } from "./customerMain.ts";
import { createCustomerRuntime } from "./customerRuntime.ts";
import { ownerService } from "./ownerService.ts";
import { readBotStops } from "./toolRegistry.ts";
const club = crypto.randomUUID();
const settings: Record<string, string> = {
  VP_CUSTOMER_ENABLED: "true",
  VP_CUSTOMER_CLUB: club,
  VP_CUSTOMER_BOT_ID: "12",
  VP_OWNER_BOT_ID: "15",
  VP_CUSTOMER_WEBHOOK_SECRET: "fixture",
  VP_CUSTOMER_BOT_TOKEN: "fixture",
  SUPABASE_URL: "https://fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
};
function fixture() {
  return new Bot("fixture", {
    botInfo: {
      id: 12,
      is_bot: true,
      first_name: "Test",
      username: "test_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
}
Deno.test("pausing both reply receipts leaves the customer webhook running", async () => {
  const app = await customerService((k) => k === "VP_AI_PAUSED_TOOLS"
    ? "finish_reply,finish_staff_reply" : settings[k], fixture);
  if (!app) throw Error("missing service");
  const stop = new AbortController();
  const done = Promise.allSettled([app.run(stop.signal)]);
  try {
    await new Promise((resolve) => setTimeout(resolve, 25));
    const response = await app.handle(new Request("https://fixture.invalid/telegram/customer", {
      method: "POST", body: '{"update_id":1}',
      headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
    }));
    if (response.status !== 204) throw Error("webhook closed");
  } finally {
    stop.abort();
    if ((await done)[0].status !== "fulfilled") throw Error("intentional pause stopped bot");
  }
});

for (const pause of ["reminder_claim", "reminder_authorize", "reminder_finish", "reminder_set", "worker error", "running"]) {
  Deno.test("reminder choices during " + pause, async () => {
    const original = globalThis.fetch, bot = fixture();
    const choices: boolean[] = [], replies: string[] = [];
    const env = { ...settings, VP_CUSTOMER_REMINDERS_ENABLED: "true",
      VP_AI_PAUSED_TOOLS: pause.startsWith("reminder_") ? pause : "",
      VP_CUSTOMER_AUTO_REPLIES_ENABLED: "false", VP_CUSTOMER_STAFF_REPLIES_ENABLED: "false" };
    const stop = new AbortController();
    let claims = 0;
    bot.api.config.use((_prev, method, payload) => {
      if (method !== "sendMessage" || !("text" in payload)) throw Error(method);
      replies.push(String(payload.text));
      return Promise.resolve({ok:true,result:true}) as never;
    });
    const app = await customerService(k => (env as Record<string,string>)[k], () => bot);
    if (!app) throw Error("no service");
    globalThis.fetch = async (url, init) => {
      const op = String(url).split("assistant_").pop();
      if (op === "reminder_claim") {
        claims++;
        return pause === "worker error" ? new Response(null, { status: 503 }) : Response.json(null);
      }
      if (op === "direct_begin") return Response.json(crypto.randomUUID());
      if (op === "direct_end") return Response.json(true);
      if (op !== "reminder_set") throw Error("unexpected request");
      const args = JSON.parse(String((init as RequestInit).body));
      choices.push(args.p_enabled);
      return Response.json(args.p_enabled ? "on" : "off");
    };
    const run = app.run(stop.signal);
    const send = (id: number, cmd: string) => app.handle(new Request("https://fixture.invalid/telegram/customer", {
      method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({update_id:id,message:{message_id:id,date:Math.floor(Date.now()/1000),
        chat:{id:81,type:"private"},from:{id:81,is_bot:false,language_code:"vi"},text:cmd+" VINREG12345678"}}),
    }));
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (!(await send(1,"/remind30")).ok || !(await send(2,"/unremind")).ok) throw Error("webhook");
      const online = pause === "running", frozen = pause === "reminder_set";
      if (choices.join() !== (online ? "true,false" : frozen ? "" : "false") ||
        replies.length !== 2 || !replies[0].includes(online ? "/unremind" : "tạm dừng") ||
        replies[1].includes("Đã tắt") !== !frozen ||
        claims !== (pause === "worker error" || frozen || online ? 1 : 0)) throw Error("invalid choices " + choices);
      env.VP_CUSTOMER_REMINDERS_ENABLED = "false";
      await send(3,"/unremind");
      if (replies.length !== 2 || choices.length !== (online ? 2 : frozen ? 0 : 1)) throw Error("flag off");
    } finally {
      stop.abort();
      globalThis.fetch = original;
      await run;
    }
  });
}

const net = await Deno.permissions.query({ name: "net", host: "127.0.0.1" });
Deno.test({ ignore: net.state !== "granted" },
  async function reminderWithoutWorkerHTTP() {
    const bot = fixture(), replies: string[] = [];
    const env: Record<string,string> = { ...settings, VP_CUSTOMER_REMINDERS_ENABLED: "true",
      VP_CUSTOMER_AUTO_REPLIES_ENABLED: "false", VP_CUSTOMER_STAFF_REPLIES_ENABLED: "false" };
    bot.api.config.use((_prev, _method, payload) => {
      if ("text" in payload) replies.push(String(payload.text));
      return Promise.resolve({ok:true,result:true}) as never;
    });
    const app = await customerService(k => env[k], () => bot);
    if (!app) throw Error("no customer service");
    const http = globalThis.fetch;
    let writes = 0;
    globalThis.fetch = async (url) => {
      const op = String(url).split("assistant_").pop();
      if (op === "direct_begin") return Response.json(crypto.randomUUID());
      if (op === "direct_end") return Response.json(true);
      writes++;
      return Response.json("on");
    };
    const server = Deno.serve({hostname:"127.0.0.1",port:0,onListen(){}},app.handle);
    const stop = new AbortController();
    let done: Promise<void> | undefined;
    try {
      for (const id of [1,2]) {
        if (id === 2) {
          env.VP_CUSTOMER_REMINDERS_ENABLED = "false";
          done = app.run(stop.signal);
          env.VP_CUSTOMER_REMINDERS_ENABLED = "true";
        }
        const response = await http("http://127.0.0.1:" + server.addr.port + "/telegram/customer", {
          method:"POST", headers:{"X-Telegram-Bot-Api-Secret-Token":"fixture"},
          body:JSON.stringify({update_id:id,message:{message_id:id,date:Math.floor(Date.now()/1000),
            chat:{id:81,type:"private"},from:{id:81,is_bot:false,language_code:"en"},text:"/remind30 VINREG12345678"}}),
        });
        await response.text();
        if (!response.ok || writes || replies.length !== id || !replies.at(-1)?.includes("paused")) {
          throw Error("accepted without a running sender at step " + id);
        }
      }
    } finally {
      stop.abort();
      globalThis.fetch = http;
      await server.shutdown();
      await done;
    }
  });

Deno.test("worker pauses are independent and reversible on restart", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  try {
    globalThis.fetch = (url) => {
      calls.push(String(url).split("assistant_").pop()!);
      return Promise.resolve(Response.json(null));
    };
    for (const [paused, expected] of [
      ["finish_feedback_reply,reminder_finish,private_authorize,owner_finish", "claim_staff_reply"],
      ["authorize_staff_reply,private_claim_due", "claim_reply,reminder_claim,private_claim,owner_claim"],
      ["", "claim_reply,claim_staff_reply,reminder_claim,private_claim,owner_claim"],
    ]) {
      calls.length = 0;
      const pausedTools = readBotStops((key) => key === "VP_AI_PAUSED_TOOLS" ? paused : undefined, club);
      if (!pausedTools) throw Error("invalid stops");
      const common = { pausedTools, enabled: () => true, secret: "fixture",
        origin: "https://fixture.invalid", token: "fixture" };
      const app = createCustomerRuntime({ ...common, bot: fixture(), clubId: club,
        remindersEnabled: () => true, privateCampaignsEnabled: () => true });
      const owner = ownerService({ ...common, bot: fixture(), club, customerBot: 15 });
      const outcomes = [await app.dispatchOne(), await app.dispatchStaffOne(),
        await app.dispatchReminder(), await app.dispatchPrivateOne(crypto.randomUUID()), await owner.tick()];
      await owner.stop();
      if (paused) await app.runPrivateSchedule(AbortSignal.timeout(250));
      const names = ["claim_reply", "claim_staff_reply", "reminder_claim", "private_claim", "owner_claim"];
      if (calls.join() !== expected || names.some((name, i) =>
        outcomes[i] !== (expected.split(",").includes(name) ? "empty" : "disabled"))) {
        throw Error("unexpected work for " + paused + ": " + calls + " / " + outcomes);
      }
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("recent service times follow the linked club, not a prior response or worker clock", async () => {
  const original = globalThis.fetch;
  const replies: string[] = [], calls: string[] = [];
  const id = crypto.randomUUID();
  let zone: string | undefined;
  try {
    globalThis.fetch = async (url, init) => {
      const op = String(url).split("assistant_").pop()!;
      const args = JSON.parse(String((init as RequestInit).body));
      calls.push(op);
      if (args.p_club !== club || args.p_bot !== 12 || args.p_chat !== 81) throw Error("binding");
      if (op === "direct_begin") return Response.json(crypto.randomUUID());
      if (op === "direct_end") return Response.json(true);
      if (op === "service_zone") {
        if (zone === "offline") throw Error("offline");
        return zone ? Response.json(zone) : new Response(null, { status: 404 });
      }
      if (op === "journey_recent") return Response.json([{ id, start: 1893456000, bundle: false }]);
      throw Error("unexpected operation");
    };
    for (const paused of [false, true]) {
      const bot = fixture();
      bot.api.config.use((_prev, method, payload) => {
        if (method !== "sendMessage") throw Error(method);
        replies.push(JSON.stringify(payload));
        return Promise.resolve({ok:true,result:true}) as never;
      });
      const env: Record<string,string> = { ...settings, VP_CUSTOMER_JOURNEY_ENABLED: "true",
        VP_AI_PAUSED_TOOLS: paused ? "service_zone" : "" };
      const app = await customerService(k => env[k], () => bot);
      if (!app) throw Error("not started");
      for (const [value, expected] of [
        ["Asia/Ho_Chi_Minh", "2030-01-01 07:00 GMT+07:00"],
        ["America/New_York", "2029-12-31 19:00 GMT-05:00"],
        ["offline", ""], ["", ""], ["Bad/Zone", ""],
      ]) {
        zone = value;
        calls.length = 0;
        const seq = replies.length + 1;
        const res = await app.handle(new Request("https://fixture.invalid/telegram/customer", {
          method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({update_id:seq,message:{message_id:seq,date:Math.floor(Date.now()/1000),
            chat:{id:81,type:"private"},from:{id:81,is_bot:false},text:"/journeys"}}),
        }));
        const stamp = paused || !expected ? "2030-01-01 00:00 UTC" : expected;
        if (!res.ok || replies.length !== seq || !replies.at(-1)?.includes(stamp) ||
          calls.join() !== (paused ? "direct_begin,journey_recent,direct_end" :
            "direct_begin,service_zone,journey_recent,direct_end")) throw Error("service clock " + calls);
      }
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("customer startup defaults off and rejects shared or mismatched bot IDs", async () => {
  if (await customerService(() => undefined, fixture)) throw Error("started");
  for (const id of ["15", "16"]) {
    const [outcome] = await Promise.allSettled([
      customerService(
        (k) => k === "VP_CUSTOMER_BOT_ID" ? id : settings[k],
        fixture,
      ),
    ]);
    if (
      outcome.status !== "rejected" ||
      !String(outcome.reason).includes(
        id === "15" ? "invalid customer configuration" : "wrong customer bot",
      )
    ) throw Error("wrong binding");
  }
});
Deno.test("shared and club stops prevent customer bot initialization, including malformed policy", async () => {
  for (const controls of [
    { VP_AI_PAUSED: "true" }, { VP_AI_PAUSED: "typo" },
    { VP_AI_PAUSED_CLUBS: crypto.randomUUID() + ", " + club.toUpperCase() },
    { VP_AI_PAUSED_CLUBS: "typo" }, { VP_AI_PAUSED_TOOLS: "missing_tool" },
  ]) {
    const env: Record<string, string | undefined> = { ...settings, ...controls };
    const result = await customerService((key) => env[key], () => {
      throw Error("paused bot initialized");
    });
    if (result) throw Error("paused bot running");
  }
  const open = await customerService((key) =>
    key === "VP_AI_PAUSED_CLUBS" ? crypto.randomUUID() : settings[key], fixture);
  if (!open) throw Error("wrong club stopped");
});

Deno.test("customer route isolated from worker, staff and private schedule", async () => {
  const service = await customerService((k) => settings[k], fixture);
  if (!service) throw Error("not started");
  const request = (path: string, secret = "fixture") =>
    service.handle(
      new Request("https://fixture.invalid/" + path, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
        body: '{"update_id":1}',
      }),
    );
  for (const path of ["telegram/owner", "dispatch", "telegram/customer/run"]) {
    if ((await request(path)).status !== 404) throw Error("public worker");
  }
  if (
    (await request("telegram/customer", "invalid")).status !== 403 ||
    (await request("telegram/customer")).status !== 204
  ) throw Error("webhook");
  const stop = new AbortController();
  const original = globalThis.fetch;
  const calls: string[] = [];
  try {
    globalThis.fetch = (url, init) => {
      const args = JSON.parse(String((init as RequestInit).body));
      if (args.p_club !== club || args.p_bot !== 12) throw Error("scope");
      calls.push(String(url).split("/").pop()!);
      if (calls.length >= 2) stop.abort();
      return Promise.resolve(Response.json(null));
    };
    await service.run(stop.signal);
    if (calls.join() !== "assistant_claim_reply,assistant_claim_staff_reply") {
      throw Error(calls.join());
    }
  } finally {
    globalThis.fetch = original;
  }
});
Deno.test(
  { ignore: net.state !== "granted" },
  async function loopbackCustomerHTTP() {
    const service = await customerService((k) => settings[k], fixture);
    if (!service) throw Error("not started");
    const server = Deno.serve(
      { hostname: "127.0.0.1", port: 0, onListen() {} },
      service.handle,
    );
    try {
      for (
        const [path, secret, status] of [
          ["owner", "fixture", 404],
          ["customer", "bad", 403],
          ["customer", "fixture", 204],
        ] as const
      ) {
        const response = await fetch(
          "http://127.0.0.1:" + server.addr.port + "/telegram/" + path,
          {
            method: "POST",
            headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
            body: '{"update_id":2}',
          },
        );
        await response.text();
        if (response.status !== status) throw Error("route " + path);
      }
    } finally {
      await server.shutdown();
    }
  },
);

const rates = {
  ...settings,
  VP_CUSTOMER_MODEL_ENABLED: "true",
  VP_CUSTOMER_MODEL_NAME: "local/fixture",
  VP_CUSTOMER_MODEL_MAX_MICROS: "9",
  VP_CUSTOMER_MODEL_PROMPT_NANO: "101",
  VP_CUSTOMER_MODEL_COMPLETION_NANO: "500",
};
Deno.test("reject invalid local pricing before starting Telegram", async () => {
  for (
    const override of [
      { MAX_MICROS: "0" },
      { PROMPT_NANO: "-1" },
      { MAX_MICROS: "1e4" },
      { NAME: "bad name" },
      { COMPLETION_NANO: "9007199254740992" },
      { PROMPT_NANO: "0", COMPLETION_NANO: "0" },
    ]
  ) {
    const env: Record<string, string> = { ...rates };
    for (const [k, v] of Object.entries(override)) {
      env["VP_CUSTOMER_MODEL_" + k] = v;
    }
    const [r] = await Promise.allSettled([
      customerService((k) => env[k], fixture),
    ]);
    if (r.status !== "rejected" || !String(r.reason).includes("tariff")) {
      throw Error("accepted invalid rate");
    }
  }
});
for (const mode of ["off", "denied", "allowed"]) {
  Deno.test("customer FAQ model " + mode, async () => {
    const env: Record<string, string> = mode === "off" ? settings : rates;
    const app = await customerService((k) => env[k], fixture);
    if (!app) throw Error("no service");
    const original = globalThis.fetch;
    const calls: string[] = [];
    let source = "", id = "", queued = false;
    try {
      globalThis.fetch = async (url, init) => {
        const params = JSON.parse(String((init as RequestInit).body));
        if (String(url) === "http://127.0.0.1:8000/v1/chat/completions") {
          if (
            params.model !== "local/fixture" ||
            new Headers((init as RequestInit).headers).has("authorization")
          ) throw Error("model");
          calls.push("model");
          return Response.json({
            model: params.model,
            usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
            choices: [{
              finish_reason: "stop",
              message: {
                content: JSON.stringify({ indexes: [0], needsStaff: false }),
              },
            }],
          });
        }
        const path = String(url).split("assistant_").pop();
        if (params.p_club !== club) throw Error("club");
        if (path === "route_inbound") return Response.json(false);
        if (path === "read_faq") {
          return Response.json([{
            id: "a",
            version: 1,
            clubId: club,
            locale: "vi",
            topic: "transport",
            visibility: "public",
            questions: ["Xe đưa đón?"],
            answer: "Có xe",
            approvedAt: 1,
            validFrom: 1,
            validUntil: Date.now() + 60000,
          }]);
        }
        if (path === "reserve_model") {
          if (params.p_max !== 9 || params.p_dept !== "concierge") {
            throw Error("rate");
          }
          id = params.p_id;
          calls.push("reserve");
          return Response.json(mode === "allowed");
        }
        if (path === "settle_model") {
          if (!id || id !== params.p_id || params.p_actual !== 2) {
            throw Error("cost");
          }
          calls.push("settle");
          return Response.json(true);
        }
        if (path === "queue_reply") {
          queued = params.p_staff === (mode !== "allowed");
          source = params.p_sources[0]?.id ?? "";
          return new Response(null, { status: 204 });
        }
        throw Error("unexpected " + path);
      };
      const response = await app.handle(
        new Request("https://fixture.invalid/telegram/customer", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({
            update_id: 1,
            message: {
              chat: { type: "private", id: 2 },
              from: { id: 2, is_bot: false, language_code: "vi" },
              text: "Có xe đón ở sân bay không?",
            },
          }),
        }),
      );
      if (
        response.status !== 204 || calls.join() !== (mode === "off"
            ? ""
            : mode === "denied"
            ? "reserve"
            : "reserve,model,settle") ||
        !queued || source !== (mode === "allowed" ? "a" : "")
      ) {
        throw Error(
          "unexpected " + response.status + " " + calls.join() + " source=" +
            source,
        );
      }
    } finally {
      globalThis.fetch = original;
    }
  });
}

for (const scenario of ["accepted", "service stop", "HTTP stop", "metrics off", "receipt paused", "missing message", "receipt unavailable"]) {
  const http = scenario === "HTTP stop", shutdown = http || scenario === "service stop";
  Deno.test("shutdown during private lookup delivery · " + scenario,
    { ignore: http && net.state !== "granted" }, async () => {
    const env: Record<string, string> = { ...settings, VP_CUSTOMER_TICKET_ENABLED: "true",
      VP_CUSTOMER_AUTO_REPLIES_ENABLED: "false", VP_CUSTOMER_STAFF_REPLIES_ENABLED: "false",
      VP_CUSTOMER_LOOKUP_METRICS_ENABLED: scenario === "metrics off" ? "false" : "true",
      VP_AI_PAUSED_TOOLS: scenario === "receipt paused" ? "lookup_accepted" : "" };
    const bot = fixture(), original = globalThis.fetch;
    const app = await customerService(k => env[k], () => bot);
    if (!app) throw Error("missing customer service");
    const calls: string[] = [], chat = { id: 81, type: "private" };
    const date = Math.floor(Date.now() / 1000);
    let sends = 0, matched = false, stoppedBeforeRelease = false;
    const stop = new AbortController();
    bot.api.config.use((_prev, method) => {
      if (method !== "sendMessage") throw Error("unexpected send");
      sends++;
      if (shutdown) stop.abort();
      else env.VP_CUSTOMER_ENABLED = "false";
      return Promise.resolve({ ok: true, result: scenario === "missing message" ? true : { chat, message_id: 812 } }) as never;
    });
    const server = http ? serveCustomerWebhook(app.handle, stop.signal, 0) : undefined;
    const request = (update_id: number, origin = "https://fixture.invalid") => new Request(origin + "/telegram/customer", {
      method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
      body: JSON.stringify({ update_id, message: { text: "/ticket VINREG12345678", date,
        message_id: update_id, chat, from: { id: chat.id, is_bot: false, language_code: "vi" } } }),
    });
    try {
      globalThis.fetch = (url, init) => {
        const op = String(url).split("assistant_").pop()!;
        calls.push(op);
        if (op === "direct_begin") return Promise.resolve(Response.json(crypto.randomUUID()));
        if (op === "ticket") return Promise.resolve(Response.json({
          registration: "confirmed", payment: "confirmed", seat: "current", tableNumber: 9, seatNumber: 8,
        }));
        if (op === "lookup_accepted") {
          const row = JSON.parse(String(init && "body" in init ? init.body : ""));
          matched = row.p_club === club && row.p_bot === 12 && row.p_chat === chat.id &&
            row.p_update === 21 && row.p_sent === date && row.p_message === 812 && row.p_kind === "ticket";
          if (scenario === "receipt unavailable") throw Error("offline");
          // Let the one-second worker poll finish before the receipt comes back.
          if (shutdown) {
            return new Promise(resolve => setTimeout(() => resolve(Response.json(true)), 1200));
          }
        }
        return Promise.resolve(Response.json(true));
      };
      const done = shutdown ? app.run(stop.signal).then(() => {
        stoppedBeforeRelease = calls.at(-1) !== "direct_end";
      }) : undefined;
      const first = server
        ? await original(request(21, "http://127.0.0.1:" + server.addr.port))
        : await app.handle(request(21));
      await first.text();
      const next = await app.handle(request(22));
      stop.abort();
      await done;
      if (stoppedBeforeRelease) throw Error("service exited before receipt and release");
      const record = scenario === "accepted" || shutdown || scenario === "receipt unavailable";
      const expected = record ? "direct_begin,ticket,lookup_accepted,direct_end" : "direct_begin,ticket,direct_end";
      if (first.status !== 204 || next.status !== 503 || sends !== 1 || matched !== record || calls.join() !== expected) {
        throw Error("shutdown receipt " + calls.join());
      }
    } finally { stop.abort(); globalThis.fetch = original; await server?.finished; }
  });
}

Deno.test("HTTP shutdown drains two private tickets with separate receipts",
  { ignore: net.state !== "granted" }, async () => {
    const env: Record<string, string> = { ...settings, VP_CUSTOMER_TICKET_ENABLED: "true",
      VP_CUSTOMER_LOOKUP_METRICS_ENABLED: "true", VP_CUSTOMER_AUTO_REPLIES_ENABLED: "false",
      VP_CUSTOMER_STAFF_REPLIES_ENABLED: "false" };
    const bot = fixture(), original = globalThis.fetch;
    const app = await customerService(k => env[k], () => bot);
    if (!app) throw Error("missing service");
    const stop = new AbortController(), both = Promise.withResolvers<void>();
    const server = serveCustomerWebhook(app.handle, stop.signal, 0);
    const sent: string[] = [], receipts: string[] = [], released: number[] = [];
    const timer = setTimeout(() => both.reject(Error("missing parallel delivery")), 5000);
    bot.api.config.use(async (_prev, method, payload) => {
      if (method !== "sendMessage" || !("chat_id" in payload) || !("text" in payload)) throw Error("send");
      const id = Number(payload.chat_id);
      sent.push(id + ":" + String(payload.text).includes("Ghế " + (id - 80)));
      if (sent.length === 2) {
        stop.abort();
        both.resolve();
      }
      await both.promise;
      return { ok: true, result: { chat: { id, type: "private" }, message_id: id + 100 } } as never;
    });
    const done = app.run(stop.signal);
    try {
      globalThis.fetch = async (url, init) => {
        const op = String(url).split("assistant_").pop();
        const row = JSON.parse(String(init && "body" in init ? init.body : ""));
        if (op === "direct_begin") return Response.json(crypto.randomUUID());
        if (op === "ticket") return Response.json({ registration: "confirmed", payment: "confirmed",
          seat: "current", tableNumber: 9, seatNumber: row.p_chat - 80 });
        if (op === "lookup_accepted") {
          receipts.push([row.p_chat, row.p_update, row.p_message, row.p_kind].join("/"));
          if (row.p_chat === 81) throw Error("receipt unavailable");
          await new Promise(resolve => setTimeout(resolve, 50));
          return Response.json(true);
        }
        if (op === "direct_end") released.push(row.p_chat);
        return Response.json(true);
      };
      const statuses = await Promise.all([81, 82].map(async id => {
        const r = await original("http://127.0.0.1:" + server.addr.port + "/telegram/customer", {
          method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({ update_id: id + 10, message: { text: "/ticket VINREG123456" + id,
            date: Math.floor(Date.now()/1000), message_id: id, chat: { id, type: "private" },
            from: { id, is_bot: false, language_code: "vi" } } }),
        });
        await r.text();
        return r.status;
      }));
      if (statuses.join() !== "204,204" || sent.sort().join() !== "81:true,82:true" ||
        receipts.sort().join() !== "81/91/181/ticket,82/92/182/ticket" || released.sort().join() !== "81,82") {
        throw Error("parallel shutdown lost a response or mixed receipts");
      }
    } finally {
      clearTimeout(timer);
      stop.abort();
      try { await Promise.all([done, server.finished]); }
      finally { globalThis.fetch = original; }
    }
  });

Deno.test("private ticket and pairing controls cover admission and late delivery independently", async () => {
  const env = { ...settings };
  const bot = fixture();
  const service = await customerService((key) => env[key], () => bot);
  if (!service) throw Error("missing customer handler");
  const sent: string[] = [], calls: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      typeof payload.text !== "string" || !("protect_content" in payload) ||
      !payload.protect_content
    ) throw Error("private delivery");
    sent.push(payload.text);
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  const original = globalThis.fetch;
  const proof = crypto.randomUUID();
  let stop = "";
  let seq = 0;
  const send = async (text: string) => {
    const res = await service.handle(
      new Request("https://fixture.invalid/telegram/customer", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
        body: JSON.stringify({
          update_id: ++seq,
          message: {
            text,
            date: 123,
            message_id: seq,
            chat: { type: "private", id: 81 },
            from: { id: 81, is_bot: false, language_code: "vi" },
          },
        }),
      }),
    );
    if (!res.ok) throw Error("webhook");
  };
  try {
    globalThis.fetch = (url) => {
      if (String(url).endsWith("/rpc/assistant_direct_begin")) return Promise.resolve(Response.json(crypto.randomUUID()));
      if (String(url).endsWith("/rpc/assistant_direct_end")) return Promise.resolve(Response.json(true));
      const route = String(url).split("/").pop()!;
      calls.push(route);
      if (stop) env[stop] = "false";
      return Promise.resolve(
        Response.json(
          route === "assistant_pair" ? proof : {
            registration: "confirmed",
            payment: "confirmed",
            seat: "current",
            tableNumber: 9,
            seatNumber: 8,
          },
        ),
      );
    };
    const ticket = "/ticket VINREG12345678",
      pair = "/start vp_" + crypto.randomUUID();
    for (
      const [tool, cmd, route, expected] of [
        ["TICKET", ticket, "assistant_ticket", "Ghế 8"],
        ["PAIR", pair, "assistant_pair", proof],
      ]
    ) {
      const flag = "VP_CUSTOMER_" + tool + "_ENABLED";
      const before = calls.length, delivered = sent.length;
      await send(cmd);
      if (calls.length !== before || sent.length !== delivered) {
        throw Error("tool should default off: " + tool);
      }
      for (stop of [flag, "VP_CUSTOMER_ENABLED", ""]) {
        env[flag] = env.VP_CUSTOMER_ENABLED = "true";
        await send(cmd);
        if (calls.at(-1) !== route || (stop && sent.length !== delivered)) {
          throw Error("late delivery " + tool);
        }
      }
      if (
        calls.length !== before + 3 || sent.length !== delivered + 1 ||
        !sent.at(-1)?.includes(expected)
      ) throw Error("restore " + tool);
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("campaign authorization outage stops private sends but keeps customer and staff polling", async () => {
  const service = await customerService(
    (k) => k === "VP_CUSTOMER_PRIVATE_CAMPAIGNS_ENABLED" ? "true" : settings[k],
    fixture,
  );
  if (!service) throw Error("not started");
  const stop = new AbortController();
  const original = globalThis.fetch, log = console.error;
  const errors: string[] = [], calls: string[] = [];
  const timer = setTimeout(() => stop.abort(), 4000);
  try {
    console.error = (...args) => errors.push(args.join(" "));
    globalThis.fetch = (url) => {
      const op = String(url).split("/").pop()!;
      calls.push(op);
      if (op === "assistant_private_claim_due") {
        return Promise.resolve(
          Response.json({
            attempt: crypto.randomUUID(),
            chat: 81,
            body: "private test body",
          }),
        );
      }
      if (op === "assistant_private_authorize") {
        throw Error("private test body");
      }
      if (
        calls.filter((v) => v === "assistant_claim_staff_reply").length === 2
      ) stop.abort();
      return Promise.resolve(Response.json(null));
    };
    await service.run(stop.signal);
    if (
      calls.filter((v) => v === "assistant_private_claim_due").length !== 1 ||
      calls.filter((v) => v === "assistant_private_authorize").length !== 1 ||
      calls.filter((v) => v === "assistant_claim_reply").length !== 2 ||
      calls.filter((v) => v === "assistant_claim_staff_reply").length !== 2 ||
      calls.includes("assistant_private_finish") ||
      errors.length !== 1 || !errors[0].includes("Private campaign") ||
      errors[0].includes("private test body")
    ) throw Error("worker isolation");
  } finally {
    stop.abort();
    clearTimeout(timer);
    globalThis.fetch = original;
    console.error = log;
  }
});

for (const broken of ["customer", "staff", "both"]) {
  Deno.test("receipt storage failure isolation: " + broken, async () => {
    const bot = fixture(), stop = new AbortController();
    const service = await customerService((key) => settings[key], () => bot);
    if (!service) throw Error("customer service unavailable");
    const original = globalThis.fetch, log = console.error;
    const warnings: string[] = [], sent: number[] = [], receipts: string[] = [];
    const claims = { customer: 0, staff: 0 };
    const timeout = setTimeout(() => stop.abort(), 4500);
    bot.api.config.use((_prev, method, payload) => {
      if (
        method !== "sendMessage" || !("chat_id" in payload) ||
        typeof payload.chat_id !== "number"
      ) throw Error("send");
      sent.push(payload.chat_id);
      return Promise.resolve({
        ok: true,
        result: {
          chat: { type: "private", id: payload.chat_id },
          message_id: 701,
        },
      }) as never;
    });
    try {
      console.error = (...args) => warnings.push(args.join(" "));
      globalThis.fetch = (url) => {
        const op = String(url).split("/").pop()!;
        const staff = op.includes("staff");
        const lane = staff ? "staff" : "customer";
        if (op.startsWith("assistant_claim_")) {
          claims[lane]++;
          if (claims[lane] > 1) {
            stop.abort();
            return Promise.resolve(Response.json(null));
          }
          return Promise.resolve(Response.json({
            state: "sending",
            attempt: crypto.randomUUID(),
            botId: 12,
            ...(staff
              ? { key: crypto.randomUUID(), chatId: 82, text: "staff test" }
              : {
                key: "12:11",
                chatId: 81,
                locale: "vi",
                answers: ["answer test"],
                needsStaff: false,
              }),
          }));
        }
        if (op === "assistant_authorize_staff_reply") return Promise.resolve(Response.json(true));
        if (!op.startsWith("assistant_finish_")) {
          throw Error("unexpected operation");
        }
        receipts.push(lane);
        if (broken === "both" || broken === lane) {
          throw Error("private test detail");
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      };
      const [result] = await Promise.allSettled([service.run(stop.signal)]);
      if (
        sent.join() !== "81,82" || receipts.join() !== "customer,staff" ||
        claims.customer !== (broken === "staff" ? 2 : 1) ||
        claims.staff !== (broken === "customer" ? 2 : 1) ||
        (result.status === "rejected") !== (broken === "both") ||
        warnings.length !== (broken === "both" ? 2 : 1) ||
        warnings.some((line) =>
          line.includes("test") || !line.includes("Reconcile")
        )
      ) throw Error("support isolation or replay");
    } finally {
      stop.abort();
      clearTimeout(timeout);
      globalThis.fetch = original;
      console.error = log;
    }
  });
}

for (const lane of ["customer", "staff"]) {
  for (const stage of ["claim", "send"]) {
    Deno.test("shutdown during " + lane + " " + stage + " preserves receipt", async () => {
      const bot = fixture(), stop = new AbortController();
      const original = globalThis.fetch;
      const attempt = crypto.randomUUID();
      let sends = 0;
      const receipts: unknown[] = [];
      bot.api.config.use(() => {
        sends++;
        stop.abort();
        return Promise.resolve({ ok: true, result: { chat: { type: "private", id: 81 }, message_id: 99 } }) as never;
      });
      const service = await customerService(k => settings[k], () => bot);
      if (!service) throw Error("not started");
      try {
        globalThis.fetch = (url, init) => {
          const op = String(url).split("/").pop()!;
          if (op.startsWith("assistant_claim_")) {
            if (op.includes("staff") !== (lane === "staff")) return Promise.resolve(Response.json(null));
            if (stage === "claim") stop.abort();
            return Promise.resolve(Response.json({
              state: "sending", attempt, botId: 12, chatId: 81,
              ...(lane === "staff" ? { key: crypto.randomUUID(), text: "reply" } :
                { key: "12:11", locale: "vi", answers: ["reply"], needsStaff: false }),
            }));
          }
          const body = JSON.parse(String((init as RequestInit).body));
          if (op === "assistant_authorize_staff_reply" && lane === "staff" && body.p_attempt === attempt) {
            return Promise.resolve(Response.json(true));
          }
          if (!op.startsWith("assistant_finish_") || body.p_attempt !== attempt) throw Error("wrong receipt");
          receipts.push(body.p_message);
          return Promise.resolve(new Response(null,{status:204}));
        };
        await service.run(stop.signal);
        if (sends !== Number(stage === "send") || receipts.length !== 1 ||
          receipts[0] !== (stage === "send" ? 99 : null)) throw Error("late send or lost receipt");
        const res = await service.handle(new Request("https://fixture.invalid/telegram/customer"));
        if (res.status !== 503) throw Error("still accepting updates");
      } finally {
        globalThis.fetch = original;
      }
    });
  }
}

Deno.test("already stopped customer instance neither polls nor restarts", async () => {
  const service = await customerService(k => settings[k], fixture);
  if (!service) throw Error("not started");
  const stop = new AbortController();
  stop.abort();
  let calls = 0;
  const original = globalThis.fetch;
  try {
    globalThis.fetch = () => { calls++; throw Error("unexpected request"); };
    await service.run(stop.signal);
    const [restart] = await Promise.allSettled([service.run(stop.signal)]);
    if (calls || restart.status !== "rejected") throw Error("reused stopped bindings");
  } finally {
    globalThis.fetch = original;
  }
});

for (const lane of ["auto", "staff"]) {
  for (const stage of ["paused", "bad-setting", "claim", "authorize", "send"]) {
    if (stage === "authorize" && lane !== "staff") continue;
    Deno.test("pause only " + lane + " replies at " + stage, async () => {
      const key = "VP_CUSTOMER_" + lane.toUpperCase() + "_REPLIES_ENABLED";
      const paused = stage === "paused" || stage === "bad-setting";
      const env = { ...settings, [key]: stage === "bad-setting" ? "yes" : paused ? "false" : "true" };
      const bot = fixture(), stop = new AbortController();
      const service = await customerService(k => env[k], () => bot);
      if (!service) throw Error("service disabled");
      const original = globalThis.fetch;
      const claims: string[] = [], sent: string[] = [], finished: string[] = [];
      const timeout = setTimeout(() => stop.abort(), 3000);
      bot.api.config.use((_prev, method, payload) => {
        if (method !== "sendMessage" || !("chat_id" in payload)) throw Error("unexpected send");
        const source = payload.chat_id === 81 ? "auto" : "staff";
        sent.push(source);
        if (lane === source && stage === "send") env[key] = "false";
        return Promise.resolve({ok:true,result:{chat:{type:"private",id:payload.chat_id},message_id:71}}) as never;
      });
      try {
        globalThis.fetch = (url, init) => {
          const op = String(url).split("/").pop()!;
          const source = op.includes("staff") ? "staff" : "auto";
          if (op.startsWith("assistant_claim_")) {
            if (paused && source === "auto" && claims.includes(source)) {
              stop.abort();
              return Promise.resolve(Response.json(null));
            }
            claims.push(source);
            if (lane === source && stage === "claim") env[key] = "false";
            return Promise.resolve(Response.json({
              state: "sending", attempt: source, botId: 12,
              ...(source === "staff" ? {chatId:82,key:crypto.randomUUID(),text:"staff"} :
                {chatId:81,key:"12:12",locale:"vi",answers:["auto"],needsStaff:false}),
            }));
          }
          if (op === "assistant_authorize_staff_reply") {
            if (stage === "authorize") env[key] = "false";
            return Promise.resolve(Response.json(true));
          }
          const body = JSON.parse(String((init as RequestInit).body));
          if (!op.startsWith("assistant_finish_") || body.p_attempt !== source) throw Error("wrong receipt");
          finished.push(source + "/" + body.p_message);
          if (source === "staff") stop.abort();
          return Promise.resolve(new Response(null, {status:204}));
        };
        await service.run(stop.signal);
        const active = ["auto","staff"].filter(s => !paused || s !== lane);
        const delivered = active.filter(s => s !== lane || stage === "send");
        if (claims.join() !== active.join() || sent.join() !== delivered.join() ||
          finished.join() !== active.map(s => s + "/" + (delivered.includes(s) ? 71 : null)).join()) {
          throw Error(JSON.stringify({claims,sent,finished}));
        }
      } finally {
        clearTimeout(timeout);
        globalThis.fetch = original;
      }
    });
  }
}
