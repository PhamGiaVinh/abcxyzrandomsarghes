import { Bot } from "grammy";
import { ownerService } from "./ownerService.ts";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated test only");
const bot = new Bot("test", {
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
const club = "92000000-0000-4000-8000-000000000001";
const sent: string[] = [];
bot.api.config.use((_prev, method, payload) => {
  if (
    method !== "sendMessage" || !("text" in payload) ||
    !("chat_id" in payload) || payload.chat_id !== 81
  ) throw Error("bad destination");
  sent.push(String(payload.text));
  return Promise.resolve({
    ok: true,
    result: { chat: { id: 81 }, message_id: 42 },
  }) as never;
});
const build = () =>
  ownerService({
    bot,
    club,
    secret: "local",
    enabled: () => true,
    customerBot: 111,
    origin: "http://127.0.0.1:56484",
    token,
  });
const service = build();
if (await service.tick() !== "empty") throw Error("sent before opt-in");
const response = await service.webhook(
  new Request("http://localhost", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
    body: JSON.stringify({
      update_id: 1,
      message: {
        message_id: 9,
        chat: { type: "private", id: 81 },
        from: { id: 81, is_bot: false },
        text: "/daily_on",
      },
    }),
  }),
);
if (!response.ok) throw Error("subscription");
const outcomes = await Promise.all([service.tick(), build().tick()]);
if (
  outcomes.sort().join() !== "accepted,empty" ||
  await build().tick() !== "empty" || sent.length !== 2 ||
  !sent[1].includes("club=" + club + "&date=") || sent[1].includes("sources")
) throw Error("owner dispatch");
if (Deno.args.includes("--bookings")) {
  const digest = sent[1];
  if (
    !digest.includes("Bản 4") ||
    !digest.includes(
      "Hủy phòng và xe · Tồn đầu 1 · Mới 3 · Duyệt 2 · Từ chối 1 · Còn chờ 1",
    ) ||
    !digest.includes("Đã trả vào tồn: 2 đêm phòng · 1 chỗ xe") ||
    !digest.includes("Đóng do đổi liên kết: 1") ||
    !digest.includes("Bot đặt phòng: 1 đơn · 2 đêm · Chuyến xe: 1") ||
    !digest.includes("Đơn cần kiểm tra khi xác nhận: 1") ||
    !digest.includes("F&B · Bot tạo 3 đơn · Đã thu 2 · Đã giao 1 · Đã hủy 1") ||
    !digest.includes("Bot tạo: 0") ||
    /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i.test(
      digest.replace(club, ""),
    )
  ) throw Error("booking totals or source disclosure");
}
