import { Bot } from "grammy";
import { createServerWebhook } from "./serverWebhook.ts";

// Public lookups and mixed requests must never issue booking writes.
const scripts = [
  [
    "vi",
    "Được chụp ảnh không?",
    "Xin phép trước khi chụp.",
    "Giá phòng?",
    "Phòng đôi 900 TEST",
    "Có món chay không?",
    "Có cơm chay.",
    "Đặt hai đêm cho tôi",
    "Ghế của tôi ở đâu?",
  ],
  [
    "en",
    "May I take pictures?",
    "Ask before taking photos.",
    "Room rate?",
    "Double room 900 TEST",
    "Vegetarian options?",
    "Vegetarian rice is available.",
    "Book two nights for me",
    "Where is my seat?",
  ],
  [
    "zh-CN",
    "能拍照吗？",
    "拍照前请先征得同意。",
    "房价多少？",
    "双人房 900 TEST",
    "有素食吗？",
    "有素炒饭。",
    "帮我预订两晚",
    "我的座位在哪？",
  ],
  [
    "ko",
    "사진을 찍어도 되나요?",
    "사진 촬영 전 허락을 받으세요.",
    "객실 가격은?",
    "더블룸 900 TEST",
    "채식 메뉴가 있나요?",
    "채식 볶음밥이 있습니다.",
    "이틀 예약해 주세요",
    "제 좌석은 어디인가요?",
  ],
  [
    "ja",
    "写真を撮れますか？",
    "撮影前に許可を得てください。",
    "宿泊料金は？",
    "ダブルルーム 900 TEST",
    "菜食メニューはありますか？",
    "野菜チャーハンがあります。",
    "二泊予約してください",
    "私の席はどこですか？",
  ],
  [
    "th",
    "ถ่ายรูปได้ไหม",
    "กรุณาขออนุญาตก่อนถ่ายรูป",
    "ห้องพักราคาเท่าไหร่",
    "ห้องคู่ 900 TEST",
    "มีอาหารมังสวิรัติไหม",
    "มีข้าวผัดมังสวิรัติ",
    "จองสองคืนให้หน่อย",
    "ที่นั่งของฉันอยู่ไหน",
  ],
];

for (
  const [group, [locale, policy, rule, room, price, menu, dish, book, seat]]
    of scripts.entries()
) {
  const action = ["Hoàn tiền cho tôi", "Refund my ticket", "给我退款", "환불해 주세요", "返金してください", "ขอคืนเงิน"][group];
  const scenarios: [string, string[], boolean][] = [
    [policy, ["policy"], false],
    [room + "\n" + menu, ["room", "menu"], false],
    [menu + "\n" + policy + "\n" + menu, ["menu", "policy"], false],
    [room + "\n" + book, ["room"], true],
    [seat + "\n" + policy, ["policy"], true],
    [room, [], true],
    [action, [], true],
    [action + "\n" + policy, ["policy"], true],
  ];
  for (const [n, [text, expected, staff]] of scenarios.entries()) {
    const ticket = n < 6 ? "T" + String(group * 30 + n + 25).padStart(3, "0") : "Operator handoff";
    Deno.test(ticket + " " + locale + " public service " + n, async () => {
      const articles = [["policy", policy, rule], ["policy", action, "WRONG"], ["room", room, price], [
        "menu",
        menu,
        dish,
      ]].map(([topic, q, answer]) => ({
        id: q === action ? "command" : topic,
        topic,
        locale,
        clubId: "A",
        version: 1,
        visibility: "public",
        approvedAt: 1,
        validFrom: 1,
        validUntil: 200,
        questions: [q],
        answer,
      }));
      const bot = new Bot("offline", {
        botInfo: {
          id: 111,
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
      let reads = 0;
      const writes: Record<string, unknown>[] = [];
      const handle = createServerWebhook({
        bot,
        clubId: "A",
        secret: "fixture",
        now: () => 100,
      }, (path, init) => {
        if (path.endsWith("assistant_route_inbound")) {
          return Promise.resolve(Response.json(false));
        }
        if (path.endsWith("pending_question")) {
          return Promise.resolve(Response.json(null));
        }
        if (path.endsWith("read_faq")) {
          reads++;
          // Remove the price between selection and enqueue.
          return Promise.resolve(
            Response.json(
              n === 5 && reads === 2
                ? articles.filter((a) => a.id !== "room")
                : articles,
            ),
          );
        }
        if (path !== "/rest/v1/rpc/assistant_queue_reply") {
          throw Error("unexpected action");
        }
        writes.push(JSON.parse(String(init.body)));
        return Promise.resolve(new Response(null, { status: 204 }));
      });
      const response = await handle(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "fixture" },
          body: JSON.stringify({
            update_id: 1,
            message: {
              message_id: 8,
              chat: { id: 77, type: "private" },
              from: { id: 77, is_bot: false, language_code: locale },
              text,
            },
          }),
        }),
      );
      const job = writes[0];
      if (
        // A pure operator request has no public source to re-read.
        !response.ok || reads !== (text === action ? 1 : 2) || writes.length !== 1 ||
        job.p_standalone !== true || job.p_staff !== staff || job.p_locale !== locale ||
        JSON.stringify(job.p_sources) !==
          JSON.stringify(expected.map((id) => ({ id, version: 1 })))
      ) throw Error("public lookup changed scope or attribution");
    });
  }
}
