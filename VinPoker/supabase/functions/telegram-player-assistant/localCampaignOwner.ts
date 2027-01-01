import { Bot } from "grammy";
import { createOwnerRuntime } from "./ownerRuntime.ts";

// Replay the claim captured inside the rolled-back --campaign transaction.
// Deno runs without network access. Never print the claim or rendered text.
const job = await new Response(Deno.stdin.readable).json();
const club = "92000000-0000-4000-8000-000000000001";
const bot = new Bot("test", {
  botInfo: {
    id: 222,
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
const link = "https://vinpoker.vercel.app/club/admin/daily-digest?club=" +
  club +
  "&date=" + job.day + "&supportRevision=1#support-day";
let body = "";
const steps: string[] = [];
bot.api.config.use((_prev, method, payload) => {
  steps.push(method);
  if (
    method !== "sendMessage" || !("text" in payload) ||
    !("chat_id" in payload) ||
    payload.chat_id !== 81 || !("protect_content" in payload) ||
    !payload.protect_content ||
    !("reply_markup" in payload) || JSON.stringify(payload.reply_markup) !==
      JSON.stringify({
        inline_keyboard: [
          [{ text: "Mở báo cáo CLB", url: link }],
          [{ text: "Đơn bot tạo · 3", url: link.replace("#","&supportGroup=orders#") }],
          [{ text: "Đối chiếu thời gian · 1 phiếu", url: link.replace("#","&supportGroup=work#") }],
          [{ text: "Chiến dịch · Phản hồi 1/1 tài khoản", url: link.replace("#","&supportGroup=campaign#") }],
        ],
      })
  ) {
    throw Error("owner recipient or link");
  }
  body = String(payload.text);
  return Promise.resolve({
    ok: true,
    result: { chat: { type: "private", id: 81 }, message_id: 702 },
  }) as never;
});
const runtime = createOwnerRuntime({
  bot,
  club,
  customerBot: 411,
  enabled: () => true,
  secret: "local",
}, (path, init) => {
  const args = JSON.parse(String(init.body));
  if (args.p_club !== club || args.p_bot !== 222) throw Error("scope");
  if (path === "/rest/v1/rpc/assistant_owner_claim") {
    steps.push("claim");
    return Promise.resolve(Response.json(job));
  }
  if (path === "/rest/v1/rpc/assistant_owner_authorize" && args.p_attempt === job.attempt &&
    args.p_day === job.day && args.p_revision === job.revision && args.p_chat === job.chat && args.p_customer_bot === 411) {
    steps.push("authorize");
    return Promise.resolve(Response.json(true));
  }
  if (
    path !== "/rest/v1/rpc/assistant_owner_finish" ||
    args.p_attempt !== job.attempt || args.p_message !== 702
  ) throw Error("receipt");
  steps.push("finish");
  return Promise.resolve(Response.json(true));
});
if (
  await runtime.dispatch() !== "accepted" ||
  steps.join() !== "claim,authorize,sendMessage,finish"
) {
  throw Error("delivery sequence");
}
const previous = new Date(Date.parse(job.day) - 86400000).toISOString().slice(
  0,
  10,
);
const checks = {
  version: job.day + " · Bản 1",
  closed: "· Đã đóng: 1",
  effort: "Tiết kiệm ước tính · 1 phút · 1 phiếu · 1 mẫu",
  registration: "Lượt đăng ký tạo trong ngày (kể cả hủy): 1 · Người chơi: 1",
  payment: "Trong các lượt tạo trong ngày, thu đủ trước 06:00, chưa trừ hoàn tiền: 0 (0%)",
  botPayment: "Lượt do bot tạo, thu đủ trước 06:00, chưa trừ hoàn tiền: 0/1 lượt (0%)",
  booking: "Bot đặt phòng: 1 đơn · 2 đêm · Đơn xe: 0",
  review: "Đơn cần kiểm tra khi xác nhận: 1",
  food: "F&B · Bot tạo 1 đơn · Đã thu 1 · Đã giao 1 · Đã hủy 0",
  group: "Bài đăng nhóm hoặc kênh · 1",
  direct: "Bot trả lời riêng · 2 tin cho 1 tài khoản Telegram",
  private: "Chiến dịch gửi riêng · 1 tin cho 1 tài khoản VinPoker",
  reaction: "Phản hồi trực tiếp trước 06:00 · 1/1",
  followup: previous + " · 1/1 · 100% · Đang theo dõi",
  cost:
    "Chi phí AI · Đã đối soát 0/1 lượt · Chưa có chi phí xác minh · Đang giữ 0,000350 USD",
  link,
};
for (const [field, expected] of Object.entries(checks)) {
  if (body.split(expected).length !== 2) {
    throw Error("digest mismatch: " + field);
  }
}
if (
  body.length > 4096 ||
  /[\da-f]{8}-[\da-f]{4}-|411:[13]|TEST-GROUP-1|local-test/i.test(body.replace(link, ""))
) {
  throw Error("digest size or private identifier");
}
console.log(
  JSON.stringify({
    day: job.day,
    revision: job.revision,
    checks: Object.keys(checks),
    delivery: "intercepted",
    rpc: "replayed",
    steps,
  }),
);
