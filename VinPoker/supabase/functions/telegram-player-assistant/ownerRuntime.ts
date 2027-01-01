import { averageUsd, percentage } from "./ownerMetrics.ts";
import { claimWindow } from "./claimWindow.ts";
import type { Bot } from "grammy";

// Dedicated internal bot per club. Only webhook may be exposed publicly.
export function createOwnerRuntime(
  { bot, club, secret, enabled, shiftsEnabled, customerBot }: {
    bot: Bot;
    club: string;
    secret: string;
    enabled: () => boolean;
    customerBot: number;
    shiftsEnabled?: () => boolean;
  },
  request: (path: string, init: RequestInit) => Promise<Response>,
) {
  const id = bot.botInfo.id;
  if (
    !secret.trim() || !club.trim() || !Number.isSafeInteger(customerBot) ||
    customerBot <= 0 || customerBot === id
  ) throw Error("owner configuration");
  async function rpc(
    op: "claim" | "authorize" | "finish" | "subscribe" | "shifts",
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
      if (!enabled()) return new Response(null, { status: 503 });
      const m = update?.message;
      if (
        !Number.isSafeInteger(m?.message_id) || m.message_id <= 0 ||
        !Number.isSafeInteger(update?.update_id) ||
        m?.chat?.type !== "private" || !Number.isSafeInteger(m.chat.id) ||
        m.chat.id <= 0 || m.from?.id !== m.chat.id || m.from.is_bot !== false ||
        m.forward_origin ||
        !["/daily_on", "/daily_off", "/shifts"].includes(m.text)
      ) return new Response(null, { status: 204 });
      if (m.text === "/shifts") {
        if (!shiftsEnabled?.() || !Number.isSafeInteger(m.date)) {
          return new Response(null, { status: 204 });
        }
        let v;
        try {
          v = await rpc("shifts", {
            p_customer_bot: customerBot,
            p_chat: m.chat.id,
            p_command: m.message_id,
            p_sent: m.date,
          });
        } catch {
          return new Response(null, { status: 503 });
        }
        if (v?.duplicate === true || !enabled() || !shiftsEnabled()) {
          return new Response(null, { status: 204 });
        }
        let reply =
          "Không xác minh được lịch. Kiểm tra liên kết VinPoker và quyền dealer tại CLB.";
        try {
          if (
            v?.club === club && v.bot === id && v.chat === m.chat.id &&
            v.command === m.message_id
          ) {
            reply = shiftText(v);
          }
        } catch { /* never display incomplete data */ }
        await bot.api.sendMessage(m.chat.id, reply, { protect_content: true })
          .catch(() => undefined);
        return new Response(null, { status: 204 });
      }
      if (!Number.isSafeInteger(m.date) || m.date <= 0) return new Response(null, { status: 204 });
      const on = m.text === "/daily_on";
      try {
        const saved = await rpc("subscribe", {
          p_customer_bot: customerBot,
          p_sent: m.date,
          p_chat: m.chat.id,
          p_command: m.message_id,
          p_enabled: on,
        });
        if (!enabled()) return new Response(null, { status: 204 });
        const notice = saved === true
          ? (on
            ? "Đã bật báo cáo CSKH hằng ngày. Dùng /daily_off để dừng."
            : "Đã dừng báo cáo qua Telegram.")
          : "Không áp dụng lệnh. Kiểm tra quyền chủ CLB, liên kết Telegram và lịch báo cáo trên web rồi gửi lệnh mới.";
        await bot.api.sendMessage(m.chat.id, notice).catch(() => undefined);
        return new Response(null, { status: 204 });
      } catch {
        return new Response(null, { status: 503 });
      }
    },
    async dispatch() {
      if (!enabled()) return "disabled";
      const current = claimWindow();
      const job = await rpc("claim");
      if (job === null) return "empty";
      if (
        job.club !== club || job.bot !== id ||
        !Number.isSafeInteger(job.chat) || job.chat <= 0 ||
        typeof job.attempt !== "string" || typeof job.day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(job.day) || job.day < "0001-01-01" ||
        !Number.isFinite(Date.parse(job.day)) ||
        new Date(job.day).toISOString().slice(0, 10) !== job.day ||
        !Number.isSafeInteger(job.revision) || job.revision < 1 || job.revision > 2147483647
      ) throw Error("invalid owner job");
      const count = (n: unknown) =>
        typeof n === "number" && Number.isSafeInteger(n) && n >= 0
          ? String(n)
          : "—";
      const allotment = () => {
        const a = job.roomAllotment;
        if (a?.matched === false) return "Cần đối chiếu";
        if (a?.matched !== true || count(a.capacity) === "—" || count(a.reserved) === "—" ||
          a.reserved > a.capacity) return "—";
        if (!a.capacity) return "Không có quỹ";
        if (a.percent !== Math.round(1000 * a.reserved / a.capacity) / 10) return "—";
        return a.reserved + "/" + a.capacity + " đêm (" + percentage(a.reserved, a.capacity) + ")";
      };
      const withinOrders = (n: number) =>
        Number.isSafeInteger(job.orders) && Number.isSafeInteger(n) &&
        n >= 0 && n <= job.orders;
      const orderSubset = (n: number) => withinOrders(n) ? n : NaN;
      const paid = orderSubset(job.paidOrders);
      const botOrders = orderSubset(job.botOrders);
      // Both counts refer to registrations created on the same business day.
      // The share measures registrations only, independently of F&B receipts.
      const registrationShare = job.orders == null || job.botOrders == null
        ? "Chưa đủ dữ liệu"
        : !withinOrders(job.botOrders) ? "Cần đối soát"
        : job.orders === 0 ? "Không áp dụng"
        : botOrders + "/" + job.orders + " (" + percentage(botOrders, job.orders) + ")";
      // Count original service orders, never parent journeys, room nights or later milestones.
      const orderTotal = (() => {
        const label = "Bot tạo trong ngày (kể cả hủy) · ";
        const parts = [job.botOrders, job.rooms, job.rides, job.foodCreated];
        if (job.orders == null || parts.some(n => n == null)) return { text: label + "Chưa đủ dữ liệu", count: 0 };
        const conflict = { text: label + "Cần đối soát", count: 0 };
        if (!withinOrders(job.botOrders) || parts.some(n => count(n) === "—")) return conflict;
        const sum = parts.reduce((a, b) => a + b, 0);
        if (!Number.isSafeInteger(sum)) return conflict;
        return { text: label + sum + " đơn · Trong đó F&B " + job.foodCreated +
          " · Đăng ký " + botOrders + " · Phòng " + job.rooms + " · Xe " + job.rides, count: sum };
      })();
      const bundles = job.bundles;
      const hasBundles = bundles != null &&
        [bundles.confirmed, bundles.partial, bundles.review, bundles.expired,
          bundles.cancelled, bundles.undated].every((n) => Number.isSafeInteger(n) && n >= 0);
      const queue = queueSummary(job.queue, job.opened, job.closed, job.waiting, job.assigned);
      // Never derive rates, costs or drill-downs from more AI cases than confirmed outcomes.
      const intake = validResolutions(job.verifiedCases, job.resolved)
        ? intakeLines(job.queue, job.verifiedCases, job.opened, queue.today,
          job.contacts === 0 && job.answers === 0)
        : [];
      const feedback = resolutionSummary(
        job.verifiedCases, job.resolved, job.invitationCounts,
        { unresolved: job.unresolved, ratingCount: job.ratingCount, csat: job.csat },
      );
      const [verified, ...survey] = feedback.full.split("\n");
      const lookups = job.privateLookups;
      const lookupCount = lookups?.ticket + lookups?.food + lookups?.journey;
      const lookupLines = lookups && [lookups.ticket, lookups.food, lookups.journey, lookupCount, lookups.accounts]
          .every(n => Number.isSafeInteger(n) && n >= 0) && lookups.accounts > 0 && lookups.accounts <= lookupCount
        ? ["Tra cứu riêng đã ghi nhận · " + lookups.accounts + " tài khoản VinPoker · Vé " + lookups.ticket +
          " · Món " + lookups.food + " · Hành trình " + lookups.journey]
        : [];
      // Lookup accounts identify VinPoker users. The union is deduplicated by Telegram peer.
      const served = job.telegramServed;
      const support = job.supportAccepted;
      const supportFits = (n: number) => count(n) !== "—" && count(job.contacts) !== "—" &&
        n <= job.contacts && (count(job.answers) === "—" || job.answers === 0 || n > 0);
      const reach = (() => {
        const label = "Tài khoản Telegram đã phục vụ · ";
        const conflict = { text: label + "Cần đối soát" };
        if (served == null) {
          if (support == null) return { text: label + "Chưa đủ dữ liệu" };
          if (!supportFits(support)) return conflict;
          return { text: "Telegram đã nhận phản hồi CSKH cho " + support + " tài khoản · Chưa gộp tra cứu riêng",
            button: support > 0 ? { group: "support", text: "CSKH · " + support + " tài khoản" } : undefined };
        }
        if (!lookupLines.length) return conflict;
        const { supportOnly, lookupOnly, both } = served;
        if (![supportOnly, lookupOnly, both].every(n => Number.isSafeInteger(n) && n >= 0)) return conflict;
        const total = supportOnly + lookupOnly + both;
        if (!Number.isSafeInteger(total) || !supportFits(supportOnly + both) ||
          lookupOnly + both === 0 || lookupOnly + both > lookupCount ||
          (support != null && support !== supportOnly + both)) return conflict;
        const totalLine = "Telegram đã nhận phản hồi cho " + total + " tài khoản";
        const split = "Chỉ CSKH " + supportOnly + " · Chỉ tra cứu " + lookupOnly + " · Cả hai " + both;
        return { text: totalLine + " · " + split, totalLine, split,
          button: { group: "served", text: "Đã phục vụ · " + total + " tài khoản Telegram" } };
      })();
      const guests = (() => {
        const g=job.guestReach;
        if (!g || !reach.button) return;
        const {linked,unlinked,replies,receipts}=g;
        const peers=served ? served.supportOnly+served.both : support;
        // A repeat lookup proves no additional account. Each unmatched peer
        // consumes at least one reply that cannot also prove a linked account.
        const lookupAccounts = served ? lookups.accounts : 0;
        const conflict = { text: "Tài khoản VinPoker đã phục vụ · Cần đối soát", button: null };
        if (![linked,unlinked,replies,receipts,linked+unlinked].every(n=>Number.isSafeInteger(n)&&n>=0) ||
          peers>replies || (!peers && replies>0) || unlinked>peers ||
          (count(job.answers)!=="—" && job.answers>replies) ||
          (linked===0 && peers!==unlinked) ||
          (served ? receipts!==lookupCount : receipts!==0 || lookups!=null) ||
          linked<lookupAccounts || linked-lookupAccounts>replies-unlinked) return conflict;
        const scope=served ? "CSKH và tra cứu" : "CSKH";
        return {text:scope+" · "+linked+" tài khoản VinPoker · "+unlinked+" tài khoản Telegram có lượt chưa ghép",
          button:"Tài khoản VinPoker · "+linked};
      })();
      const contribution = foodRevenueLine(job.foodRevenue, job.foodMargins, job.foodSupportCounts);
      // A prior-day booking can belong to today's tournament. Never divide by today's orders.
      const cohort = job.tourCohort;
      const tourLine = () => {
        const { guests, registrations, attended } = cohort;
        const label = "Qua bot · Giải bắt đầu trong ngày · ";
        if (cohort.review || ![guests, registrations, attended].every(n => Number.isSafeInteger(n) && n >= 0) ||
          attended > guests || guests > registrations || (guests === 0 && registrations !== 0)) {
          return label + "Cần đối chiếu trên VinPoker";
        }
        return label + guests + " khách · " + registrations + " đăng ký · " + attended + " khách đã đến";
      };
      const heading = [
        "CSKH · " + clubLabel(job.name),
        job.day + " · Bản " + count(job.revision),
      ];
      const guestLines = guests ? [guests.text] : [];
      const contactDetails = [
        "Tài khoản có tin CSKH xếp hàng: " + count(job.contacts),
        ...lookupLines,
      ];
      const effort = effortSummary(job.effort, job.effortCoverage, job);
      const requests = intake.length ? intake : ["Yêu cầu độc lập qua Telegram: Chưa đủ dữ liệu"];
      const staffStatus = "Chờ nhận: " + count(job.waiting) + " · Đang xử lý: " + count(job.assigned);
      const core = [
        typeof effort === "string" ? effort : effort.text,
        orderTotal.text,
        costLine(job.modelCosts),
      ];
      const seats = seatSummary(job.seatCheck, paid, botOrders, job.orders, job.botSeats);
      const entries = job.botEntries;
      const split = entries && botOrders > 0 && withinOrders(job.reentries) &&
        [entries.initial,entries.repeat,entries.initialPaid,entries.repeatPaid].every(withinOrders) &&
        entries.initial + entries.repeat === botOrders && entries.repeat <= job.reentries &&
        entries.initial <= job.orders - job.reentries && entries.initialPaid <= entries.initial &&
        entries.repeatPaid <= entries.repeat && entries.initialPaid + entries.repeatPaid === seats.botPaid;
      const registrationDetails = [
        "Lượt đăng ký tạo trong ngày (kể cả hủy): " + count(job.orders) +
        " · Người chơi: " + count(orderSubset(job.players)),
        "Bot tạo: " + count(botOrders) + " · Tổng re-entry: " +
        count(orderSubset(job.reentries)) + " · Lần đầu: " +
        (withinOrders(job.reentries) ? count(job.orders - job.reentries) : "—"),
        "Tỷ trọng đăng ký qua bot · " + registrationShare,
        ...(split ? ["Qua bot · Lần đầu " + entries.initial + " (thu đủ " + entries.initialPaid +
          ") · Re-entry " + entries.repeat + " (thu đủ " + entries.repeatPaid + ")"] : []),
        ...(cohort == null ? [] : [tourLine()]),
      ];
      const serviceCounts =
        "Bot đặt phòng: " + count(job.rooms) + " đơn · " + count(job.nights) +
        " đêm · Đơn xe: " + count(job.rides);
      const complaints = complaintLines(job.queue, job.waiting, job.assigned);
      const uncertain = "Tin nhân viên chưa rõ kết quả: " + count(job.uncertain);
      const reminders = reminderDeliveryLine(job.reminderDelivery);
      const delivery = replyDelivery(job.replyDelivery);
      const deliveryAlert = delivery.attention ? [delivery.text] : [];
      const sla = slaCutoffLine(job.slaAtClose, job.waiting, job.assigned);
      const seating = [
        "Đăng ký giải",
        "Trong các lượt tạo trong ngày, thu đủ trước 06:00, chưa trừ hoàn tiền: " + count(paid) +
        (job.orders > 0 && Number.isFinite(paid) ? " (" + percentage(paid, job.orders) + ")" : ""),
        seats.text,
      ];
      const flight = flightReviewLine(job.flightReview);
      const foodStatus = foodLine(job.foodCreated, job.foodPaid, job.foodShipped, job.foodCancelled, job.foodWork);
      const cancellations = cancellationLine(job.cancellations);
      const bookingReview = "Đơn cần kiểm tra khi xác nhận: " + count(job.bookingReview);
      const bundleWork = hasBundles
        ? "Hành trình kết hợp · Đủ " + count(bundles.confirmed) +
          " · Một phần " + count(bundles.partial) + " · Cần kiểm tra " +
          count(bundles.review) + " · Hết hạn " + count(bundles.expired) +
          " · Đã hủy " + count(bundles.cancelled)
        : "Hành trình kết hợp · Chưa có dữ liệu";
      // In long reports, keep measured alerts ahead of missing room placeholders.
      const hasRoomEvidence = job.roomNightsUsed != null || job.roomAllotment != null;
      const roomDetails = [
        "Đêm lưu trú đã xác minh: " + count(job.roomNightsUsed),
        "Quỹ phòng đã đặt: " + allotment(),
      ];
      const {aiOpen,aiReview} = job.queue ?? {};
      const missingOpen = intake.length > 0 && Number.isSafeInteger(aiOpen) && aiOpen >= 0 &&
        aiOpen < job.queue.intakeOpen;
      const clubTotal = !missingOpen && queue.today && Number.isSafeInteger(aiOpen) && aiOpen >= 0 &&
          Number.isSafeInteger(aiReview) && aiReview >= 0 && Number.isSafeInteger(aiOpen + queue.count)
        ? aiOpen + queue.count : null;
      const clubBacklog = missingOpen ? "Tồn toàn CLB lúc 06:00: Cần đối soát" : clubTotal == null ? "" :
        "Tồn toàn CLB lúc 06:00: " + clubTotal + " · AI " + aiOpen + " · Nhân viên " +
        queue.count + " · Cần kiểm tra riêng " + aiReview;
      const rating = ratingSummary(job.csat, job.ratingCount);
      const campaign = campaignSummary(job.privateCampaigns, job.campaignRegistrations, job.orders, job.reentries);
      const outcomes = [
        rating.text,
        campaign.lines.join("\n"),
      ];
      const bookingAlerts = job.bookingReview > 0
        ? [bookingSupportLine(job.bookingSupport, job.bookingReview)] : [];
      const undatedAlerts = hasBundles && bundles.undated > 0
        ? ["Thiếu thời điểm xử lý · " + count(bundles.undated) +
          " hành trình toàn CLB chưa phân bổ theo ngày"] : [];
      const reopen = reopenSummary(job.queue);
      const summary = [
        ...heading, reach.text, ...guestLines, ...contactDetails, ...requests, verified, staffStatus, ...core, ...registrationDetails, contribution.text, serviceCounts,
        "",
        ...survey,
        intake.length || clubTotal != null ? "Tổng yêu cầu toàn CLB: Chưa đủ dữ liệu" :
          "Tổng yêu cầu toàn CLB và số còn ở AI: Chưa đủ dữ liệu",
        "",
        "Phiếu chuyển nhân viên · Mở mới: " + count(job.opened) +
        " · Đã đóng: " + count(job.closed),
        ...(clubBacklog ? [clubBacklog] : []),
        queue.text,
        ...complaints,
        ...(reopen ? [reopen.text] : []),
        ...(Number.isSafeInteger(job.waiting) && job.waiting > 0 ||
            Number.isSafeInteger(job.assigned) && job.assigned > 0
          ? ["Trong báo cáo, chọn Chăm sóc khách hàng → Xem hạn phản hồi hiện tại."]
          : []),
        uncertain,
        ...deliveryAlert,
        sla,
        reminders,
        "",
        ...seating,
        checkinLine(job.entryCheckins),
        flight,
        "",
        "Dịch vụ",
        ...(hasRoomEvidence ? roomDetails : []),
        cancellations, foodStatus.text, bookingReview,
        ...bookingAlerts,
        bundleWork,
        ...undatedAlerts,
        ...outcomes,
      ];
      // Each entry is self-contained so compact messages never separate
      // response rates from the population they describe.
      const unitCosts = intake.length && (job.queue.intakeUsage || job.queue.intakeTotal === 0)
        ? intakeCostLine(job.queue.intakeTotal, job.queue.intakeVerified, job.queue.intakeUsage,
          job.queue.directTurns, job.queue.conversations)
        : undefined;
      const details = [
        ...contribution.paymentDetails,
        telegramReachLines(job.telegramReach).join("\n"),
        usageLine(job.serviceUsage),
        ...(delivery.attention ? [] : [delivery.text]),
        "Phản hồi nhận trong ngày · Đã giải quyết: " + count(job.resolved) +
        " · Chưa giải quyết: " + count(job.unresolved),
        "Trả lời từ kho tri thức: " + count(job.answers),
        "Đóng do đổi liên kết: " +
        (job.closedForRelink == null
          ? "Chưa có dữ liệu"
          : count(job.closedForRelink)),
        returnLines(job.returns).join("\n"),
        ...(!hasRoomEvidence ? [roomDetails.join("\n")] : []),
      ];
      const link = "https://vinpoker.vercel.app/club/admin/daily-digest?club=" +
        encodeURIComponent(club) + "&date=" + job.day +
        "&supportRevision=" + job.revision + "#support-day";
      // Keep each alert with its cohort and cutoff when the daily summary alone exceeds Telegram's limit.
      // In the short version reserve space for the response deadline before optional breakdowns.
      // Preserve financial amounts and operational alerts before per-source order counts.
      const brief = [...heading, reach.totalLine ?? reach.text, ...guestLines, ...requests, verified,
        clubBacklog || staffStatus, ...core, sla, contribution.compact];
      const priority = [
        ...complaints, uncertain, ...deliveryAlert, seats.compact || seats.text, flight,
        cancellations, delivery.attention ? foodStatus.alert : foodStatus.text, bookingReview, ...bookingAlerts, bundleWork, reminders,
        ...undatedAlerts, clubBacklog ? staffStatus : "", queue.text, unitCosts?.compact ?? "",
        feedback.compact, reach.split ? "Tài khoản Telegram · " + reach.split : "", delivery.attention ? foodStatus.details : "", registrationDetails.join("\n"),
        serviceCounts, ...contactDetails, ...outcomes, seats.subset,
      ];
      const report = ownerMessage(summary, details, link, followupLines(job.day, job.privateFollowup), brief, priority, unitCosts);
      const actions = [];
      if (queue.count > 0) actions.push({ text: "Phiếu còn mở · " + queue.count,
        url: link.replace("#support-day","&supportGroup=backlog#support-day") });
      if (seats.count > 0) actions.push({ text: "Chờ ghế · " + seats.count,
        url: link.replace("#support-day","&supportGroup=seat-waiting#support-day") });
      const receipts = [];
      if (seats.review > 0) receipts.push({ text: "Kiểm tra ghế · " + seats.review,
        url: link.replace("#support-day","&supportGroup=seat-review#support-day") });
      if (orderTotal.count > 0) receipts.push({ text: "Đơn bot tạo · " + orderTotal.count,
        url: link.replace("#support-day","&supportGroup=orders#support-day") });
      // Keep AI requests separate from the staff ticket backlog, even when the counts agree.
      const caseRows = [];
      if (intake.length) {
        const { intakeOpen, intakeUnknown, intakeVerified, intakeStaff } = job.queue;
        const button = (group: string, label: string, value: number) => ({
          text: label + " · " + value,
          url: link.replace("#support-day", "&supportGroup=case-" + group + "#support-day"),
        });
        const pending = [], outcomes = [];
        if (intakeOpen) pending.push(button("open", "Phía AI còn mở", intakeOpen));
        if (intakeUnknown) pending.push(button("unknown", "Chưa phân loại", intakeUnknown));
        if (intakeVerified) outcomes.push(button("verified", "AI giải quyết", intakeVerified));
        if (intakeStaff) outcomes.push(button("staff", "Chuyển nhân viên", intakeStaff));
        if (pending.length) caseRows.push(pending);
        if (outcomes.length) caseRows.push(outcomes);
      }
      const entryRow = split ? [[{text:"Đăng ký qua bot · " + botOrders,
        url:link.replace("#support-day","&supportGroup=bot-entries#support-day")}]] : [];
      const seatRows = seats.groups.map(row => row.map(({text,group}) => ({
        text, url: link.replace("#support-day","&supportGroup=seat-" + group + "#support-day"),
      })));
      const food = contribution.groups.map(({text,group}) => ({
        text, url: link.replace("#support-day","&supportGroup=" + group + "#support-day"),
      }));
      const costRow = unitCosts?.cases ? [[{ text: "Chi phí model · " + unitCosts.cases + " yêu cầu",
        url: link.replace("#support-day","&supportGroup=model-costs#support-day") }]] : [];
      const effortRow = typeof effort === "string" ? [] : [[{ text: effort.button,
        url: link.replace("#support-day","&supportGroup=work#support-day") }]];
      const campaignRow = campaign.button ? [[{ text: campaign.button,
        url: link.replace("#support-day","&supportGroup=campaign#support-day") }]] : [];
      const invitationRow = feedback.sent ? [[{ text: "Lời mời đánh giá · " + feedback.sent,
        url: link.replace("#support-day","&supportGroup=invitations#support-day") }]] : [];
      const ratingRow = rating.button ? [[{ text: rating.button,
        url: link.replace("#support-day","&supportGroup=ratings#support-day") }]] : [];
      const lookupRow = lookupLines.length ? [[{ text: "Tra cứu riêng · " + lookupCount + " lượt",
        url: link.replace("#support-day","&supportGroup=lookups#support-day") }]] : [];
      const reachRow = "button" in reach && reach.button ? [[{ text: reach.button.text,
        url: link.replace("#support-day","&supportGroup=" + reach.button.group + "#support-day") }]] : [];
      let message = null;
      if (enabled() && current()) {
        try {
          const authorized = await rpc("authorize", {
            p_attempt: job.attempt, p_customer_bot: customerBot, p_chat: job.chat,
            p_day: job.day, p_revision: job.revision,
          });
          if (authorized !== true || !current() || !enabled()) throw Error("owner delivery stopped");
          const receipt = await bot.api.sendMessage(
            job.chat,
            report,
            {
              protect_content: true,
              link_preview_options: { is_disabled: true },
              reply_markup: {
                inline_keyboard: [[{ text: "Mở báo cáo CLB", url: link }], ...(actions.length ? [actions] : []),
                  ...(clubTotal ? [[{text:"Tồn toàn CLB · " + clubTotal,
                    url:link.replace("#support-day","&supportGroup=club-open#support-day")}]] : []),
                  ...(clubTotal != null && aiReview ? [[{text:"Cần kiểm tra riêng · " + aiReview,
                    url:link.replace("#support-day","&supportGroup=club-review#support-day")}]] : []),
                  ...(receipts.length ? [receipts] : []), ...caseRows, ...(guests?.button ? [[{text:guests.button,
                    url:link.replace("#support-day","&supportGroup=guests#support-day")}]] : []), ...reachRow, ...lookupRow, ...effortRow, ...costRow, ...(food.length ? [food] : []), ...seatRows, ...entryRow, ...ratingRow, ...invitationRow, ...campaignRow,
                  ...(reopen?.button ? [[{ text: reopen.button,
                    url: link.replace("#support-day","&supportGroup=reopen-7#support-day") }]] : [])],
              },
            },
          );
          if (
            receipt.chat.type === "private" && receipt.chat.id === job.chat &&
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

function shiftText(
  v: {
    zone: string;
    from: string;
    through: string;
    shifts: { start: string; end: string; state: string }[];
  },
) {
  const states = new Map([
    ["published", "Đã công bố"],
    ["confirmed", "Đã xác nhận"],
    ["checked_in", "Đã vào ca"],
    ["closed", "Đã kết ca"],
  ]);
  if (
    !v.zone ||
    ![v.from, v.through].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) ||
    !Array.isArray(v.shifts)
  ) throw Error();
  const fmt = new Intl.DateTimeFormat("vi-VN", {
    timeZone: v.zone,
    timeZoneName: "longOffset",
    year: "numeric",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const lines = [
    "Lịch dealer · " + v.from + " – " + v.through + " · " + v.zone,
  ];
  for (const s of v.shifts) {
    const state = states.get(s.state);
    // Both endpoints must identify an instant, even when local clocks repeat.
    if (!state || ![s.start, s.end].every(value => typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) ||
      !(Date.parse(s.end) > Date.parse(s.start))) throw Error();
    lines.push(
      fmt.format(new Date(s.start)) + " → " + fmt.format(new Date(s.end)) +
        " · " + state,
    );
  }
  if (!v.shifts.length) lines.push("Chưa có ca đã công bố trong khoảng này.");
  const text = lines.join("\n");
  return text.length <= 3900
    ? text
    : "Lịch có nhiều ca. Mở VinPoker để xem đầy đủ.";
}

export function reachLines(
  reach?: Record<string, number>,
  campaign?: Record<string, number>,
) {
  return [...telegramReachLines(reach), ...campaignSummary(campaign).lines];
}

function telegramReachLines(reach?: Record<string, number>) {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const lines: string[] = [];
  if (
    reach &&
    [reach.privatePeers, reach.privateReplies, reach.channelPosts].every(
      valid,
    ) &&
    reach.privatePeers <= reach.privateReplies &&
    !!reach.privatePeers === !!reach.privateReplies
  ) {
    lines.push(
      "Bot trả lời riêng · " + reach.privateReplies + " tin cho " +
        reach.privatePeers + " tài khoản Telegram",
      "Bài đăng nhóm hoặc kênh · " + reach.channelPosts,
    );
  } else lines.push("Tin riêng và bài đăng · Chưa có dữ liệu");
  return lines;
}

function campaignSummary(campaign?: Record<string, number>, matched?: Record<string, number>,
  orders = NaN, reentries = NaN) {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const lines: string[] = [];
  let button: string | undefined;
  if (
    campaign &&
    [campaign.accepted, campaign.accounts, campaign.responded].every(valid) &&
    campaign.responded <= campaign.accounts &&
    campaign.accounts <= campaign.accepted &&
    !!campaign.accepted === !!campaign.accounts
  ) {
    lines.push(
      "Chiến dịch gửi riêng · " + campaign.accepted + " tin cho " +
        campaign.accounts + " tài khoản VinPoker",
    );
    if (campaign.accounts) {
      button = "Chiến dịch · Phản hồi " + campaign.responded + "/" + campaign.accounts + " tài khoản";
      lines.push(
        "Phản hồi trực tiếp trước 06:00 · " + campaign.responded + "/" +
          campaign.accounts + " · " +
          percentage(campaign.responded, campaign.accounts),
      );
      if (matched && campaign.responded > 0 &&
        [orders,reentries,matched.accounts,matched.orders,matched.reentries].every(valid) &&
        matched.accounts <= campaign.responded && matched.accounts <= matched.orders &&
        !!matched.accounts === !!matched.orders && matched.orders <= orders &&
        matched.reentries <= Math.min(matched.orders,reentries) &&
        matched.orders - matched.reentries <= orders - reentries) {
        lines.push("Đăng ký sau phản hồi trong ngày gửi · " + matched.accounts + "/" + campaign.responded +
          " tài khoản · " + percentage(matched.accounts, campaign.responded) +
          " · " + matched.orders + " lượt, gồm " + matched.reentries + " đăng ký lại");
      }
    }
  } else lines.push("Chiến dịch gửi riêng · Chưa có dữ liệu");
  return { lines, button };
}

export function returnLines(
  groups?: Record<string, { eligible: number; returned: number }>,
) {
  return [
    "Khách quay lại · Tính theo dịch vụ đã xác minh. Xem phạm vi từng bản trên web.",
    ...["7", "30", "90"].map((key) => {
      const prefix = key + " ngày · ";
      const row = groups?.[key];
      if (
        !row || !Number.isSafeInteger(row.eligible) ||
        !Number.isSafeInteger(row.returned) || row.returned < 0 ||
        row.returned > row.eligible
      ) return prefix + "Chưa có dữ liệu";
      if (!row.eligible) return prefix + "Chưa có khách đủ kỳ";
      return prefix + row.returned + "/" + row.eligible + " khách · " +
        percentage(row.returned, row.eligible);
    }),
  ];
}

function slaCutoffLine(
  rows: Record<string, {late:number; within:number; unrated:number; replied:number}> | undefined,
  waiting: number,
  assigned: number,
) {
  const label = "Hạn phản hồi lúc 06:00 · ";
  const missing = label + "Chưa đủ dữ liệu";
  const names: Record<string, string> = {
    support: "CSKH", floor: "Điều hành sảnh", cashier: "Thu ngân",
    service: "Dịch vụ", security: "An ninh", tracker: "Theo dõi giải",
  };
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!rows || typeof rows !== "object" || Array.isArray(rows) ||
    ![waiting, assigned, waiting + assigned].every(valid)) return missing;
  let pending = 0, overdue = 0, unknown = 0, answered = 0;
  const alerts: string[] = [];
  for (const [dept, row] of Object.entries(rows)) {
    if (!Object.hasOwn(names, dept) || !row ||
      ![row.late, row.within, row.unrated, row.replied].every(valid)) return missing;
    pending += row.late + row.within + row.unrated;
    overdue += row.late;
    unknown += row.unrated;
    answered += row.replied;
    if (row.late) alerts.push(names[dept] + " " + row.late);
  }
  if (pending + answered !== waiting + assigned) return missing;
  return label + [pending + " chờ phản hồi đầu", overdue + " quá hạn", unknown + " chưa có hạn", ...alerts].join(" · ");
}

function reminderDeliveryLine(row?: Record<string, number>) {
  const label = "Lời nhắc lịch giải · ";
  if (!row || ![row.accepted, row.suppressed, row.unknown, row.pending]
    .every((n) => Number.isSafeInteger(n) && n >= 0)) return label + "Chưa đủ dữ liệu";
  return label + "Telegram nhận " + row.accepted + " · Chặn " + row.suppressed +
    " · Chưa rõ " + row.unknown + " · Đang xử lý lúc 06:00 " + row.pending;
}

export function replyDeliveryLine(row?: Parameters<typeof replyDelivery>[0]) {
  return replyDelivery(row).text;
}

function replyDelivery(
  row?: {
    queued: number;
    pending: number;
    unknown: number;
    suppressed: number;
    total: number;
  },
) {
  const label = "Tin bot trong ngày lúc 06:00 · ";
  if (
    !row ||
    ![row.queued, row.pending, row.unknown, row.suppressed, row.total].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    row.queued + row.pending + row.unknown + row.suppressed !== row.total
  ) return { text: label + "Chưa có dữ liệu", attention: false };
  return {
    attention: row.queued + row.pending + row.unknown > 0,
    text: label + "Chờ gửi " + row.queued + " · Chờ biên nhận " + row.pending +
      " · Chưa rõ kết quả " + row.unknown + " · Đã chặn " + row.suppressed,
  };
}

export function ratingLine(score: unknown, samples: unknown) {
  return ratingSummary(score, samples).text;
}

function ratingSummary(score: unknown, samples: unknown): { text: string; button?: string } {
  if (samples === 0 && score === null) return { text: "CSAT · Chưa có đánh giá" };
  const missing = { text: "CSAT · Chưa đủ dữ liệu" };
  if (
    typeof samples !== "number" || !Number.isSafeInteger(samples) ||
    samples < 1 ||
    typeof score !== "number" || !Number.isFinite(score) || score < 1 ||
    score > 5
  ) return missing;
  // The server rounds the mean of whole-star ratings to two decimals.
  // Below 100 ratings at most one integer total can produce the reported mean.
  const cents = Math.round(score * 100);
  if (cents / 100 !== score || (samples < 100 &&
    Math.round(100 * Math.round(cents * samples / 100) / samples) !== cents)) {
    return missing;
  }
  const button = "CSAT · " + score.toLocaleString("vi-VN") + "/5 · " + samples + " lượt";
  return { button, text: button + " đánh giá theo ngày chấm" };
}

function intakeCostLine(total: number, verified: number, usage?: {
  cases: number; verified: number; without: number; pending: number;
  verifiedPending: number; micros: string | null; verifiedMicros: string | null;
}, linked?: {
  turns: number; threads: number; pending: number; micros: string | null;
  usage?: { without: number; unknown: number; verifiedPending: number; verifiedMicros: string | null };
}, conversations?: { count: number; turns: number }) {
  if (!total) return { full: "Chi phí câu hỏi mở đầu · Không áp dụng", compact: "", cases: 0 };
  const missing = { full: "Chi phí câu hỏi mở đầu · Chưa đủ dữ liệu", compact: "", cases: 0 };
  if (!usage || usage.cases !== total || usage.verified !== verified) return missing;
  const { without, pending, verifiedPending, micros, verifiedMicros } = usage;
  const amount = (value: string | null, available: boolean) => available
    ? typeof value === "string" && /^(0|[1-9][0-9]{0,31})$/.test(value)
    : value === null;
  if (
    ![without, pending, verifiedPending].every(n => Number.isSafeInteger(n) && n >= 0) ||
    without + pending > total || verifiedPending > Math.min(verified, pending) ||
    pending - verifiedPending > total - verified ||
    !amount(micros, pending === 0) || !amount(verifiedMicros, verified > 0 && !verifiedPending) ||
    // Stopped and unreserved requests have zero cost. A settled model call can also be free.
    (without + pending === total && [micros, verifiedMicros].some(v => v !== null && v !== "0")) ||
    (micros !== null && verifiedMicros !== null && BigInt(verifiedMicros) > BigInt(micros)) ||
    (verified === total && micros !== verifiedMicros)
  ) return missing;
  const mean = (value: string | null, count: number, unit = " USD") => {
    if (!count) return "Không áp dụng";
    if (value === null) return "Chờ đối soát";
    return averageUsd(BigInt(value), count, unit);
  };
  const extra: string[] = [];
  let chatCost = linked === undefined ? micros : undefined;
  // Opening-only receipts cannot establish rates including follow-ups.
  let verifiedCost = linked === undefined ? verifiedMicros : undefined;
  let noModel = linked === undefined ? (pending ? "Chờ đối soát" : percentage(without, total)) : undefined;
  let compact = "";
  if (linked && [linked.turns, linked.threads, linked.pending].every(n => Number.isSafeInteger(n) && n >= 0) &&
    linked.threads > 0 && linked.threads <= Math.min(total, linked.turns) && linked.pending <= linked.turns &&
    amount(linked.micros, linked.pending === 0)) {
    const combined = micros === null || linked.micros === null
      ? null : String(BigInt(micros) + BigInt(linked.micros));
    chatCost = combined;
    extra.push("Tính cả " + linked.turns + " lượt hỏi tiếp cùng nguồn của " + linked.threads +
      " yêu cầu · Bình quân trên " + total + " yêu cầu: " + mean(combined, total));
    const all = linked.usage;
    if (all && [all.without, all.unknown, all.verifiedPending].every(n => Number.isSafeInteger(n) && n >= 0) &&
        all.without <= without && without - all.without <= linked.threads &&
        all.without + all.unknown <= without + pending &&
        all.unknown <= pending + linked.pending &&
        pending + without - all.without - all.unknown <= linked.turns - linked.pending &&
        all.verifiedPending - verifiedPending <= linked.threads &&
        all.verifiedPending >= verifiedPending && all.verifiedPending <= Math.min(verified, verifiedPending + linked.pending) &&
        amount(all.verifiedMicros, verified > 0 && !all.verifiedPending) &&
        (all.verifiedMicros === null || (verifiedMicros !== null &&
          BigInt(all.verifiedMicros) >= BigInt(verifiedMicros) &&
          (linked.micros === null || BigInt(all.verifiedMicros) <= BigInt(verifiedMicros) + BigInt(linked.micros)))) &&
        (verified !== total || all.verifiedMicros === combined) &&
        (all.without + all.unknown < total ||
          [micros, linked.micros, all.verifiedMicros].every(v => v === null || v === "0"))) {
      verifiedCost = all.verifiedMicros;
      noModel = all.unknown ? "Chờ đối soát" : percentage(all.without, total);
      const avg = mean(all.verifiedMicros, verified);
      const share = all.unknown ? "Chờ đối soát" : all.without + "/" + total + " (" + percentage(all.without, total) + ")";
      extra.push("Gồm hỏi tiếp · AI giải quyết có xác nhận (" + verified + "): " +
        avg + (avg.endsWith(" USD") ? "/yêu cầu" : "") + " · Không gọi model: " + share);
    } else if (all !== undefined) {
      extra.push("Gồm hỏi tiếp · Cần đối soát tỷ lệ gọi model và chi phí nhóm AI giải quyết.");
    }
  }
  if (conversations && Number.isSafeInteger(conversations.count) &&
      conversations.count > 0 && conversations.count <= total &&
      conversations.turns === (linked?.turns ?? 0) && chatCost !== undefined) {
    extra.push("Bình quân trên " + conversations.count + " hội thoại Telegram có yêu cầu trong ngày: " +
      mean(chatCost, conversations.count));
    if (verifiedCost !== undefined && noModel !== undefined) {
      const rate = (cost: string | null, count: number) => mean(cost, count, "");
      compact = "Model Telegram" + (linked ? " gồm hỏi tiếp" : "") + " · USD bình quân · Hội thoại " +
        rate(chatCost, conversations.count) + " · Yêu cầu " + rate(chatCost, total) +
        " · AI giải quyết có xác nhận " + rate(verifiedCost, verified) + " · Không gọi model " + noModel;
    }
  }
  const full = [
    "Câu hỏi mở đầu · Không ghi nhận gọi model: " + without + "/" + total +
      " (" + percentage(without, total) + ")" + (pending ? " · Chưa rõ: " + pending + "/" + total : ""),
    "Mỗi yêu cầu: " + mean(micros, total) +
      " · Mỗi yêu cầu AI đã xác nhận: " + mean(verifiedMicros, verified),
    ...extra,
  ].join("\n");
  return { full, compact, cases: total };
}

export function costLine(
  row?: { calls: number; settled: number; actual: string | null; held: string },
) {
  const label = "Chi phí AI · ";
  const valid = (v: unknown) =>
    typeof v === "string" && /^(0|[1-9][0-9]{0,31})$/.test(v);
  if (
    !row || !Number.isSafeInteger(row.calls) ||
    !Number.isSafeInteger(row.settled) || row.settled < 0 ||
    row.calls < row.settled || !valid(row.held) ||
    (row.held === "0") !== (row.calls === row.settled) ||
    (row.settled === 0 ? row.actual !== null : !valid(row.actual))
  ) return label + "Chưa có dữ liệu xác minh";
  if (!row.calls) return label + "Chưa ghi nhận lượt gọi";
  const usd = (value: string) => {
    const digits = value.padStart(7, "0");
    return digits.slice(0, -6) + "," + digits.slice(-6) + " USD";
  };
  return label + "Đã đối soát " + row.settled + "/" + row.calls + " lượt · " +
    (row.actual === null ? "Chưa có chi phí xác minh" : usd(row.actual)) +
    (row.held === "0" ? "" : " · Đang giữ " + usd(row.held));
}

type FoodAmounts = {
  sales: number; reversals: number; priorPeriodReversals: number;
  orders?: { paid: number; cancelled: number; prior: number };
};
type FoodMargin = { cost: number; difference: number };
function foodRevenueLine(revenue?: {
  bot: number; assisted: number; breakdown?: { bot: FoodAmounts; assisted: FoodAmounts };
}, margins?: { bot: FoodMargin; assisted: FoodMargin },
  counts?: { comp: number; below: number; total: number }) {
  const plain = (text: string) => ({ text, compact: text, paymentDetails: [] as string[], groups: [] as { text: string; group: string }[] });
  const missing = plain("Đóng góp tài chính · Chưa có số đối soát trong bản tin");
  if (!revenue || !Number.isSafeInteger(revenue.bot) || !Number.isSafeInteger(revenue.assisted)) return missing;
  const money = (v: number) => (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("vi-VN") + " ₫";
  const { bot, assisted, breakdown } = revenue;
  if (breakdown === undefined) {
    return plain("Doanh thu F&B sau giảm trừ do hủy · Bot tạo " + money(bot) +
      " · Nhân viên tạo có AI hỗ trợ " + money(assisted));
  }
  const matches = (row: FoodAmounts, net: number) => {
    if (!row) return false;
    const { sales, reversals, priorPeriodReversals: prior } = row;
    if (row.orders !== undefined) {
      if (!row.orders) return false;
      const { paid, cancelled, prior: earlier } = row.orders;
      const sameDay = cancelled - earlier;
      // Zero-value orders are valid. Positive amounts always need source orders.
      if (![paid,cancelled,earlier].every(n => Number.isSafeInteger(n) && n >= 0) ||
        !Number.isSafeInteger(paid + earlier) || sameDay < 0 || sameDay > paid || (!paid && sales) || (!earlier && prior) ||
        (!sameDay && reversals !== prior) || (sameDay === paid && reversals - prior !== sales)) return false;
    }
    return [sales, reversals, prior].every(n => Number.isSafeInteger(n) && n >= 0) &&
      prior <= reversals && reversals - prior <= sales && sales - reversals === net;
  };
  if (!breakdown || !matches(breakdown.bot, bot) || !matches(breakdown.assisted, assisted)) return missing;
  if ((breakdown.bot.orders === undefined) !== (breakdown.assisted.orders === undefined)) return missing;
  // A same-day cancellation already has a paid receipt in this window.
  const groups = [
    { row: breakdown.bot, group: "food-bot", label: "F&B bot" },
    { row: breakdown.assisted, group: "food-staff", label: "F&B hỗ trợ" },
  ].flatMap(({row: {orders}, group, label}) => {
    const count = orders ? orders.paid + orders.prior : 0;
    return count ? [{ group, text: label + " · " + count + " đơn" }] : [];
  });
  const line = (row: FoodAmounts, net: number, compact: boolean) => {
    const amount = (value: number, orders?: number) =>
      (compact || orders === undefined ? "" : orders + " đơn ") + money(value);
    return " · Thu " + amount(row.sales, row.orders?.paid) + " · Hủy " + amount(row.reversals, row.orders?.cancelled) +
    " · Trong đó thu kỳ trước " + amount(row.priorPeriodReversals, row.orders?.prior) + " · Còn " + money(net);
  };
  // Paid and cancelled refer to the ledger window, independent of when an order was created.
  const paymentDetails: string[] = [];
  for (const [label, row] of [["Bot tạo", breakdown.bot], ["Nhân viên tạo có AI hỗ trợ", breakdown.assisted]] as const) {
    if (!row.orders?.cancelled) continue;
    if (!row.orders.paid) {
      paymentDetails.push(label + " · Chỉ hủy đơn thu kỳ trước");
      continue;
    }
    const sameDay = row.orders.cancelled - row.orders.prior;
    const reversed = row.reversals - row.priorPeriodReversals;
    paymentDetails.push(label + " · Thu trong ngày chưa hủy " + (row.orders.paid - sameDay) +
      " đơn " + money(row.sales - reversed) + " · Hủy cùng ngày " + sameDay + " đơn " + money(reversed));
  }
  const verified = (row: FoodMargin, net: number, orders: FoodAmounts["orders"]) => {
    if (!row || !Number.isSafeInteger(row.cost) || !Number.isSafeInteger(row.difference)) return false;
    // Returned inventory cannot exceed its cost. Only an earlier payment can
    // reverse more cost than today's sales incurred, even on a zero-price order.
    if (orders && ((!orders.prior && row.cost < 0) || (!orders.paid && row.cost > 0))) return false;
    return BigInt(net) - BigInt(row.cost) === BigInt(row.difference);
  };
  const marginLine = (row: FoodMargin) =>
    " · Giá vốn sau hoàn " + money(row.cost) + " · Chênh lệch " + money(row.difference);
  const matched = margins && verified(margins.bot, bot, breakdown.bot.orders) &&
    verified(margins.assisted, assisted, breakdown.assisted.orders);
  // These are club-wide paid or cancelled orders, independent of AI attribution.
  const support = matched && counts && [counts.comp, counts.below, counts.total].every(n=>Number.isSafeInteger(n) && n>=0)
    && counts.comp + counts.below === counts.total
    ? "\nF&B toàn CLB trong ngày · Đơn tặng " + counts.comp + " · Đơn bán dưới giá vốn " + counts.below +
      " (thu hoặc hủy). Không phân bổ vào giải."
    : "";
  const costs = matched
    ? "\nBot tạo" + marginLine(margins.bot) + "\nNhân viên tạo có AI hỗ trợ" + marginLine(margins.assisted) +
      "\nChưa trừ chi phí AI và vận hành"
    : "\nChưa đối chiếu được giá vốn F&B";
  const render = (compact: boolean) => "Doanh thu F&B theo nguồn tạo đơn\nBot tạo" + line(breakdown.bot, bot, compact) +
    "\nNhân viên tạo có AI hỗ trợ" + line(breakdown.assisted, assisted, compact) +
    (breakdown.bot.reversals || breakdown.assisted.reversals ? "\nHủy đơn chưa xác nhận đã hoàn tiền" : "") + costs + support;
  // Keep source labels and cutoff together if Telegram requires a shorter digest.
  return { text: render(false), compact: render(true), groups,
    paymentDetails: paymentDetails.length
      ? [["F&B · Đối chiếu đơn thu trong ngày lúc 06:00", ...paymentDetails].join("\n")] : [] };
}

function effortDuration(total: number) {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [
    hours ? hours.toLocaleString("vi-VN") + " giờ" : "",
    minutes ? minutes + " phút" : "",
    seconds || !total ? seconds.toLocaleString("vi-VN") + " giây" : "",
  ].filter(Boolean).join(" ");
}

export function effortLine(...args: Parameters<typeof effortSummary>) {
  const result = effortSummary(...args);
  return typeof result === "string" ? result : result.text;
}

function effortSummary(
  row?: { cases: number; samples: number; savedSeconds: number | null; followups?: number;
    seconds?: { manual: number; handling: number; rework: number };
    bySource?: { ai: number; staff: number } },
  coverage?: { cases: number; measured: number; missingTime: number; missingSample: number },
  cohort?: { closed: number; closedForRelink?: number; verifiedCases?: number; resolved: number },
) {
  const label = "Tiết kiệm ước tính · ";
  const cases = row?.cases ?? coverage?.cases;
  let breakdown = "";
  if (cohort && cases !== undefined) {
    const { closed, closedForRelink: relink, verifiedCases: ai, resolved } = cohort;
    // Older claims supply only the measured total. Never infer the split from feedback.
    if (relink === undefined && ai === undefined) {
      breakdown = "\nChưa có dữ liệu tách phiếu AI và nhân viên.";
    } else {
      if (relink == null || ai == null ||
        ![closed, relink, ai, resolved, cases].every(n => Number.isSafeInteger(n) && n >= 0) ||
        relink > closed || ai > resolved || cases !== closed - relink + ai) {
        return label + "Cần đối soát số phiếu";
      }
      breakdown = "\nTrong " + cases + " phiếu đủ điều kiện: AI " + ai +
        " · Nhân viên " + (closed - relink);
    }
  }
  if (row?.followups !== undefined) {
    const staff = cohort?.closedForRelink === undefined ? row.cases : cohort.closed - cohort.closedForRelink;
    if (!Number.isSafeInteger(row.followups) || row.followups < 0 || row.followups > staff) {
      return label + "Cần đối soát số phiếu";
    }
    if (row.followups) breakdown += "\n" + row.followups + " phiếu tiếp nối chỉ trừ giờ xử lý và sửa lại";
  }
  if (coverage !== undefined) {
    const unknown = label + "Chưa đủ dữ liệu";
    if (!coverage || row != null) return unknown;
    const { cases, measured, missingTime, missingSample } = coverage;
    if (![cases, measured, missingTime, missingSample].every(n => Number.isSafeInteger(n) && n >= 0)
      || cases !== measured + missingTime + missingSample) return unknown;
    if (!cases) return label + "Không có phiếu đủ điều kiện";
    if (measured === cases) return unknown;
    return { button: "Thiếu số đo · " + (cases - measured) + "/" + cases + " phiếu", text: [
      unknown, "Đã đo " + measured + "/" + cases + " phiếu",
      missingTime ? "Thiếu thời gian xử lý và sửa lại: " + missingTime : "",
      missingSample ? "Thiếu mẫu thủ công: " + missingSample : "",
    ].filter(Boolean).join(" · ") + breakdown };
  }
  if (
    !row || !Number.isSafeInteger(row.cases) || row.cases < 1 ||
    !Number.isSafeInteger(row.samples) || row.samples < 1 ||
    typeof row.savedSeconds !== "number" ||
    !Number.isSafeInteger(2 * row.savedSeconds)
  ) return label + "Chưa đủ dữ liệu";
  const original = row.cases - (row.followups ?? 0);
  const conflict = label + "Cần đối soát thời gian";
  // Durations use whole seconds. A half-second median needs an even-sized
  // group. Distinct samples may span several groups for a multi-case day.
  // With two distinct samples, either both are singletons or every
  // credited case shares one median. Follow-ups only debit whole seconds.
  const fractional = !Number.isInteger(row.savedSeconds);
  if (fractional && (row.samples === 1 || (row.cases === 1 && row.samples % 2 === 1) ||
    (row.samples === 2 && original % 2 === 0))) return conflict;
  if (!original && (row.savedSeconds > 0 || !Number.isInteger(row.savedSeconds))) return conflict;
  if (row.seconds !== undefined) {
    if (!row.seconds) return conflict;
    const { manual, handling, rework } = row.seconds;
    if (typeof manual !== "number" || !Number.isSafeInteger(2 * manual) ||
      (original ? manual < original : manual !== 0) ||
      ![handling, rework].every(n => Number.isSafeInteger(n) && n >= 0) ||
      manual - handling - rework !== row.savedSeconds) return conflict;
    if (original && row.samples === 1 && manual % original !== 0) return conflict;
    if (fractional && row.samples === 2 && (2 * manual) % original !== 0) return conflict;
    breakdown += "\nThủ công ước tính " + effortDuration(manual) + " · Xử lý " +
      effortDuration(handling) + " · Sửa lại " + effortDuration(rework);
  }
  if (row.bySource !== undefined) {
    const aiCases = cohort?.verifiedCases;
    if (!row.bySource || !row.seconds || aiCases == null || cohort?.closedForRelink == null) return conflict;
    const { ai, staff } = row.bySource;
    const { manual, handling, rework } = row.seconds;
    const staffCases = row.cases - aiCases;
    if (![ai, staff].every(n => typeof n === "number" && Number.isSafeInteger(2*n) &&
        n <= manual && n >= -handling-rework) || ai + staff !== row.savedSeconds ||
      (!aiCases && ai !== 0) || (!staffCases && staff !== 0) ||
      (staffCases === (row.followups ?? 0) && (staff > 0 || !Number.isInteger(staff)))) return conflict;
    const net = (value: number) => (value < 0 ? "tốn thêm " : value > 0 ? "tiết kiệm " : "") +
      effortDuration(Math.abs(value));
    if (aiCases && staffCases) breakdown += "\nPhiếu AI " + net(ai) + " · Phiếu nhân viên " + net(staff);
  }
  const duration = effortDuration(Math.abs(row.savedSeconds));
  return { button: "Đối chiếu thời gian · " + row.cases + " phiếu",
    text: (row.savedSeconds < 0 ? "Tốn thêm ước tính · " : label) +
    duration + " · " +
    row.cases + " phiếu · " + row.samples +
    " mẫu trong 30 ngày trước ngày báo cáo" + breakdown +
    (row.seconds ? "\nTheo trung vị cùng loại, ngôn ngữ và độ khó." :
      "\nSo với trung vị xử lý thủ công cùng loại, ngôn ngữ và độ khó, đã trừ thời gian xử lý và sửa sai.") };
}

export function usageLine(
  row?: { accounts: number; rooms: number; rides: number; rideSlots?: number; roomAccounts?: number; rideAccounts?: number; bothServices?: number },
) {
  const label = "Đã sử dụng trong ngày · ";
  if (
    !row ||
    ![row.accounts, row.rooms, row.rides].every((n) =>
      Number.isSafeInteger(n) && n >= 0
    ) ||
    row.accounts > row.rooms + row.rides ||
    Boolean(row.accounts) !== Boolean(row.rooms + row.rides)
  ) return label + "Chưa có dữ liệu phòng và xe";
  const total = label + row.accounts + " tài khoản · " + row.rooms +
    " đơn nhận phòng · " + row.rides + " đơn lên xe";
  const { roomAccounts, rideAccounts, bothServices } = row;
  if (roomAccounts == null || rideAccounts == null ||
    !Number.isSafeInteger(roomAccounts) || !Number.isSafeInteger(rideAccounts) ||
    roomAccounts < 0 || rideAccounts < 0 ||
    roomAccounts > Math.min(row.rooms, row.accounts) || rideAccounts > Math.min(row.rides, row.accounts) ||
    Boolean(roomAccounts) !== Boolean(row.rooms) || Boolean(rideAccounts) !== Boolean(row.rides) ||
    bothServices == null || !Number.isSafeInteger(bothServices) || bothServices < 0 ||
    bothServices !== roomAccounts + rideAccounts - row.accounts) return total;
  return total + "\nTài khoản nhận phòng: " + roomAccounts + " · Lên xe: " + rideAccounts +
    " · Dùng cả hai: " + bothServices +
    (row.rideSlots != null && Number.isSafeInteger(row.rideSlots) && row.rideSlots > 0 && row.rideSlots <= row.rides
      ? "\nLịch đón có xác nhận lên xe: " + row.rideSlots : "");
}

function flightReviewLine(row?: { pending: number; bot: number }) {
  if (!row || !Number.isSafeInteger(row.pending) || !Number.isSafeInteger(row.bot) ||
    row.bot < 0 || row.bot > row.pending) return "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu";
  if (!row.pending) return "Không còn đăng ký chờ ở các lượt đấu đã kết thúc";
  return "Lượt đấu đã kết thúc · " + row.pending + " đăng ký cần kiểm tra · Bot tạo " +
    row.bot + ". Tính lúc lập báo cáo, kể cả đơn cũ. Xem mã trên web.";
}

export function checkinLine(row?: { people: number; visits: number }) {
  if (!row || !Number.isSafeInteger(row.people) || !Number.isSafeInteger(row.visits) ||
    row.people < 0 || row.people > row.visits || (row.people === 0 && row.visits !== 0)) {
    return "Check-in giải · Chưa có dữ liệu";
  }
  if (!row.people) return "Check-in giải · Chưa ghi nhận lượt hợp lệ";
  return "Check-in giải trong ngày · " + row.people + " người · " + row.visits + " lượt";
}

export function seatLine(...args: Parameters<typeof seatSummary>) {
  return seatSummary(...args).text;
}
function seatSummary(
  row: Record<string, number> | undefined,
  paid: number,
  bot: number,
  orders: number,
  botSeats?: Record<string, number>,
) {
  const missing = { compact: "", subset: "", text: "Ghế của nhóm thu đủ · Chưa có dữ liệu", count: 0, review: 0, botPaid: null, groups: [] as { text: string; group: string }[][] };
  if (!row) return missing;
  const { seated, waiting, review, closed, refunded, botPaid } = row;
  if (
    ![orders, paid, bot, seated, waiting, review, closed, refunded, botPaid].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    seated + waiting + review + closed + refunded !== paid ||
    // Bot registrations outside the paid cohort must fit in the unpaid remainder.
    botPaid > Math.min(bot, paid) || bot - botPaid > orders - paid
  ) return missing;
  let subset = "";
  if (bot > 0) {
    subset = "\nLượt do bot tạo, thu đủ trước 06:00, chưa trừ hoàn tiền: " +
      botPaid + "/" + bot + " lượt (" + percentage(botPaid, bot) + ")";
    if (botPaid > 0) {
      const keys = ["seated", "waiting", "review", "refunded", "closed"];
      if (botSeats && keys.every(k => Number.isSafeInteger(botSeats[k]) &&
        botSeats[k] >= 0 && botSeats[k] <= row[k]) &&
        keys.reduce((sum, k) => sum + botSeats[k], 0) === botPaid) {
        const share = (n: number) => n + " (" + percentage(n, botPaid) + ")";
        subset += "\nTrong " + botPaid + " lượt qua bot thu đủ · Có ghế " +
          share(botSeats.seated) + " · Chờ ghế " + share(botSeats.waiting) + " · Cần kiểm tra " +
          botSeats.review + " · Đã hoàn " + botSeats.refunded + " · Đã đóng/hủy " + botSeats.closed;
      } else subset += "\nGhế qua bot · Chưa đủ dữ liệu";
    }
  }
  const history = Number.isSafeInteger(row.historyVerified) && row.historyVerified >= 0 &&
    row.historyVerified <= paid ? row.historyVerified : 0;
  const source = (group: string, label: string, n: number) =>
    n > 0 ? [{ group, text: label + " · " + n }] : [];
  const groups = [
    [...source("paid","Thu đủ",paid), ...source("bot","Qua bot thu đủ",botPaid)],
    [...source("seated","Có ghế",seated), ...source("history","Từng xếp ghế",history)],
    [...source("refunded","Đã hoàn",refunded), ...source("closed","Đã đóng/hủy",closed)],
  ].filter(row => row.length);
  const statuses = " · Có ghế " + seated + " · Chờ ghế " + waiting +
    " · Cần kiểm tra " + review + " · Đã hoàn " + refunded + " · Đã đóng/hủy " + closed;
  return { count: waiting, review, groups, botPaid, subset: subset.trim(),
    compact: "Ghế lúc báo cáo · Lượt tạo trong ngày thu đủ trước 06:00, chưa trừ hoàn tiền " +
      paid + statuses,
    text: "Trong đó qua bot: " + botPaid +
    "\nKhi lập báo cáo, trong " + paid + " lượt thu đủ" + statuses + (paid > 0
      ? "\nTrong nhóm thu đủ · Có ghế " + percentage(seated, paid) +
        " · Chờ ghế " + percentage(waiting, paid)
      : "") + (paid > 0 && Number.isSafeInteger(row.historyVerified) &&
        row.historyVerified >= 0 && row.historyVerified <= paid
      ? "\nCó chứng từ từng xếp ghế: " + row.historyVerified + "/" + paid +
        " lượt thu đủ · Không cộng với ghế hiện tại"
      : "") + subset };
}

export function bookingSupportLine(
  row: Record<string, number> | undefined,
  orders: number,
) {
  const unavailable = "Hỗ trợ hành trình · Chưa có dữ liệu";
  if (!row) return unavailable;
  const { total, open, closed, none, missing } = row;
  if (
    ![orders, total, open, closed, none, missing].every((n) =>
      Number.isSafeInteger(n) && n >= 0
    ) || total < 1 || total > orders || open + closed + none + missing !== total
  ) return unavailable;
  return total + " hành trình có đơn cần kiểm tra · Còn phiếu mở " + open +
    " · Chưa có phiếu " + none + " · Đã đóng hết phiếu " + closed +
    " · Thiếu dữ liệu " + missing;
}

function validResolutions(verified: number, resolved: number) {
  return Number.isSafeInteger(verified) && verified >= 0 && Number.isSafeInteger(resolved) && verified <= resolved;
}

export function resolutionLine(...args: Parameters<typeof resolutionSummary>) {
  return resolutionSummary(...args).full;
}

function resolutionSummary(
  verified: number,
  resolved: number,
  invitations?: Record<string, number>,
  daily?: { unresolved: number; ratingCount?: number; csat?: number | null },
) {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const cases = "Phiếu AI được khách xác nhận đủ điều kiện đo: " +
    (validResolutions(verified, resolved)
      ? String(verified) + (resolved > verified
        ? "\nPhản hồi đã giải quyết chưa đủ điều kiện tính cho AI: " + (resolved - verified)
        : "")
      : "Chưa có dữ liệu");
  const missing = { full: cases + "\nLời mời phản hồi trong ngày · Chưa có dữ liệu", compact: "", sent: 0 };
  if (!invitations) return missing;
  const { sent, confirmed, unresolved, unknown, rated } = invitations;
  if (![sent, unknown].every(valid)) return missing;
  // A vote on today's invitation before cutoff also belongs to today's
  // feedback. The reverse need not hold. Check votes and stars separately.
  const decisions = valid(confirmed) && valid(unresolved) ? confirmed + unresolved : NaN;
  const votesMatch = decisions <= sent &&
    valid(resolved) && confirmed <= resolved &&
    (!daily || (valid(daily.unresolved) && unresolved <= daily.unresolved));
  const samples = daily?.ratingCount;
  const ratedMatch = valid(rated) && rated <= sent &&
    (samples === undefined || (valid(samples) && rated <= samples));
  const outside = ratedMatch && samples !== undefined && samples > rated &&
    ratingSummary(daily?.csat, samples).button ? samples - rated : 0;
  const share = (count: number) => sent
    ? count + " (" + percentage(count, sent) + ")"
    : String(count);
  const full = cases + "\nLời mời phản hồi trong ngày: " + sent +
    (votesMatch ? " · Trả lời trước 06:00: " + share(decisions) +
    " · Đã giải quyết: " + share(confirmed) +
    " · Chưa giải quyết: " + share(unresolved) +
    " · Chưa trả lời: " + share(sent - decisions) : " · Trạng thái phản hồi: Chưa có dữ liệu") +
    (sent ? "\nChấm sao theo lời mời trước 06:00 · " +
      (ratedMatch ? share(rated) : "Chưa có dữ liệu") : "") +
    (outside ? "\nĐánh giá ngoài nhóm lời mời trong ngày: " + outside : "") +
    (unknown ? "\nCâu trả lời chưa rõ có gửi lời mời: " + unknown : "");
  // Keep both rates with the same sent cohort. Daily feedback can include older invitations.
  const compact = sent ? sent + " lời mời trong ngày · Trước 06:00 · Khách xác nhận đã giải quyết " +
    (votesMatch ? share(confirmed) : "Chưa đủ dữ liệu") + " · Chấm sao " +
    (ratedMatch ? share(rated) : "Chưa đủ dữ liệu") : "";
  return { full, compact, sent };
}

function complaintLines(queue: Record<string, number | null> | undefined, waiting: number, assigned: number): string[] {
  const missing = ["Chưa đủ dữ liệu phân loại phiếu còn mở"];
  if (!queue) return missing;
  const { complaints, waitingComplaints, unclassified, backlog } = queue;
  const valid = (n: number | null): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!valid(complaints) || !valid(waitingComplaints) || !valid(unclassified) ||
    !valid(waiting) || !valid(assigned) || !valid(backlog) || waiting + assigned !== backlog ||
    waitingComplaints > waiting || waitingComplaints > complaints ||
    complaints - waitingComplaints > assigned || unclassified + complaints > backlog) return missing;
  return ["Khiếu nại còn mở lúc 06:00 · " + complaints + " · Chờ nhận " + waitingComplaints + " · Chưa phân loại " + unclassified];
}

function reopenSummary(queue: Record<string, number | null> | undefined) {
  if (!queue) return;
  const { reopenEligible: total, reopened, reopenExcluded: excluded } = queue;
  const valid = (n: number | null): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!valid(total) || !valid(reopened) || !valid(excluded) || reopened > total) return;
  const rate = total ? reopened + "/" + total + " (" + percentage(reopened, total) + ")" : "Chưa đủ mẫu";
  return {
    text: "Mở lại trong 7 ngày sau khi nhân viên đóng: " + rate + " · Thiếu bằng chứng: " + excluded,
    button: total ? "Mở lại 7 ngày · " + reopened + "/" + total : excluded ? "Mở lại 7 ngày · Thiếu theo dõi " + excluded : null,
  };
}

function intakeLines(
  queue: Record<string, number | null> | undefined,
  verifiedCases: number,
  opened: number,
  today: { open: number; closed: number } | undefined,
  noActivity: boolean,
): string[] {
  if (!queue) return [];
  const { intakeTotal: total, intakeVerified: verified, intakeStaff: staff,
    intakeOpen: open, intakeUnknown: unknown, staffRequests } = queue;
  const valid = (n: number | null): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (
    !valid(total) || !valid(verified) || !valid(staff) ||
    !valid(open) || !valid(unknown) || verified + staff + open + unknown !== total ||
    !valid(verifiedCases) || verified > verifiedCases || !valid(staffRequests) ||
    !valid(opened) || staff > staffRequests || staffRequests > opened
  ) return [];
  if (total === 0) {
    return noActivity && verifiedCases === 0
      ? ["Yêu cầu độc lập qua Telegram: 0 · Chốt lúc 06:00", "Không có yêu cầu mới để tính tỷ lệ xử lý."]
      : [];
  }
  const { intakeStaffOpen: pending, intakeStaffClosed: done } = queue;
  // Each tracked root has at least one ticket opened this day. A continuation
  // can keep the request open, but yesterday's tickets cannot cover either count.
  const tracked = valid(pending) && valid(done) && pending + done === staff &&
    today !== undefined && pending <= today.open && done <= today.closed;
  const part = (n: number) => n + " (" + percentage(n, total) + ")";
  return [
    "Yêu cầu độc lập qua Telegram: " + total + " · Chốt lúc 06:00",
    "AI giải quyết có xác nhận: " + part(verified) + " · Chuyển nhân viên: " + part(staff),
    "Còn mở phía AI: " + part(open) + " · Chưa phân loại: " + part(unknown),
    ...(tracked ? [
      "Trong nhóm đã chuyển: Còn mở " + pending + " · Đã đóng " + done,
      "Yêu cầu mới còn mở đã xác định: " + (open + pending) + " (AI và nhân viên)",
    ] : staff ? ["Trạng thái sau chuyển: Chưa đủ dữ liệu"] : []),
  ];
}

export function queueLine(...args: Parameters<typeof queueSummary>) {
  return queueSummary(...args).text;
}
function queueSummary(
  queue: Record<string, number | null> | undefined,
  opened: number,
  closed: number,
  waiting: number,
  assigned: number,
) {
  const missing = { text: "Tồn phiếu lúc 06:00 · Chưa đủ dữ liệu", count: 0, today: undefined };
  if (!queue) return missing;
  const { opening, backlog, carried, oldestSeconds } = queue;
  const valid = (n: number | null): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (
    !valid(opening) || !valid(backlog) || !valid(carried) ||
    ![opened, closed, waiting, assigned].every(valid) ||
    backlog !== waiting + assigned || opening - backlog !== closed - opened ||
    carried > Math.min(opening, backlog) || backlog - carried > opened
  ) return missing;
  const today = { open: backlog - carried, closed: closed - (opening - carried) };
  const distinct = queue.staffRequests;
  const requests = valid(distinct) && distinct <= opened && !!distinct === !!opened
    ? String(distinct) : "Chưa có dữ liệu";
  const summary = "Yêu cầu riêng biệt trong phiếu mở mới: " + requests +
    "\nTồn đầu ngày: " + opening + " · Còn tồn lúc 06:00: " +
    backlog + " · Trong đó từ trước ngày báo cáo: " + carried +
    "\nPhiếu mở trong ngày · Còn mở " + today.open + " · Đã đóng " + today.closed +
    "\nĐã đóng từ tồn đầu ngày: " + (opening - carried);
  if (waiting === 0) return { count: backlog, today, text: summary };
  if (!valid(oldestSeconds)) return { count: backlog, today, text: summary + "\nChờ nhận lâu nhất: Chưa có dữ liệu" };
  const minutes = Math.floor(oldestSeconds / 60);
  const duration = minutes === 0 ? "dưới 1 phút" : minutes < 60
    ? minutes + " phút"
    : Math.floor(minutes / 60) + " giờ " + (minutes % 60) + " phút";
  return { count: backlog, today, text: summary + "\nChờ nhận lâu nhất lúc 06:00: " + duration };
}

function clubLabel(name: unknown) {
  const clean = String(name ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim();
  let label = "";
  for (const { segment } of new Intl.Segmenter("vi").segment(clean)) {
    if (label.length + segment.length > 80) break;
    label += segment;
  }
  return label || "CLB";
}

// One delivery claim has exactly one Telegram receipt. Keep related metrics together.
function followupLines(day: string, cohorts: unknown): string[] {
  if (cohorts === undefined) return []; // Historical snapshot.
  const invalid = ["Phản hồi 7 ngày · Chưa xác minh"];
  if (!Array.isArray(cohorts) || cohorts.length > 8) return invalid;
  if (!cohorts.length) return [];
  const lines = ["", "Phản hồi trực tiếp trong 7 ngày · Theo ngày gửi"];
  let previous = day;
  for (const row of cohorts) {
    if (!row || typeof row.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)) {
      return invalid;
    }
    const at = Date.parse(row.day);
    const age = (Date.parse(day) - at) / 86400000;
    if (
      !(age >= 1 && age <= 8) || row.day >= previous ||
      new Date(at).toISOString().slice(0, 10) !== row.day ||
      !Number.isSafeInteger(row.accounts) || row.accounts < 1 ||
      !Number.isSafeInteger(row.responded) || row.responded < 0 ||
      row.responded > row.accounts || typeof row.complete !== "boolean"
    ) return invalid;
    const percent = percentage(row.responded, row.accounts);
    lines.push(
      row.day + " · " + row.responded + "/" + row.accounts + " · " + percent +
        (row.complete ? " · Đủ 7 ngày" : " · Đang theo dõi"),
    );
    previous = row.day;
  }
  return lines;
}

export function ownerMessage(summary: string[], details: string[], link: string, followup: string[] = [], brief = summary.slice(0, 2), priority: string[] = [],
  unitCosts?: { full: string; compact: string }) {
  const allDetails = unitCosts ? [unitCosts.full, ...details] : details;
  // Omit the whole optional history before sacrificing today's metrics.
  if (followup.length) {
    const extended = [...summary, ...allDetails, ...followup, link].join("\n");
    if (extended.length <= 4096) return extended;
  }
  const full = [...summary, ...allDetails, link].join("\n");
  if (full.length <= 4096) return full;
  const footer = ["Xem báo cáo đầy đủ trên web.", link];
  let kept = [...summary];
  let groups = allDetails;
  let remaining = 4096 - [...kept, ...footer].join("\n").length;
  if (unitCosts?.compact && remaining < unitCosts.full.length + 1) {
    groups = [unitCosts.compact, ...details];
  }
  if (remaining < 0) {
    kept = [...brief];
    groups = priority;
    remaining = 4096 - [...kept, ...footer].join("\n").length;
    if (remaining < 0) return [summary[0], summary[1], ...footer].join("\n");
  }
  for (const group of groups) {
    if (!group || group.length + 1 > remaining) continue;
    kept.push(group);
    remaining -= group.length + 1;
  }
  return [...kept, ...footer].join("\n");
}

function cancellationLine(data: Record<string, number> | null | undefined) {
  if (data == null) return "Hủy phòng và xe · Chưa có dữ liệu";
  const { opening, received, approved, declined, pending, nights, rides } = data;
  // Each approved request releases one ride or at least one room night.
  if (
    ![opening, received, approved, declined, pending, nights, rides, opening + received]
      .every((n) => Number.isSafeInteger(n) && n >= 0) ||
    opening + received !== approved + declined + pending ||
    rides > approved || nights < approved - rides || nights > 32 * (approved - rides)
  ) return "Hủy phòng và xe · Cần đối soát";
  return "Hủy phòng và xe · Tồn đầu " + opening + " · Mới " + received +
    " · Duyệt " + approved + " · Từ chối " + declined + " · Còn chờ " + pending +
    "\nĐã trả vào tồn: " + nights + " đêm phòng · " + rides + " chỗ xe";
}

function foodLine(
  created: number, paid: number, shipped: number, cancelled: number,
  work?: { open: number; paidOpen: number },
) {
  const single = (text: string) => ({ text, alert: text, details: "" });
  const review = single("F&B · Cần đối soát");
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const counts = [created, paid, shipped, cancelled];
  if (counts.every((n) => n == null) && !work) return single("F&B · Chưa có dữ liệu");
  if (!counts.every(valid) || Math.max(paid, shipped, cancelled) > created) return review;
  const label = "Chưa giao và chưa hủy lúc 06:00: ";
  const summary = "F&B · Bot tạo " + created + " đơn · Đã thu " + paid +
    " · Đã giao " + shipped + " · Đã hủy " + cancelled +
    "\nMột đơn có thể qua nhiều mốc. Không cộng các mốc F&B.";
  if (work == null) return single(summary + "\n" + label + "Chưa có dữ liệu");
  const { open, paidOpen } = work;
  const finished = created - open;
  if (!valid(open) || !valid(paidOpen) || finished < Math.max(shipped, cancelled) ||
    finished > shipped + cancelled || paidOpen > Math.min(open, paid) ||
    paid - paidOpen > finished) return review;
  const pending = label + open + " · Trong đó đã thu " + paidOpen;
  return { text: summary + "\n" + pending, alert: "F&B do bot tạo · " + pending, details: summary };
}
