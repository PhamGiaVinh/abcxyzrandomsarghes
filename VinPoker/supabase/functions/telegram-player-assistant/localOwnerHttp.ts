import { Bot } from "grammy";
import { ownerService } from "./ownerService.ts";
const token = Deno.env.get("FIXTURE_TOKEN");
if (!token) throw Error("isolated test only");
const scheduledSnapshot = Deno.args[0] === "--pg-cron";
const trip = Deno.args[0] === "--trip-owner";
const loseReceipt = trip && Deno.args[1] === "lost";
const bot = new Bot("test", {
  botInfo: {
    id: trip || scheduledSnapshot ? 222 : 117,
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
let waitingPath = "", workPath = "";
let campaignPath = "", ratingPath = "";
let reviewPath = "", ordersPath = "", entryPath = "";
const seatPaths: Record<string,string> = {};
const casePaths: Record<string, string> = {};
bot.api.config.use((_prev, method, payload) => {
  if (
    method !== "sendMessage" || !("text" in payload) ||
    !("chat_id" in payload) ||
    (payload.chat_id !== 81 &&
      !(payload.chat_id === 82 && "protect_content" in payload &&
        payload.protect_content === true))
  ) throw Error("bad destination");
  if (Deno.args[0] === "--staff-read" && payload.chat_id !== 82) throw Error("wrong dealer");
  if (trip && (payload.chat_id !== 82 || !("link_preview_options" in payload) ||
    payload.link_preview_options?.is_disabled !== true)) throw Error("unsafe owner destination");
  if (scheduledSnapshot && (payload.chat_id !== 81 || !("protect_content" in payload) ||
    payload.protect_content !== true)) throw Error("unprotected scheduled report");
  const text = String(payload.text);
  if (text.includes("daily-digest?")) {
    const scope = text.match(/\n(\d{4}-\d{2}-\d{2}) · Bản (\d+)\n/);
    if (!scope) throw Error("missing scope");
    const url = "https://vinpoker.vercel.app/club/admin/daily-digest?club=" + club +
      "&date=" + scope[1] + "&supportRevision=" + scope[2] + "#support-day";
    const actions = [];
    const ai = text.match(/Còn mở phía AI: ([1-9]\d*)/);
    const unknown = text.match(/Chưa phân loại: ([1-9]\d*)/);
    const verified = text.match(/AI giải quyết có xác nhận: ([1-9]\d*)/);
    const staff = text.match(/Chuyển nhân viên: ([1-9]\d*)/);
    const aiRows = [
      [
        ...(ai ? [{text:"Phía AI còn mở · "+ai[1],url:url.replace("#","&supportGroup=case-open#")}] : []),
        ...(unknown ? [{text:"Chưa phân loại · "+unknown[1],url:url.replace("#","&supportGroup=case-unknown#")}] : []),
      ],
      [
        ...(verified ? [{text:"AI giải quyết · "+verified[1],url:url.replace("#","&supportGroup=case-verified#")}] : []),
        ...(staff ? [{text:"Chuyển nhân viên · "+staff[1],url:url.replace("#","&supportGroup=case-staff#")}] : []),
      ],
    ].filter(row=>row.length);
    const pending = text.match(/Còn tồn lúc 06:00: ([1-9]\d*)/);
    const seats = text.match(/Có ghế \d+ · Chờ ghế ([1-9]\d*)/);
    if (pending) actions.push({ text:"Phiếu còn mở · "+pending[1], url:url.replace("#","&supportGroup=backlog#") });
    if (seats) actions.push({ text:"Chờ ghế · "+seats[1], url:url.replace("#","&supportGroup=seat-waiting#") });
    const review = text.match(/Khi lập báo cáo, trong \d+ lượt thu đủ · Có ghế \d+ · Chờ ghế \d+ · Cần kiểm tra ([1-9]\d*)/);
    const orders = text.match(/Bot tạo trong ngày \(kể cả hủy\) · ([1-9]\d*) đơn/);
    const receipts = [];
    if (review) receipts.push({ text:"Kiểm tra ghế · "+review[1], url:url.replace("#","&supportGroup=seat-review#") });
    if (orders) receipts.push({ text:"Đơn bot tạo · "+orders[1], url:url.replace("#","&supportGroup=orders#") });
    const reach = text.match(/Telegram đã nhận phản hồi (CSKH )?cho ([1-9]\d*) tài khoản/);
    const reachRow = reach ? [[{
      text: reach[1] ? "CSKH · "+reach[2]+" tài khoản" : "Đã phục vụ · "+reach[2]+" tài khoản Telegram",
      url: url.replace("#","&supportGroup="+(reach[1]?"support":"served")+"#"),
    }]] : [];
    const lookup = text.match(/Tra cứu riêng đã ghi nhận · \d+ tài khoản VinPoker · Vé (\d+) · Món (\d+) · Hành trình (\d+)/);
    const lookupRow = lookup ? [[{text:"Tra cứu riêng · "+(Number(lookup[1])+Number(lookup[2])+Number(lookup[3]))+" lượt",
      url:url.replace("#","&supportGroup=lookups#")}]] : [];
    const measured = text.match(/(?:Tiết kiệm|Tốn thêm) ước tính · [^\n]+? · (\d+) phiếu · \d+ mẫu/);
    const partial = text.match(/Đã đo (\d+)\/(\d+) phiếu/);
    const effort = measured ? "Đối chiếu thời gian · "+measured[1]+" phiếu" :
      partial ? "Thiếu số đo · "+(Number(partial[2])-Number(partial[1]))+"/"+partial[2]+" phiếu" : null;
    const workRow = effort ? [[{text:effort,url:url.replace("#","&supportGroup=work#")}]] : [];
    const food = [...text.matchAll(/^(Bot tạo|Nhân viên tạo có AI hỗ trợ) · Thu (\d+) đơn .*? · Trong đó thu kỳ trước (\d+) đơn /gm)]
      .flatMap(([,label,paid,prior]) => {
        const count = Number(paid) + Number(prior);
        const bot = label === "Bot tạo";
        return count ? [{text:(bot?"F&B bot":"F&B hỗ trợ")+" · "+count+" đơn",
          url:url.replace("#","&supportGroup="+(bot?"food-bot":"food-staff")+"#")}] : [];
      });
    const paid = text.match(/Khi lập báo cáo, trong (\d+) lượt thu đủ · Có ghế (\d+) · Chờ ghế \d+ · Cần kiểm tra \d+ · Đã hoàn (\d+) · Đã đóng\/hủy (\d+)/);
    const botPaid = text.match(/Trong đó qua bot: (\d+)/);
    const historical = text.match(/Có chứng từ từng xếp ghế: (\d+)\//);
    const seat = (key:string,label:string,n?:string) => Number(n)>0 ?
      [{text:label+" · "+n,url:url.replace("#","&supportGroup=seat-"+key+"#")}] : [];
    const seatRows = paid ? [
      [...seat("paid","Thu đủ",paid[1]), ...seat("bot","Qua bot thu đủ",botPaid?.[1])],
      [...seat("seated","Có ghế",paid[2]), ...seat("history","Từng xếp ghế",historical?.[1])],
      [...seat("refunded","Đã hoàn",paid[3]), ...seat("closed","Đã đóng/hủy",paid[4])],
    ].filter(row=>row.length) : [];
    const campaign = text.match(/^Phản hồi trực tiếp trước 06:00 · (\d+\/[1-9]\d*) ·/m);
    const campaignRow = campaign ? [[{text:"Chiến dịch · Phản hồi "+campaign[1]+" tài khoản",
      url:url.replace("#","&supportGroup=campaign#")}]] : [];
    const rating = text.match(/^(CSAT · [1-5](?:,\d{1,2})?\/5 · [1-9]\d* lượt) đánh giá theo ngày chấm$/m);
    const ratings = rating ? [[{text:rating[1],url:url.replace("#","&supportGroup=ratings#")}]] : [];
    const split = text.match(/Qua bot · Lần đầu (\d+) \(thu đủ \d+\) · Re-entry (\d+) \(thu đủ \d+\)/);
    const entryRow = split ? [[{text:"Đăng ký qua bot · "+(Number(split[1])+Number(split[2])),
      url:url.replace("#","&supportGroup=bot-entries#")}]] : [];
    if (!text.endsWith(url) || !("reply_markup" in payload) ||
        JSON.stringify(payload.reply_markup) !== JSON.stringify({
          inline_keyboard: [[{ text: "Mở báo cáo CLB", url }], ...(actions.length ? [actions] : []),
            ...(receipts.length ? [receipts] : []), ...aiRows, ...reachRow, ...lookupRow, ...workRow, ...(food.length ? [food] : []), ...seatRows, ...entryRow, ...ratings, ...campaignRow],
        })) throw Error("unmatched digest revision");
    const markup = payload.reply_markup as {inline_keyboard:{url:string}[][]};
    for (const button of markup.inline_keyboard.flat()) {
      const shortcut = new URL(button.url);
      const group = shortcut.searchParams.get("supportGroup");
      const path = shortcut.pathname + shortcut.search + shortcut.hash;
      if (group?.startsWith("case-")) casePaths[group] = path;
      if (group?.startsWith("seat-")) seatPaths[group] = path;
      if (group === "seat-review") reviewPath = path;
      if (group === "campaign") campaignPath = path;
      if (group === "ratings") ratingPath = path;
      if (group === "bot-entries") entryPath = path;
      if (group === "orders") ordersPath = path;
      if (group === "work") workPath = path;
    }
    if (seats) {
      const keyboard = payload.reply_markup as {inline_keyboard:{url:string}[][]};
      const shortcut = new URL(keyboard.inline_keyboard[1].at(-1)!.url);
      waitingPath = shortcut.pathname + shortcut.search + shortcut.hash;
    }
  }
  sent.push(text);
  if (loseReceipt) throw Error("simulated lost Telegram response");
  return Promise.resolve({
    ok: true,
    result: { chat: { type: "private", id: trip ? 82 : 81 }, message_id: 42 },
  }) as never;
});
const build = () =>
  ownerService({
    bot,
    club,
    secret: "local",
    enabled: () => true,
    customerBot: 111,
    shiftsEnabled: () => Deno.args.includes("--staff"),
    origin: "http://127.0.0.1:56484",
    token,
  });
const service = build();
if (Deno.args[0] === "--staff-read") {
  const [, stage, command, start, end] = Deno.args;
  const response = await service.webhook(new Request("http://localhost", {
    method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
    body: JSON.stringify({update_id:Number(command)+100, message:{
      date:Math.floor(Date.now()/1000),message_id:Number(command),chat:{type:"private",id:82},
      from:{id:82,is_bot:false},text:"/shifts",
    }}),
  }));
  if (!response.ok || sent.length !== (stage==="duplicate" ? 0 : 1)) throw Error("staff response");
  if (stage==="inactive") {
    if (!sent[0].startsWith("Không xác minh được lịch") || sent[0].includes("GMT")) throw Error("inactive dealer");
  } else if (stage!=="duplicate") {
    const rows = sent[0].split("\n");
    const night = rows.filter(row=>row.endsWith(" · Đã công bố"));
    if (stage==="published") {
      if (rows.length!==4 || night.length!==1 || !night[0].startsWith("21:00 GMT") ||
        !night[0].includes(start+" → 03:00 GMT") || !night[0].includes(end+" · Đã công bố")) throw Error("night shift");
    } else if (rows.length!==3 || night.length) throw Error("unpublished shift");
  }
  Deno.exit(0);
}
if (trip) {
  const restart = Deno.args[1] === "restart";
  const state = await service.tick();
  if (state !== (restart ? "empty" : loseReceipt ? "unknown" : "accepted") || sent.length !== (restart ? 0 : 1)) {
    throw Error("trip delivery mismatch " + state);
  }
  if (!restart) {
    const text = sent[0];
    if (
      !text.includes(loseReceipt ? " · Bản 1\n" : " · Bản 2\n") ||
      !text.includes("Tra cứu riêng đã ghi nhận · 1 tài khoản VinPoker · Vé 27 · Món 0 · Hành trình 6") ||
      !text.includes("Bot tạo trong ngày (kể cả hủy) · 3 đơn · Trong đó F&B 0 · Đăng ký 1 · Phòng 1 · Xe 1") ||
      !text.includes("Bot tạo: 1 · Tổng re-entry:") ||
      !text.includes("Trong đó qua bot: 1\n") ||
      (loseReceipt ? !/Chờ ghế [1-9]\d*/.test(text) : !/Có ghế [1-9]\d* · Chờ ghế \d+/.test(text)) ||
      !text.includes("Bot đặt phòng: 1 đơn · 2 đêm · Đơn xe: 1") ||
      !text.includes("daily-digest?club=" + club + "&date=") ||
      text.includes(Deno.args[2]) || text.length > 4096
    ) throw Error("trip digest mismatch");
  }
  Deno.exit(0);
}
if (scheduledSnapshot) {
  const results = await scheduledPair();
  const day = Deno.args[1];
  if (
    results.sort().join() !== "accepted,empty" || await build().tick() !== "empty" ||
    sent.length !== 1 || !sent[0].includes(day + " · Bản 1") ||
    !sent[0].includes("Bot tạo: 0") || !sent[0].includes("Chờ ghế 0") ||
    !sent[0].includes("club=" + club + "&date=" + day)
  ) throw Error("scheduled snapshot mismatch");
  Deno.exit(0);
}
if (await service.tick() !== "empty") throw Error("sent before opt-in");
const response = await service.webhook(
  new Request("http://localhost", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
    body: JSON.stringify({
      update_id: 1,
      message: {
        message_id: 9, date: Math.floor(Date.now() / 1000),
        chat: { type: "private", id: 81 },
        from: { id: 81, is_bot: false },
        text: "/daily_on",
      },
    }),
  }),
);
if (!response.ok) throw Error("subscription");
async function scheduledPair() {
  const { scheduleOwnerDispatch } = await import("./ownerMain.ts");
  const stop = new AbortController();
  const outcomes: string[] = [];
  await scheduleOwnerDispatch(async () => {
    console.log("OWNER_CRON " + new Date().toISOString());
    try {
      outcomes.push(...await Promise.all([service.tick(), build().tick()]));
      return outcomes.includes("accepted") ? "accepted" : "empty";
    } finally {
      stop.abort();
    }
  }, stop.signal);
  return outcomes;
}
const outcomes = Deno.args.includes("--real-cron")
  ? await scheduledPair()
  : await Promise.all([service.tick(), build().tick()]);
if (
  outcomes.sort().join() !== "accepted,empty" ||
  await build().tick() !== "empty" || sent.length !== 2 ||
  !sent[1].includes("club=" + club + "&date=") || sent[1].includes("sources")
) throw Error("owner dispatch");
if (Deno.args.includes("--bookings")) {
  const digest = sent[1];
  const link = new URL(digest.split("\n").at(-1)!);
  if (!waitingPath) throw Error("missing paid waiting link");
  if (!casePaths["case-open"]) throw Error("missing open AI request link");
  console.log("CASE_PATHS " + JSON.stringify(casePaths));
  if (!reviewPath || !ordersPath) throw Error("missing seat review or order list");
  if(!entryPath || !digest.includes("Qua bot · Lần đầu 3 (thu đủ 2) · Re-entry 0 (thu đủ 0)"))
    throw Error("missing bot registration split");
  if (!campaignPath || !ratingPath) throw Error("missing campaign or rating source");
  console.log("REACH_PATHS "+JSON.stringify({campaign:campaignPath,ratings:ratingPath}));
  console.log("ENTRY_PATH "+entryPath);
  console.log("SEAT_PATHS " + JSON.stringify(seatPaths));
  console.log("REVIEW_PATH " + reviewPath);
  if (!workPath) throw Error("missing time receipt");
  console.log("WORK_PATH " + workPath);
  console.log("ORDERS_PATH " + ordersPath);
  console.log("WAITING_PATH " + waitingPath);
  console.log("BOOKING_PATH " + link.pathname + link.search + link.hash);
  const [brief] = digest.split("Lời mời phản hồi trong ngày");
  if (!["Phiếu AI được khách xác nhận đủ điều kiện đo: 1", "Chờ nhận:",
    "Tốn thêm ước tính · 24,5 giây", "Bot tạo: 3 · Tổng re-entry:", "Bot đặt phòng:",
    "Chi phí AI · Đã đối soát 1/2 lượt · 0,000125 USD · Đang giữ 0,000300 USD",
    "Bot tạo trong ngày (kể cả hủy) · 8 đơn · Trong đó F&B 3 · Đăng ký 3 · Phòng 1 · Xe 1"]
    .every((item) => brief.includes(item) && digest.split(item).length === 2)) {
    throw Error("missing or repeated morning metric");
  }
  if (
    !digest.includes("Chờ gửi 2 · Chờ biên nhận 1 · Chưa rõ kết quả 1 · Đã chặn 1") ||
    digest.includes("987:") ||
    !digest.includes("Mở lại trong 7 ngày sau khi nhân viên đóng: Chưa đủ mẫu · Thiếu bằng chứng: 0") ||
    !digest.includes("Yêu cầu độc lập qua Telegram: 3") ||
    !digest.includes("AI giải quyết có xác nhận: 1 (33,3%) · Chuyển nhân viên: 0 (0%)") ||
    !digest.includes("Còn mở phía AI: 1 (33,3%) · Chưa phân loại: 1 (33,3%)") ||
    !digest.includes("Phiếu AI được khách xác nhận đủ điều kiện đo: 1") ||
    !digest.includes("Lời mời phản hồi trong ngày: 2 · Trả lời trước 06:00: 1 (50%) · Đã giải quyết: 1 (50%) · Chưa giải quyết: 0 (0%) · Chưa trả lời: 1 (50%)") ||
    !digest.includes("Yêu cầu riêng biệt trong phiếu mở mới: 0\n") ||
    !/Tồn đầu ngày: \d+ · Còn tồn lúc 06:00: \d+ · Trong đó từ trước ngày báo cáo: \d+/.test(digest) ||
    !digest.includes("Chấm sao theo lời mời trước 06:00 · 1 (50%)") ||
    !digest.includes("Bản 4") || !digest.includes("CSAT · 4/5 · 1 lượt đánh giá theo ngày chấm") ||
    !digest.includes(
      "Đã sử dụng trong ngày · 1 tài khoản · 1 đơn nhận phòng · 2 đơn lên xe\nTài khoản nhận phòng: 1 · Lên xe: 1 · Dùng cả hai: 1\nLịch đón có xác nhận lên xe: 2",
    ) ||
    !digest.includes("Quỹ phòng đã đặt: 1/2 đêm (50%)") ||
    !digest.includes("Đêm lưu trú đã xác minh: 1") || digest.includes("NIGHT-TEST-") ||
    digest.includes("USAGE-TEST-") ||
    !digest.includes("Tốn thêm ước tính · 24,5 giây · 1 phiếu · 2 mẫu") ||
    !digest.includes("Trong 1 phiếu đủ điều kiện: AI 1 · Nhân viên 0") ||
    digest.includes("7e8d59b2") || digest.includes("987:1") ||
    !digest.includes("7 ngày · 1/1 khách · 100%") ||
    !digest.includes("90 ngày · Chưa có khách đủ kỳ") ||
    /(?:entry|food):[0-9a-f]{8}-/i.test(digest) ||
    digest.length > 4096 ||
    !digest.includes("Chiến dịch gửi riêng · 3 tin cho 2 tài khoản VinPoker") ||
    !digest.includes("Phản hồi trực tiếp trước 06:00 · 1/2 · 50%") ||
    !digest.includes("Phản hồi trực tiếp trong 7 ngày · Theo ngày gửi") ||
    !digest.includes(" · 0/1 · 0% · Đang theo dõi") ||
    !digest.includes(" · 1/1 · 100% · Đủ 7 ngày") ||
    !digest.includes(
      "Hủy phòng và xe · Tồn đầu 1 · Mới 3 · Duyệt 2 · Từ chối 1 · Còn chờ 1",
    ) ||
    !digest.includes("Đã trả vào tồn: 2 đêm phòng · 1 chỗ xe") ||
    !digest.includes("Đóng do đổi liên kết: 1") ||
    !digest.includes("Bot đặt phòng: 1 đơn · 2 đêm · Đơn xe: 1") ||
    !digest.includes("Hành trình kết hợp · Đủ 1 · Một phần 1 · Cần kiểm tra 0 · Hết hạn 2 · Đã hủy 1") ||
    !digest.includes("1 hành trình toàn CLB chưa phân bổ theo ngày") ||
    !digest.includes("Đơn cần kiểm tra khi xác nhận: 1") ||
    !digest.includes("1 hành trình có đơn cần kiểm tra · Còn phiếu mở 0 · Chưa có phiếu 1") ||
    !digest.includes("F&B · Bot tạo 3 đơn · Đã thu 2 · Đã giao 1 · Đã hủy 1") ||
    !digest.includes("Chưa giao và chưa hủy lúc 06:00: 1 · Trong đó đã thu 0") ||
    !digest.includes("Lượt đăng ký tạo trong ngày (kể cả hủy): 6 · Người chơi: 1") ||
    !digest.includes("Tài khoản Telegram đã phục vụ · Chưa đủ dữ liệu") ||
    !digest.includes("Bot tạo: 3 · Tổng re-entry: 0 · Lần đầu: 6") ||
    !digest.includes("Tỷ trọng đăng ký qua bot · 3/6 (50%)") ||
    !digest.includes("Đóng góp tài chính · Chưa có số đối soát trong bản tin") ||
    !digest.includes("Trong các lượt tạo trong ngày, thu đủ trước 06:00, chưa trừ hoàn tiền: 5 (83,3%)") ||
    !digest.includes("Trong nhóm thu đủ · Có ghế 20% · Chờ ghế 20%") ||
    !digest.includes("Có chứng từ từng xếp ghế: 1/5 lượt thu đủ") ||
    !digest.includes("Check-in giải trong ngày · 2 người · 3 lượt") ||
    !digest.includes("Trong đó qua bot: 2") ||
    !digest.includes("Lượt do bot tạo, thu đủ trước 06:00, chưa trừ hoàn tiền: 2/3 lượt (66,7%)") ||
    !digest.includes("Trong 2 lượt qua bot thu đủ · Có ghế 1 (50%) · Chờ ghế 1 (50%) · Cần kiểm tra 0 · Đã hoàn 0 · Đã đóng/hủy 0") ||
    !digest.includes(
      "trong 5 lượt thu đủ · Có ghế 1 · Chờ ghế 1 · Cần kiểm tra 1 · Đã hoàn 1 · Đã đóng/hủy 1",
    ) ||
    /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i.test(
      digest.replace(club, ""),
    )
  ) throw Error("booking totals or source disclosure");
  console.log("PASS Owner revision 4: 8 bot orders, 3 F&B, 3 entries, 1 room, 1 ride");
}

if (Deno.args.includes("--staff")) {
  const query = (type: string) =>
    build().webhook(
      new Request("http://localhost", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
        body: JSON.stringify({
          update_id: 32,
          message: {
            date: Math.floor(Date.now() / 1000),
            message_id: 31,
            chat: { id: 82, type },
            from: { id: 82, is_bot: false },
            text: "/shifts",
          },
        }),
      }),
    );
  await query("group");
  if (sent.length !== 2) throw Error("group disclosure");
  const responses = await Promise.all([query("private"), query("private")]);
  if (
    Number(sent.length) !== 3 || !sent[2].includes("09:00") ||
    !sent[2].includes("17:00") ||
    !sent[2].includes("Đã vào ca") || !sent[2].includes("Đã xác nhận") ||
    sent[2].split("\n").length !== 3
  ) {
    throw Error(
      "personal published shifts " +
        JSON.stringify({
          statuses: responses.map((r) => r.status),
          count: sent.length,
          lines: sent[2]?.split("\n").length,
          time: sent[2]?.includes("09:00"),
        }),
    );
  }
}
