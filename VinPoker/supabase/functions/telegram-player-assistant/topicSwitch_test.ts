import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";
import { createReplyWorker } from "./replyWorker.ts";

const examples = [
  ["vi", "Giá bao nhiêu?", "Giờ chuyến bay?"],
  ["en", "How much?", "When is the plane due?"],
  ["zh-CN", "费用多少？", "飞机几点到？"],
  ["ko", "얼마인가요?", "비행기 도착 시간은?"],
  ["ja", "料金は？", "飛行機の到着時刻は？"],
  ["th", "ราคาเท่าไหร่", "เครื่องบินถึงกี่โมง"],
];

for (const [group, [locale, price, plane]] of examples.entries()) {
  for (
    const mode of [
      "switch",
      "option",
      "thread",
      "withdrawn",
      "alias",
      "multi",
      "mixed",
      "partial",
      "two choices",
    ]
  ) {
    Deno.test(
      "Telegram " + locale + " pending tournament → " + mode,
      async () => {
        const bot = new Bot("offline", {
          botInfo: {
            id: 117,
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
        const start = "2099-01-01T05:00:00Z";
        const base = {
          clubId: "A",
          locale,
          version: 1,
          visibility: "public",
          approvedAt: 1,
          validFrom: 1,
          validUntil: 100,
        };
        const rows = [
          ...["a", "b"].map((id) => ({
            ...base,
            id,
            topic: "schedule",
            questions: [price],
            schedule: { id, startTime: start },
            answer: id === "a" ? "100 TEST" : "200 TEST",
          })),
          {
            ...base,
            id: "room",
            topic: "room",
            questions: ["Hotel?"],
            answer: "Hotel TEST",
          },
          {
            ...base,
            id: "air",
            topic: "transport",
            questions: [plane],
            answer: "16:00 UTC+7",
          },
        ];
        const chat = { type: "private", id: 77 };
        const sent: string[] = [];
        bot.api.config.use((_prev, method, payload) => {
          if (
            method !== "sendMessage" || !("text" in payload) ||
            !("chat_id" in payload) ||
            payload.chat_id !== chat.id || !("protect_content" in payload) ||
            !payload.protect_content
          ) {
            throw Error("wrong delivery");
          }
          sent.push(String(payload.text));
          return Promise.resolve({
            ok: true,
            result: { chat, message_id: 100 + sent.length },
          }) as never;
        });
        type Ref = { id: string; version: number };
        let options: Ref[] = [];
        let next: Record<string, unknown> | null = null;
        const receipts: number[] = [];
        const intake: string[] = [];
        let reads = 0;
        const rpc = async (path: string, init: RequestInit) => {
          if (
            path.startsWith("/rest/v1/tournaments?") &&
            (mode === "option" || mode === "mixed")
          ) {
            return Response.json([{
              id: "b",
              club_id: "A",
              status: "scheduled",
              start_time: start,
              deleted_at: null,
            }]);
          }
          const args = await new Response(init.body).json();
          if (args.p_club !== "A") throw Error("wrong club");
          const empty = new Response(null, { status: 204 });
          switch (path.split("/").pop()) {
            case "assistant_route_inbound":
              return Response.json(false);
            case "assistant_read_faq":
              return Response.json(
                ++reads === 3 && mode === "withdrawn" ? rows.slice(0, 2) : rows,
              );
            case "assistant_reply_context":
              return Response.json(null);
            case "assistant_pending_question":
              if (
                args.p_bot !== 117 || args.p_chat !== 77 ||
                args.p_parent !==
                  (mode === "thread" && receipts.length ? 101 : null)
              ) throw Error("scope");
              return Response.json(
                !receipts.length ? null : {
                  clubId: "A",
                  locale,
                  options: options.map((ref) => ({
                    ...ref,
                    name: ref.id === "a"
                      ? "Flight A"
                      : mode === "alias"
                      ? plane
                      : "Flight B",
                  })),
                },
              );
            case "assistant_options_reply":
            case "assistant_queue_reply": {
              if (
                args.p_chat !== 77 || args.p_locale !== locale || next
              ) throw Error("queue scope");
              if (args.p_options) options = args.p_options;
              if (args.p_standalone) intake.push(args.p_key);
              next = {
                state: "sending",
                attempt: "fixture",
                chatId: 77,
                key: args.p_key,
                locale,
                clarification: args.p_kind,
                needsStaff: args.p_staff ?? false,
                answers: (args.p_sources ?? []).map((ref: Ref) =>
                  rows.find((row) =>
                    row.id === ref.id && row.version === ref.version
                  )?.answer
                ),
              };
              return empty;
            }
            case "assistant_claim_reply": {
              const item = next;
              next = null;
              return Response.json(item);
            }
            case "assistant_finish_feedback_reply":
            case "assistant_finish_reply":
              receipts.push(args.p_message);
              return empty;
            default:
              throw Error("unexpected operation");
          }
        };
        const handle = createServerWebhook({
          bot,
          clubId: "A",
          secret: "fixture",
          now: () => 5,
        }, rpc);
        const worker = createReplyWorker(bot, "A", rpc);
        const second = mode === "option"
          ? "Flight B"
          : mode === "multi"
          ? plane + "\nHotel?"
          : mode === "mixed"
          ? "Flight B\n" + plane
          : mode === "two choices"
          ? "Flight A\nFlight B\n" + plane
          : mode === "partial"
          ? plane + "\nUnknown?"
          : plane;
        for (const [index, text] of [price, second].entries()) {
          const res = await handle(
            new Request("http://localhost", {
              method: "POST",
              headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
              body: JSON.stringify({
                update_id: group * 30 + 11 + index,
                message: {
                  chat,
                  text,
                  message_id: index ? 102 : 99,
                  date: 1,
                  from: { id: 77, is_bot: false, language_code: locale },
                  ...(index && mode === "thread"
                    ? {
                      reply_to_message: {
                        from: { id: 117, is_bot: true },
                        chat,
                        message_id: 101,
                      },
                    }
                    : {}),
                },
              }),
            }),
          );
          if (
            !res.ok || await worker.dispatchOne() !== "accepted"
          ) throw Error("failed turn " + index);
        }
        if (
          receipts.join() !== "101,102" || options.length !== 2 ||
          /TEST|UTC/.test(sent[0])
        ) {
          throw Error("incorrect clarification or receipt");
        }
        if (mode === "withdrawn" || mode === "alias") {
          if (/TEST|UTC/.test(sent[1])) {
            throw Error("unverified or ambiguous answer");
          }
        } else if (mode === "partial" || mode === "two choices") {
          if (
            !sent[1].startsWith("16:00 UTC+7\n\n") || sent[1].includes("TEST")
          ) throw Error("partial answer");
        } else if (
          sent[1] !==
            (mode === "option"
              ? "200 TEST"
              : mode === "mixed"
              ? "200 TEST\n\n16:00 UTC+7"
              : mode === "multi"
              ? "16:00 UTC+7\n\nHotel TEST"
              : "16:00 UTC+7")
        ) throw Error("wrong topic");
        if (
          intake.join() !==
            (mode === "switch" || mode === "multi"
              ? "117:" + (group * 30 + 12)
              : "")
        ) {
          throw Error("wrong standalone cohort");
        }
      },
    );
  }
}
