import { createClubTransport } from "./clubTransport.ts";
import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";
import { createCustomerRuntime } from "./customerRuntime.ts";

// Only invoked by tests/assistant/run-local.mjs --http. No Telegram network.
const origin = "http://127.0.0.1:56484";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated fixture required");

const sent: string[] = [];
for (const [i, expected] of ["12:00 UTC", "16:00 UTC"].entries()) {
  if (
    (Deno.args.includes("--assigned") || Deno.args.includes("--staff")) &&
    i === 0
  ) continue;
  const clubId = "92000000-0000-4000-8000-00000000000" + (i + 1);
  if (Deno.args.includes("--calendar-change") && i === 0) continue;
  const uncertain = Deno.args.includes("--uncertain");
  if (uncertain && i !== 0) continue;
  const bot = new Bot("offline", {
    botInfo: {
      id: 220 + i,
      is_bot: true,
      first_name: "Test",
      username: "fixture_bot",
      can_join_groups: false,
      can_read_all_group_messages: false,
      supports_inline_queries: false,
      can_connect_to_business: false,
      has_main_web_app: false,
    },
  });
  bot.api.config.use((_prev, method, payload) => {
    if (
      method !== "sendMessage" || !("text" in payload) ||
      typeof payload.text !== "string"
    ) throw Error("unexpected API");
    if (!("chat_id" in payload) || payload.chat_id !== (Deno.args.includes("--calendar-change") ? 78 : 77)) {
      throw Error("wrong chat");
    }
    if (Deno.args.includes("--calendar-change") && "reply_markup" in payload && payload.reply_markup) {
      throw Error("feedback offered for a stale schedule");
    }
    sent.push(payload.text);
    return Promise.resolve({
      ok: true,
      result: {
        chat: { id: payload.chat_id, type: uncertain ? (sent.length === 1 ? "group" : undefined) : "private" },
        message_id: 20 + sent.length,
      },
    }) as never;
  });
  let enabled = false;
  const worker = createCustomerRuntime({
    bot,
    clubId,
    secret: "offline",
    origin,
    token,
    enabled: () => enabled,
    pairEnabled: () => Deno.args.includes("--pair"),
    ticketEnabled: () => Deno.args.includes("--assigned"),
  });
  const endpoint = "http://127.0.0.1:56485/";
  const server = Deno.serve({
    hostname: "127.0.0.1",
    port: 56485,
    onListen: () => {},
  }, worker.webhook);
  try {
    const webhook = (req: Request) => fetch(req);
    const update = () => {
      return new Request(endpoint, {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "offline" },
        body: JSON.stringify({
          update_id: 1,
          message: {
            chat: { id: 77, type: "private" },
            from: { id: 77, is_bot: false, language_code: "vi" },
            text: "Start?",
          },
        }),
      });
    };
    if (uncertain) {
      enabled = true;
      for (const id of [98, 99]) {
        const req = update();
        const data = await req.json();
        data.update_id = id;
        data.message.message_id = id;
        const post = () => webhook(new Request(endpoint, {
          method: "POST", headers: req.headers, body: JSON.stringify(data),
        }));
        if (!(await post()).ok || await worker.dispatchOne() !== "unknown" ||
          !(await post()).ok || await worker.dispatchOne() !== "empty" ||
          sent.length !== id - 97 || sent.at(-1) !== expected) throw Error("ambiguous FAQ receipt");
      }
      continue;
    }
    if (Deno.args.includes("--calendar-change")) {
      enabled = true;
      const transport = createClubTransport(origin, token, {
        channel: "customer", club: clubId, bot: bot.botInfo.id,
      });
      let reads = 0;
      const receive = createServerWebhook({
        bot: new Bot("offline", { botInfo: bot.botInfo }), clubId, secret: "offline",
      }, async (path, init) => {
        const response = await transport(path, init);
        if (path !== "/rest/v1/rpc/assistant_read_faq" || ++reads !== 1) return response;
        // Simulate an older club timezone on the first projection only.
        const rows = await response.json();
        const event = rows.find((row: { id: string }) => row.id === "midnight");
        if (event?.schedule?.dayOffset !== 1) throw Error("missing day fixture");
        event.schedule.dayOffset = 0;
        return Response.json(rows);
      });
      const request = update();
      const data = await request.json();
      data.update_id = 97;
      data.message.message_id = 19;
      data.message.chat.id = data.message.from.id = 78;
      data.message.text = "Lịch giải hôm nay?";
      const send = () => receive(new Request(endpoint, {
        method: "POST", headers: request.headers, body: JSON.stringify(data),
      }));
      const response = await send();
      if (!response.ok || reads !== 2 || await worker.dispatchOne() !== "accepted" ||
          !sent[0]?.includes("gặp lễ tân") || sent[0].includes("Midnight") ||
          !(await send()).ok || await worker.dispatchOne() !== "empty" || sent.length !== 1) {
        throw Error("calendar change needs one staff offer");
      }
      console.log("PASS changed calendar day, one staff offer on replay");
      // Leave through finally so the local listener is closed.
      continue;
    }
    if (Deno.args.includes("--pair")) {
      enabled = true;
      const player = Deno.env.get("FIXTURE_PLAYER");
      if (!player) throw Error("missing local player");
      const rpc = async (
        name: string,
        args: Record<string, unknown> = {},
        jwt = player,
      ) => {
        const r = await fetch(origin + "/rpc/assistant_" + name, {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: "Bearer " + jwt,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ p_club: clubId, ...args }),
        });
        if (!r.ok) throw Error(name + " status " + r.status);
        return await r.json();
      };
      const challenge = await rpc("link_start");
      const pair = async (id: number) => {
        const req = update();
        const data = await req.json();
        data.update_id = id;
        data.message.text = "/start vp_" + challenge;
        const r = await webhook(
          new Request(endpoint, {
            method: "POST",
            headers: req.headers,
            body: JSON.stringify(data),
          }),
        );
        if (!r.ok) throw Error("pair status " + r.status);
        await r.text();
      };
      const before = sent.length;
      await Promise.all([pair(101), pair(102)]);
      if (sent.length !== before + 1) throw Error("proof count");
      const p_code = sent.at(-1)?.split("\n").at(-1);
      if (!p_code || p_code === challenge) throw Error("missing proof");
      const results = await Promise.all([
        rpc("link_confirm", { p_code }),
        rpc("link_confirm", { p_code }),
      ]);
      const p_binding = await rpc("my_link");
      if (
        !p_binding || results.filter((x) => x === p_binding).length !== 1 ||
        !results.includes(null)
      ) throw Error("confirmation race");
      const actor = () =>
        rpc("link_actor", { p_binding, p_chat: 77, p_bot: 220 + i }, token);
      if (await actor() !== "91000000-0000-4000-8000-000000000001") {
        throw Error("actor");
      }
      if (
        await rpc("unlink", { p_binding }) !== true || await actor() !== null ||
        await rpc("my_link") !== null
      ) throw Error("revoke");
      continue;
    }
    if (Deno.args.includes("--staff")) {
      if (await worker.dispatchStaffOne() !== "disabled") {
        throw Error("disabled staff transport");
      }
      enabled = true;
      const states = await Promise.all([
        worker.dispatchStaffOne(),
        worker.dispatchStaffOne(),
      ]);
      if (
        states.sort().join() !== "accepted,empty" || sent.length !== 1 ||
        sent[0] !== "Support <TEST>" || await worker.dispatchOne() !== "empty"
      ) throw Error("staff delivery");
      continue;
    }
    if (Deno.args.includes("--assigned")) {
      enabled = true;
      const incoming = update();
      const body = await incoming.json();
      for (const [index, question] of ["Start?", "Tôi ngồi bàn nào?", "Sửa nội quy CLB"].entries()) {
        body.message.text = question;
        body.update_id = 7 + index;
        body.message.message_id = 32 + index;
        for (let n = 0; n < 2; n++) {
          const response = await webhook(
            new Request(endpoint, {
              method: "POST",
              headers: incoming.headers,
              body: JSON.stringify(body),
            }),
          );
          if (!response.ok) throw Error("assigned message failed");
        }
      }
      if (await worker.dispatchOne() !== "empty" || sent.length) {
        throw Error("bot spoke during assignment");
      }
      body.message.text = "Tôi ngồi ghế nào? VINREG12345";
      body.update_id = 10;
      body.message.message_id = 35;
      const guidance = await webhook(new Request(endpoint, {
        method: "POST", headers: incoming.headers, body: JSON.stringify(body),
      }));
      if (!guidance.ok || sent.length || await worker.dispatchOne() !== "empty") {
        throw Error("partial ticket entered staff or public routing");
      }
      body.message.text = "/ticket VINREG12345678";
      body.update_id = 11;
      body.message.message_id = 36;
      const ticket = await webhook(new Request(endpoint, {
        method: "POST", headers: incoming.headers, body: JSON.stringify(body),
      }));
      if (!ticket.ok || sent.length) throw Error("private ticket reply during assignment");
      console.log("PASS assigned inbound, retry and silent private tickets");
      continue;
    }
    if (
      (await webhook(update())).status !== 503 ||
      await worker.dispatchOne() !== "disabled"
    ) throw Error("disabled");
    enabled = true;
    const invalid = update();
    invalid.headers.delete("X-Telegram-Bot-Api-Secret-Token");
    if ((await webhook(invalid)).status !== 403) throw Error("secret");
    const responses = await Promise.all([webhook(update()), webhook(update())]);
    if (responses.some((r) => r.status !== 204)) throw Error("webhook failed");
    enabled = false;
    if (await worker.dispatchOne() !== "disabled" || sent.length !== 4 * i) {
      throw Error("pending delivery while disabled");
    }
    enabled = true;
    const results = await Promise.all([
      worker.dispatchOne(),
      worker.dispatchOne(),
    ]);
    if (
      results.sort().join() !== "accepted,empty" || sent.length !== 4 * i + 1 ||
      sent[4 * i] !== expected
    ) throw Error("dispatch failed " + results.join());
    if (
      !(await webhook(update())).ok || await worker.dispatchOne() !== "empty"
    ) {
      throw Error("retry");
    }
    if (i === 1) {
      // The second club cannot access the first bot's receipt.
      const source = await createClubTransport(origin, token, {
        channel: "customer", club: clubId, bot: 220,
      })(
        "/rest/v1/rpc/assistant_reply_context",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            p_club: clubId,
            p_chat: 77,
            p_bot: 220,
            p_message: 21,
          }),
        },
      );
      if (!source.ok || await source.json() !== null) {
        throw Error("foreign context");
      }
      const req = update();
      const data = await req.json();
      data.update_id = 2;
      data.message.text = "Lịch giải ngày mai?";
      const response = await webhook(
        new Request(endpoint, {
          method: "POST",
          headers: req.headers,
          body: JSON.stringify(data),
        }),
      );
      if (
        !response.ok || await worker.dispatchOne() !== "accepted" ||
        !/^Midnight · [0-9-]+ 00:00 Asia\/Ho_Chi_Minh$/.test(sent.at(-1) ?? "")
      ) throw Error("calendar");
      for (
        const [index, text] of [
          "Chưa có thông tin",
          "Không",
          "Start?\nSửa nội quy CLB",
          "Có",
        ].entries()
      ) {
        const incoming = update();
        const body = await incoming.json();
        body.message.text = text;
        body.update_id = 3 + index;
        body.message.message_id = 27 + index * 2;
        if (index % 2) {
          body.message.reply_to_message = {
            message_id: 26 + index,
            from: { id: 221, is_bot: true },
            chat: { type: "private", id: 77 },
          };
        }
        const send = () =>
          webhook(
            new Request(endpoint, {
              method: "POST",
              headers: incoming.headers,
              body: JSON.stringify(body),
            }),
          );
        const responses = await Promise.all([send(), send()]);
        if (
          responses.some((r) => r.status !== 204) ||
          await worker.dispatchOne() !== "accepted" ||
          await worker.dispatchOne() !== "empty"
        ) throw Error("support replay");
        const expected = index === 1
          ? "không tạo"
          : index === 3
          ? "đã ghi nhận"
          : "gặp lễ tân";
        if (index === 2 && !sent.at(-1)?.startsWith("16:00 UTC")) {
          throw Error("public schedule missing from mixed handoff");
        }
        if (!sent.at(-1)?.toLowerCase().includes(expected)) {
          throw Error("unexpected support outcome");
        }
      }
    } else {
      const req = update();
      const data = await req.json();
      data.update_id = 2;
      data.message.text = "Price?\nStart?";
      data.message.reply_to_message = {
        message_id: 21,
        from: { id: 220, is_bot: true },
        chat: { id: 77, type: "private" },
      };
      const res = await webhook(
        new Request(endpoint, {
          method: "POST",
          headers: req.headers,
          body: JSON.stringify(data),
        }),
      );
      if (
        !res.ok || await worker.dispatchOne() !== "accepted" ||
        sent.at(-1) !== "100 TEST\n\n" + expected
      ) throw Error("context");
      data.update_id = 3;
      data.message.text = "Price?";
      delete data.message.reply_to_message;
      const unclear = await webhook(
        new Request(endpoint, {
          method: "POST",
          headers: req.headers,
          body: JSON.stringify(data),
        }),
      );
      if (
        !unclear.ok || await worker.dispatchOne() !== "accepted" ||
        !sent.at(-1)?.includes("tên giải") || sent.at(-1)?.includes("TEST")
      ) throw Error("missing clarification");
      data.update_id = 4;
      data.message.message_id = 24;
      data.message.text = "Flight B";
      const choice = await webhook(
        new Request(endpoint, {
          method: "POST",
          headers: req.headers,
          body: JSON.stringify(data),
        }),
      );
      if (
        !choice.ok || await worker.dispatchOne() !== "accepted" ||
        sent.at(-1) !== "200 TEST"
      ) throw Error("pending choice");
    }
  } finally {
    await server.shutdown();
  }
}
if (!Deno.args.includes("--calendar-change") && !Deno.args.includes("--uncertain")) console.log(
  Deno.args.includes("--pair")
    ? "PASS local identity"
    : "PASS HTTP two club schedules, duplicate webhook, concurrent workers and replay",
);
