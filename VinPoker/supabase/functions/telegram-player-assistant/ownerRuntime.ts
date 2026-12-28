import type { Bot } from "grammy";

// Dedicated internal bot per club. Only webhook may be exposed publicly.
export function createOwnerRuntime(
  { bot, club, secret, enabled, customerBot }: {
    bot: Bot;
    club: string;
    secret: string;
    enabled: () => boolean;
    customerBot: number;
  },
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  const id = bot.botInfo.id;
  if (
    !secret.trim() || !club.trim() || !Number.isSafeInteger(customerBot) ||
    customerBot <= 0 || customerBot === id
  ) throw Error("owner configuration");
  async function rpc(
    op: "claim" | "finish" | "subscribe",
    args: Record<string, unknown> = {},
  ) {
    const response = await request("/rest/v1/rpc/assistant_owner_" + op, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...args, p_club: club, p_bot: id }),
    });
    if (!response.ok) throw Error("owner storage unavailable");
    return response.json();
  }
  return {
    async webhook(req: Request) {
      if (
        req.method !== "POST" ||
        req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret
      ) return new Response(null, { status: 403 });
      if (!enabled()) return new Response(null, { status: 503 });
      const update = await req.json().catch(() => null);
      const m = update?.message;
      if (
        !Number.isSafeInteger(m?.message_id) || m.message_id <= 0 ||
        !Number.isSafeInteger(update?.update_id) ||
        m?.chat?.type !== "private" || !Number.isSafeInteger(m.chat.id) ||
        m.chat.id <= 0 || m.from?.id !== m.chat.id || m.from.is_bot !== false ||
        m.forward_origin || !["/daily_on", "/daily_off"].includes(m.text)
      ) return new Response(null, { status: 204 });
      const on = m.text === "/daily_on";
      try {
        const saved = await rpc("subscribe", {
          p_chat: m.chat.id,
          p_command: m.message_id,
          p_enabled: on,
        });
        const notice = saved === true
          ? (on
            ? "Đã bật báo cáo CSKH hằng ngày. Dùng /daily_off để dừng."
            : "Đã dừng báo cáo qua Telegram.")
          : "Kiểm tra quyền chủ CLB, liên kết Telegram và lịch báo cáo trên web.";
        await bot.api.sendMessage(m.chat.id, notice).catch(() => undefined);
        return new Response(null, { status: 204 });
      } catch {
        return new Response(null, { status: 503 });
      }
    },
    async dispatch() {
      if (!enabled()) return "disabled";
      const job = await rpc("claim");
      if (job === null) return "empty";
      if (
        job.club !== club || job.bot !== id ||
        !Number.isSafeInteger(job.chat) || job.chat <= 0 ||
        typeof job.attempt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(job.day)
      ) throw Error("invalid owner job");
      const count = (n: unknown) =>
        typeof n === "number" && Number.isSafeInteger(n) && n >= 0
          ? String(n)
          : "—";
      const lines = [
        "CSKH · " + String(job.name).replace(/[\r\n]/g, " ").slice(0, 80),
        job.day + " · Bản " + count(job.revision),
        "Tài khoản Telegram tương tác: " + count(job.contacts),
        "Trả lời từ kho tri thức: " + count(job.answers),
        "Khách xác nhận đã giải quyết: " + count(job.resolved) +
        " · Chưa giải quyết: " + count(job.unresolved),
        "Lượt đăng ký tạo trong ngày (kể cả hủy): " + count(job.orders) +
        " · Người chơi: " + count(job.players),
        "Bot tạo: " + count(job.botOrders) + " · Tổng re-entry: " +
        count(job.reentries),
        "Thu đủ trước hoàn tiền: " + count(job.paidOrders),
        "Bot đặt phòng: " + count(job.rooms) + " đơn · " + count(job.nights) +
        " đêm · Chuyến xe: " + count(job.rides),
        "Đơn cần kiểm tra khi xác nhận: " + count(job.bookingReview),
        ...(job.cancellations
          ? [
            "Hủy phòng và xe · Tồn đầu " + count(job.cancellations.opening) +
            " · Mới " + count(job.cancellations.received) + " · Duyệt " +
            count(job.cancellations.approved) + " · Từ chối " +
            count(job.cancellations.declined) + " · Còn chờ " +
            count(job.cancellations.pending),
            "Đã trả vào tồn: " + count(job.cancellations.nights) +
            " đêm phòng · " + count(job.cancellations.rides) + " chỗ xe",
          ]
          : ["Hủy phòng và xe · Chưa có dữ liệu"]),
        "F&B · Bot tạo " + count(job.foodCreated) + " đơn · Đã thu " +
        count(job.foodPaid) + " · Đã giao " + count(job.foodShipped) +
        " · Đã hủy " + count(job.foodCancelled),
        "Một đơn có thể qua nhiều mốc. Không cộng các mốc F&B.",
        "CSAT: " +
        (typeof job.csat === "number" ? job.csat + "/5" : "Chưa có điểm"),
        "Phiếu mở: " + count(job.opened) + " · Đã đóng: " + count(job.closed),
        "Đóng do đổi liên kết: " +
        (job.closedForRelink == null
          ? "Chưa có dữ liệu"
          : count(job.closedForRelink)),
        "Chờ nhận: " + count(job.waiting) + " · Đang xử lý: " +
        count(job.assigned),
        "Tin nhân viên chưa rõ kết quả: " + count(job.uncertain),
        "https://vinpoker.vercel.app/club/admin/daily-digest?club=" +
        encodeURIComponent(club) + "&date=" + job.day,
      ];
      let message = null;
      if (enabled()) {
        try {
          const receipt = await bot.api.sendMessage(
            job.chat,
            lines.join("\n"),
            {
              protect_content: true,
              link_preview_options: { is_disabled: true },
            },
          );
          if (
            receipt.chat.id === job.chat &&
            Number.isSafeInteger(receipt.message_id) && receipt.message_id > 0
          ) message = receipt.message_id;
        } catch { /* Never retry an ambiguous send. */ }
      }
      if (
        await rpc("finish", { p_attempt: job.attempt, p_message: message }) !==
          true
      ) throw Error("unreconciled owner receipt");
      return message === null ? "unknown" : "accepted";
    },
  };
}
