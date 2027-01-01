import {
  bookingSupportLine,
  checkinLine,
  costLine,
  createOwnerRuntime,
  effortLine,
  ownerMessage,
  queueLine,
  ratingLine,
  reachLines,
  replyDeliveryLine,
  resolutionLine,
  returnLines,
  seatLine,
  usageLine,
} from "./ownerRuntime.ts";
import { Bot } from "grammy";

function fixture(outcome: string, metrics: Record<string, unknown> = {}) {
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
  const buttons: unknown[] = [];
  const sends: string[] = [], calls: string[] = [];
  bot.api.config.use((_prev, method, payload) => {
    if (method !== "sendMessage" || !("text" in payload)) throw Error("send");
    if (payload.text?.includes("daily-digest?") && (!("protect_content" in payload) ||
      payload.protect_content !== true)) throw Error("unprotected owner digest");
    buttons.push("reply_markup" in payload ? payload.reply_markup : null);
    sends.push(String(payload.text));
    return Promise.resolve({
      ok: true,
      result: {
        chat: {
          type: outcome === "missing" ? undefined : outcome === "group" ? "group" : "private",
          id: outcome === "lost" ? 12 : 81,
        },
        message_id: 4,
      },
    }) as never;
  });
  let enabled = false;
  const club = "92000000-0000-4000-8000-000000000001";
  const runtime = createOwnerRuntime({
    bot,
    club,
    customerBot: 111,
    enabled: () => enabled,
    shiftsEnabled: () => outcome === "shifts",
    secret: "local",
  }, (path, init) => {
    const args = JSON.parse(String(init.body));
    calls.push(path);
    if ((outcome === "late" && path.endsWith("claim")) ||
      (outcome === "late-auth" && path.endsWith("authorize"))) {
      const late = Date.now() + 90_000;
      Date.now = () => late;
    }
    if (path.endsWith("subscribe") && (args.p_customer_bot !== 111 || args.p_sent !== 1700000000)) throw Error("missing consent context");
    if (args.p_club !== club || args.p_bot !== 117) throw Error("scope");
    if (path.endsWith("owner_shifts")) {
      return Promise.resolve(Response.json({club,bot:117,chat:81,command:args.p_command,
        zone:"America/New_York",from:"2026-11-01",through:"2026-11-07",...metrics}));
    }
    if (path.endsWith("authorize")) {
      if (args.p_customer_bot !== 111 || args.p_chat !== 81 || !args.p_attempt ||
        args.p_day !== "2026-12-01" || args.p_revision !== (metrics.revision ?? 1)) throw Error("wrong destination");
      if (outcome === "unavailable") throw Error("offline");
      return Promise.resolve(Response.json(outcome === "revoked" ? false : outcome === "malformed" ? "true" : true));
    }
    if (path.endsWith("claim")) {
      if (outcome === "halt") enabled = false;
      return Promise.resolve(Response.json({
        club,
        name: "TEST",
        bot: 117,
        chat: 81,
        attempt: crypto.randomUUID(),
        day: "2026-12-01",
        revision: 1,
        opened: 1,
        closed: 2,
        assigned: 0,
        waiting: 1,
        uncertain: 0,
        contacts: 3,
        orders: 2,
        players: 1,
        botOrders: 1,
        reentries: 1,
        paidOrders: 1,
        rooms: 1,
        nights: 2,
        rides: 3,
        bookingReview: 4,
        answers: 4,
        resolved: 2,
        unresolved: 0,
        csat: null,
        ...metrics,
      }));
    }
    if (
      path.endsWith("finish") &&
      args.p_message !== (outcome === "ok" ? 4 : null)
    ) throw Error("receipt");
    return Promise.resolve(Response.json(true));
  });
  return { runtime, calls, sends, buttons, enable: () => enabled = true };
}
Deno.test("owner report gates private commands and records mismatched receipt as unknown", async () => {
  for (const mode of ["ok", "lost", "group", "missing"]) {
    const { runtime, calls, sends, enable } = fixture(mode);
    if (await runtime.dispatch() !== "disabled" || calls.length) {
      throw Error("disabled");
    }
    enable();
    for (const type of ["group", "private"]) {
      const r = await runtime.webhook(
        new Request("http://localhost", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
          body: JSON.stringify({
            update_id: 1,
            message: {
              message_id: 8, date: 1700000000,
              chat: { type, id: 81 },
              from: { id: 81, is_bot: false },
              text: "/daily_on",
            },
          }),
        }),
      );
      if (!r.ok) throw Error("command");
    }
    if (calls.join() !== "/rest/v1/rpc/assistant_owner_subscribe") {
      throw Error("group");
    }
    if (
      await runtime.dispatch() !== (mode === "ok" ? "accepted" : "unknown") ||
      sends.length !== 2 || !sends[1].includes("Bot tạo: 1") ||
      !sends[1].includes("date=2026-12-01") ||
      !sends[1].includes("1 đơn · 2 đêm · Đơn xe: 3") ||
      !sends[1].includes("khi xác nhận: 4") ||
      !sends[1].includes("Hủy phòng và xe · Chưa có dữ liệu") ||
      !sends[1].includes("Đóng do đổi liên kết: Chưa có dữ liệu") ||
      sends[1].includes("null")
    ) throw Error("digest");
  }
});
Deno.test("private dealer hours distinguish the repeated clock hour and reject ambiguous timestamps", async () => {
  const shift = {start:"2026-11-01T01:30:00-04:00",end:"2026-11-01T01:30:00-05:00",state:"published"};
  for (const start of [shift.start,"2026-11-01T01:30:00","2026-11-01"]) {
    const {runtime,enable,calls,sends} = fixture("shifts",{shifts:[{...shift,start}]});
    enable();
    const response = await runtime.webhook(new Request("http://localhost", {
      method:"POST", headers:{"X-Telegram-Bot-Api-Secret-Token":"local"},
      body:JSON.stringify({update_id:1,message:{message_id:2,date:1793511000,chat:{type:"private",id:81},
        from:{id:81,is_bot:false},text:"/shifts"}}),
    }));
    if (!response.ok || calls.join()!=="/rest/v1/rpc/assistant_owner_shifts" || sends.length!==1) throw Error("shift route");
    if (start === shift.start) {
      if (!sends[0].includes("01:30 GMT-04:00 01/11/2026 → 01:30 GMT-05:00 01/11/2026 · Đã công bố")) throw Error("ambiguous shift");
    } else if (!sends[0].startsWith("Không xác minh được lịch")) throw Error("missing offset accepted");
  }
});

Deno.test("owner separates channel posts, unavailable and empty campaigns", () => {
  const empty = reachLines({
    privatePeers: 0,
    privateReplies: 0,
    channelPosts: 1,
  }, { accepted: 0, accounts: 0, responded: 0 }).join("\n");
  if (
    !empty.includes("kênh · 1") ||
    !empty.includes("0 tin cho 0 tài khoản VinPoker") || empty.includes("%")
  ) throw Error("zero");
  for (
    const value of [undefined, { accepted: 1, accounts: 1, responded: 2 }, {
      accepted: 2,
      accounts: 0,
      responded: 0,
    }]
  ) {
    if (
      !reachLines(undefined, value).every((line) =>
        line.includes("Chưa có dữ liệu")
      )
    ) throw Error("missing");
  }
});

Deno.test("owner halt after claim closes attempt without sending", async () => {
  const { runtime, calls, sends, enable } = fixture("halt");
  enable();
  if (
    await runtime.dispatch() !== "unknown" || sends.length ||
    calls.length !== 2 || !calls[1].endsWith("finish")
  ) throw Error("halt");
});

Deno.test("return digest distinguishes empty, missing, invalid and observed zero", () => {
  const lines = returnLines({
    "7": { eligible: 3, returned: 1 },
    "30": { eligible: 2, returned: 0 },
    "90": { eligible: 0, returned: 0 },
  }).join("\n");
  if (
    !lines.includes("1/3 khách · 33,3%") || !lines.includes("0/2 khách · 0%") ||
    !lines.includes("90 ngày · Chưa có khách đủ kỳ")
  ) throw Error(lines);
  for (
    const value of [undefined, { "7": { eligible: 1, returned: 2 } }, {
      "7": { eligible: 1.5, returned: 1 },
    }]
  ) {
    if (!returnLines(value).join("\n").includes("7 ngày · Chưa có dữ liệu")) {
      throw Error("invalid");
    }
  }
});

Deno.test("no savings estimate without measured cases and matching references", () => {
  const measured = { cases: 1, samples: 2, savedSeconds: 0 };
  for (
    const value of [undefined, { ...measured, samples: 0 }, {
      ...measured,
      cases: 0,
    }, { ...measured, savedSeconds: null }]
  ) {
    if (!effortLine(value).includes("Chưa đủ dữ liệu")) throw Error("missing");
  }
  if (!effortLine(measured).includes("0 giây")) throw Error("zero");
});

Deno.test("usage distinguishes missing data from verified zero", () => {
  for (const row of [undefined, { accounts: 2, rooms: 0, rides: 1 }]) {
    if (!usageLine(row).includes("Chưa có")) throw Error("invalid usage");
  }
  for (const n of [0, 1]) {
    if (
      !usageLine({ accounts: n, rooms: n, rides: n }).includes(
        n + " tài khoản · " + n + " đơn nhận phòng · " + n + " đơn lên xe",
      )
    ) throw Error("wrong totals");
  }
});

Deno.test("paid seat counts must partition the cohort", () => {
  const row = {
    seated: 1,
    waiting: 2,
    review: 3,
    refunded: 1,
    closed: 0,
    botPaid: 2,
  };
  if (!seatLine(row, 7, 3, 10).includes("Chờ ghế 2")) throw Error("waiting");
  for (const historyVerified of [0, 4, 7]) {
    const line = seatLine({ ...row, historyVerified }, 7, 3, 10);
    if (!line.includes("Có chứng từ từng xếp ghế: " + historyVerified + "/7")) throw Error("history");
  }
  for (const invalid of [row, ...[-1, 1.5, 8].map(historyVerified => ({ ...row, historyVerified }))]) {
    const line = seatLine(invalid, 7, 3, 10);
    if (line.includes("từng xếp ghế") || !line.includes("Chờ ghế 2")) throw Error("history scope");
  }
  for (
    const bad of [undefined, { ...row, seated: 0 }, { ...row, botPaid: 4 }, {
      ...row,
      waiting: -1,
      review: 6,
    }]
  ) {
    if (!seatLine(bad, 7, 3, 10).includes("Chưa có")) throw Error("invalid counts");
  }
});

Deno.test("booking help counts journeys separately from orders", () => {
  const row = { total: 4, open: 1, closed: 2, none: 1, missing: 0 };
  const line = bookingSupportLine(row, 5);
  if (!line.includes("4 hành trình") || !line.includes("Đã đóng hết phiếu 2")) {
    throw Error("journey partition");
  }
  for (const bad of [undefined, { ...row, open: -1 }, { ...row, total: 3 }]) {
    if (!bookingSupportLine(bad, 5).includes("Chưa có dữ liệu")) {
      throw Error("invalid journey counts");
    }
  }
  if (!bookingSupportLine(row, 3).includes("Chưa có dữ liệu")) {
    throw Error("more journeys than orders");
  }
});

Deno.test("Owner distinguishes missing, empty, held and settled cost", () => {
  const empty = { calls: 0, settled: 0, actual: null, held: "0" };
  const pending = { ...empty, calls: 1, held: "300" };
  const zero = { ...empty, calls: 1, settled: 1, actual: "0" };
  if (
    !costLine().includes("Chưa có dữ liệu") ||
    !costLine(empty).includes("Chưa ghi nhận") ||
    !costLine(pending).includes(
      "Chưa có chi phí xác minh · Đang giữ 0,000300 USD",
    ) ||
    !costLine(zero).endsWith("0,000000 USD") ||
    costLine({ ...pending, held: "0" }) !== costLine() ||
    costLine({ ...zero, actual: "-1" }) !== costLine() ||
    costLine({ ...zero, actual: null }) !== costLine() ||
    !effortLine({ cases: 1, samples: 2, savedSeconds: -24.5 }).startsWith(
      "Tốn thêm ước tính · 24,5",
    )
  ) throw new Error("incorrect cost or effort");
});

Deno.test("Owner CSAT accepts only two-decimal means attainable from whole stars", () => {
  const missing = "CSAT · Chưa đủ dữ liệu";
  for (let n=1; n<=101; n++) {
    const possible = new Set<number>();
    for (let total=n; total<=5*n; total++) {
      possible.add(Math.floor((200*total+n)/(2*n)));
    }
    for (let cents=100; cents<=500; cents++) {
      if ((ratingLine(cents/100,n)!==missing)!==possible.has(cents)) {
        throw Error("CSAT "+cents+"/100 with "+n+" ratings");
      }
    }
  }
  if (ratingLine(4.125,8)!==missing || ratingLine(4.13,8)===missing ||
    ratingLine(4.99,Number.MAX_SAFE_INTEGER)===missing) throw Error("CSAT rounding");
});

Deno.test("Owner separates the day of a late rating from today's invitation cohort",async()=>{
  const f=fixture("ok",{csat:1,ratingCount:1,
    invitationCounts:{sent:1,rated:0,confirmed:0,unresolved:0,unknown:0}});
  f.enable();
  if(await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
  if(!f.sends[0].includes("CSAT · 1/5 · 1 lượt đánh giá theo ngày chấm") ||
    !f.sends[0].includes("Chấm sao theo lời mời trước 06:00 · 0 (0%)")) throw Error("late rating");
});

Deno.test("Owner invitation shortcut pins the sent cohort separately from rating day",async()=>{
  for(const [sent,unknown,show] of [[3,1,true],[1,0,true],[0,1,false],[-1,0,false],[1,-1,false]] as const){
    const f=fixture("ok",{revision:4,csat:1,ratingCount:1,
      invitationCounts:{sent,unknown,rated:0,confirmed:0,unresolved:0}});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
    const markup=JSON.stringify(f.buttons[0]);
    if(markup.includes("&supportRevision=4&supportGroup=invitations#support-day")!==show ||
      markup.includes("Lời mời đánh giá · "+sent)!==show ||
      !markup.includes("&supportRevision=4&supportGroup=ratings#support-day")) throw Error("invitation source");
  }
});

Deno.test("Owner ratings shortcut pins valid rating-day evidence only",async()=>{
  for(const [csat,ratingCount,link] of [[3.5,2,true],[null,0,false],[1.01,1,false],[5,null,false]] as const){
    const f=fixture("ok",{csat,ratingCount,revision:4});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
    const markup=JSON.stringify(f.buttons[0]);
    if(markup.includes("&supportRevision=4&supportGroup=ratings#support-day")!==link ||
      markup.includes("CSAT · 3,5/5 · 2 lượt")!==link) throw Error("rating source");
  }
});

Deno.test("Owner CSAT requires the matching sample size", () => {
  if (
    ratingLine(3.5, 2) !== "CSAT · 3,5/5 · 2 lượt đánh giá theo ngày chấm" ||
    ratingLine(null, 0) !== "CSAT · Chưa có đánh giá" ||
    [
      ratingLine(null, undefined),
      ratingLine(4, 0),
      ratingLine(6, 1),
      ratingLine(null, 1),
    ]
      .some((line) => line !== "CSAT · Chưa đủ dữ liệu")
  ) throw Error("rating coverage");
});

Deno.test("Owner bot delivery distinguishes missing, zero and inconsistent partitions", () => {
  const counts = { queued: 0, pending: 0, unknown: 0, suppressed: 0, total: 0 };
  if (
    !replyDeliveryLine(counts).includes("Chờ gửi 0") ||
    !replyDeliveryLine().includes("Chưa có dữ liệu") ||
    replyDeliveryLine({ ...counts, pending: 1 }) !== replyDeliveryLine() ||
    replyDeliveryLine({ ...counts, pending: -1, queued: 1 }) !==
      replyDeliveryLine()
  ) throw Error("delivery counts");
});

Deno.test("owner separates verified work from the invitation cohort", () => {
  const line = resolutionLine(3, 4, {
    sent: 3, confirmed: 1, unresolved: 1, unknown: 2,
  });
  if (
    !line.includes("đủ điều kiện đo: 3") ||
    !line.includes("Phản hồi đã giải quyết chưa đủ điều kiện tính cho AI: 1") ||
    !line.includes("Trả lời trước 06:00: 2 (66,7%)") ||
    !line.includes("Đã giải quyết: 1 (33,3%) · Chưa giải quyết: 1 (33,3%) · Chưa trả lời: 1 (33,3%)") ||
    !line.includes("chưa rõ có gửi lời mời: 2")
  ) throw Error("mixed feedback cohorts");
});

Deno.test("Owner checks daily feedback before publishing same-day invitation rates", async () => {
  const invitations = {sent:3,confirmed:1,unresolved:1,rated:1,unknown:0};
  for (const [patch, badVote, badRating] of [
    [{},false,false], [{confirmed:2},true,false], [{unresolved:2},true,false],
    [{rated:3},false,true], [{rated:0},false,false], [{rated:2},false,false],
  ] as const) {
    const f=fixture("ok",{csat:3.5,ratingCount:2,verifiedCases:1,resolved:1,unresolved:1,
      invitationCounts:{...invitations,...patch}});
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text=f.sends[0], rated={...invitations,...patch}.rated;
    if (!text.includes("CSAT · 3,5/5 · 2 lượt đánh giá theo ngày chấm") ||
      !text.includes("Phiếu AI được khách xác nhận đủ điều kiện đo: 1") ||
      text.includes("Trả lời trước 06:00:") === badVote ||
      text.includes("Chấm sao theo lời mời trước 06:00 · " + rated + " (") === badRating ||
      text.includes("Đánh giá ngoài nhóm lời mời trong ngày: ") !== (!badRating && rated < 2)) {
      throw Error("feedback mismatch " + JSON.stringify(patch));
    }
  }
});

Deno.test("rating response uses invitations, independently of votes and resolution", () => {
  const invites = { sent: 3, confirmed: 2, unresolved: 1, unknown: 5 };
  for (const [rated, expected] of [
    [0, "0 (0%)"], [1, "1 (33,3%)"], [3, "3 (100%)"],
    [4, "Chưa có dữ liệu"], [-1, "Chưa có dữ liệu"], [0.5, "Chưa có dữ liệu"],
    [undefined, "Chưa có dữ liệu"],
  ] as const) {
    const line = resolutionLine(1, 7, rated === undefined ? invites : { ...invites, rated });
    if (!line.includes("Chấm sao theo lời mời trước 06:00 · " + expected) ||
      !line.includes("Đã giải quyết: 2 (66,7%)")) throw Error("incorrect invitation rating share");
  }
});

Deno.test("owner never turns missing coverage into zero or silence into success", () => {
  const empty = { sent: 0, confirmed: 0, unresolved: 0, unknown: 0 };
  const zero = resolutionLine(0, 0, empty);
  if (zero.includes("%") || !zero.includes("trong ngày: 0")) {
    throw Error("empty denominator");
  }
  const silence = resolutionLine(0, 0, { ...empty, sent: 2 });
  if (!silence.includes("Đã giải quyết: 0") || !silence.includes("Chưa trả lời: 2 (100%)")) {
    throw Error("silent customer counted as resolved");
  }
  for (const invalid of [undefined, { ...empty, confirmed: 1 }, { ...empty, unknown: -1 }]) {
    const missing = resolutionLine(2, 1, invalid);
    if (missing.split("Chưa có dữ liệu").length !== 3) throw Error("invalid totals");
  }
});

Deno.test("guest reach separates unmatched accounts and pins the source",async()=>{
  for(const linked of [1,-1,0,1.5]){
    const {runtime,sends,buttons,enable}=fixture("ok",{contacts:3,answers:3,supportAccepted:3,
      guestReach:{linked,unlinked:1,replies:3,receipts:0}});
    enable();
    if(await runtime.dispatch()!=="accepted" ||
      sends[0].includes("CSKH · 1 tài khoản VinPoker · 1 tài khoản Telegram có lượt chưa ghép")!==(linked===1) ||
      JSON.stringify(buttons).includes("&supportRevision=1&supportGroup=guests#support-day")!==(linked===1)) throw Error("guest reach");
  }
});

Deno.test("guest counts require a separate receipt for every additional linked account", async () => {
  const privateLookups = { ticket: 2, food: 1, journey: 0, accounts: 1 };
  const telegramServed = { supportOnly: 1, both: 1, lookupOnly: 1 };
  // Three lookup receipts (two Telegram peers) belong to just one VinPoker account.
  // Of two support replies one is unmatched. Only one can prove another account.
  for (const [linked, unlinked, replies, answers, valid] of [
    [1, 1, 2, 2, true], [2, 1, 2, 2, true], [3, 1, 2, 2, false],
    [2, 2, 2, 2, false], [2, 2, 3, 2, true], [1, 1, 2, 3, false],
    [1, 1, 1, 1, false], [0, 1, 2, 2, false],
  ] as const) {
    const f = fixture("ok", { privateLookups, telegramServed, answers, revision: 4,
      guestReach: { linked, unlinked, replies, receipts: 3 } });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text = f.sends[0], buttons = JSON.stringify(f.buttons);
    if (text.includes("CSKH và tra cứu · " + linked + " tài khoản VinPoker") !== valid ||
        buttons.includes("&supportRevision=4&supportGroup=guests#support-day") !== valid ||
        text.includes("Tài khoản VinPoker đã phục vụ · Cần đối soát") === valid ||
        !buttons.includes("&supportGroup=lookups#support-day")) throw Error([linked,unlinked,replies,answers].join("/"));
  }
});

Deno.test("lookup-only guest counts cannot include unsupported replies", async () => {
  for (const replies of [0, 1]) {
    const f = fixture("ok", { answers: 0, privateLookups: { ticket: 2, food: 0, journey: 0, accounts: 1 },
      telegramServed: { supportOnly: 0, both: 0, lookupOnly: 2 },
      guestReach: { linked: 1, unlinked: 0, replies, receipts: 2 } });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted" ||
        JSON.stringify(f.buttons).includes("&supportGroup=guests#support-day") !== (replies === 0)) throw Error("lookup only");
  }
});

Deno.test("club cutoff cannot lose new AI requests among carried work", async () => {
  for (const aiOpen of [0, 1, 2, 3]) {
    const f = fixture("ok", { waiting: 1, assigned: 0, opened: 1, closed: 0, verifiedCases: 0,
      queue: { opening: 0, backlog: 1, carried: 0, oldestSeconds: 90, aiOpen, aiReview: 1,
        staffRequests: 1, intakeTotal: 3, intakeStaff: 1, intakeVerified: 0, intakeUnknown: 0, intakeOpen: 2 } });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text = f.sends[0], keyboard = JSON.stringify(f.buttons);
    if (text.includes("Tồn toàn CLB lúc 06:00: Cần đối soát") !== (aiOpen < 2) ||
        text.includes("Tồn toàn CLB lúc 06:00: " + (1 + aiOpen)) !== (aiOpen >= 2) ||
        keyboard.includes("&supportGroup=club-open#") !== (aiOpen >= 2) ||
        !keyboard.includes("&supportGroup=backlog#") || !keyboard.includes("&supportGroup=case-open#"))
      throw Error("inconsistent open work " + aiOpen);
  }
});

Deno.test("club cutoff includes AI backlog even with no staff tickets",async()=>{
  for(const ai of [3,-1]) {
    const {runtime,sends,buttons,enable}=fixture("ok",{waiting:0,assigned:0,opened:0,closed:0,
      queue:{opening:0,backlog:0,carried:0,oldestSeconds:null,aiOpen:ai,aiReview:1}});
    enable();
    if(await runtime.dispatch()!=="accepted" ||
      sends[0].includes("Tồn toàn CLB lúc 06:00: 3 · AI 3 · Nhân viên 0 · Cần kiểm tra riêng 1")!==(ai===3) ||
      JSON.stringify(buttons).includes("supportGroup=club-open")!==(ai===3)) throw Error("club cutoff");
  }
});

Deno.test("separate club review shortcut never labels unverified cases as open",async()=>{
  for (const [aiOpen,aiReview] of [[0,1],[3,2],[3,0],[0,0],[3,-1]]) {
    const f=fixture("ok",{revision:4,waiting:0,assigned:0,opened:0,closed:0,
      queue:{opening:0,backlog:0,carried:0,oldestSeconds:null,aiOpen,aiReview}});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
    const keyboard=JSON.stringify(f.buttons);
    if(keyboard.includes("supportRevision=4&supportGroup=club-review#support-day")!==(aiReview>0) ||
      keyboard.includes("Cần kiểm tra riêng · "+aiReview)!==(aiReview>0) ||
      keyboard.includes("supportGroup=club-open")!==(aiOpen>0 && aiReview>=0)) throw Error("review shortcut");
  }
});

Deno.test("owner backlog keeps old work distinct from fresh requests", () => {
  const queue = { opening: 4, backlog: 3, carried: 2, oldestSeconds: 90060 };
  const line = queueLine(queue, 2, 3, 1, 2);
  if (
    !line.includes("Tồn đầu ngày: 4 · Còn tồn lúc 06:00: 3") ||
    !line.includes("từ trước ngày báo cáo: 2") ||
    !line.includes("25 giờ 1 phút")
  ) throw Error("case cohort mismatch");
  if (!queueLine({ ...queue, oldestSeconds: 59 }, 2, 3, 1, 2).includes("dưới 1 phút")) {
    throw Error("waiting time rounded away");
  }
  if (queueLine({ ...queue, oldestSeconds: null }, 2, 3, 0, 3).includes("lâu nhất")) {
    throw Error("assigned cases counted as waiting");
  }
});

Deno.test("owner queue excludes missing and impossible totals", () => {
  const queue = { opening: 4, backlog: 3, carried: 2, oldestSeconds: null };
  for (const bad of [undefined, { ...queue, opening: 5 }, { ...queue, carried: 0 },
    { ...queue, carried: 4 }, { ...queue, backlog: 2 }]) {
    if (!queueLine(bad, 2, 3, 1, 2).includes("Chưa đủ dữ liệu")) {
      throw Error("invalid queue shown");
    }
  }
  if (!queueLine(queue, 2, 3, 1, 2).includes("Chờ nhận lâu nhất: Chưa có dữ liệu")) {
    throw Error("missing age became zero");
  }
});

Deno.test("large Owner report keeps the queue, case evidence and link in one protected send", async () => {
  const n = 1_000_000_000_000_000;
  const period = { eligible: n, returned: n };
  const large = {
    name: "A" + "🎯".repeat(60),
    contacts: n, opened: 2 * n, closed: 2 * n, waiting: n, assigned: n,
    closedForRelink: n, uncertain: n, answers: 4 * n, resolved: n, unresolved: n,
    verifiedCases: n, invitationCounts: { sent: 3 * n, confirmed: n, unresolved: n, unknown: n, rated: n },
    queue: { opening: 2 * n, backlog: 2 * n, carried: n, oldestSeconds: 90000,
      staffRequests: n, intakeTotal: 4 * n, intakeVerified: n, intakeStaff: n, intakeOpen: n, intakeUnknown: n },
    replyDelivery: { total: 4 * n, queued: n, pending: n, unknown: n, suppressed: n },
    telegramReach: { privateReplies: n, privatePeers: n, channelPosts: n },
    privateCampaigns: { accepted: n, accounts: n, responded: n },
    returns: { 7: period, 30: period, 90: period },
    effort: { cases: 2 * n, samples: n, savedSeconds: n, seconds: { manual: 3*n, handling: n, rework: n } },
    modelCosts: { calls: 2 * n, settled: n, actual: "9".repeat(32), held: "9".repeat(32) },
    orders: 5 * n, players: n, botOrders: n, reentries: 4 * n, paidOrders: 5 * n,
    seatCheck: { botPaid: n, seated: n, waiting: n, review: n, closed: n, refunded: n },
    rooms: n, nights: n, rides: n, bookingReview: 4 * n,
    bookingSupport: { total: 4 * n, open: n, closed: n, none: n, missing: n },
    bundles: { confirmed: n, partial: n, review: n, expired: n, cancelled: n, undated: n },
    serviceUsage: { accounts: n, rooms: n, rides: n },
    cancellations: { opening: n, received: 2 * n, approved: n, declined: n, pending: n, nights: n, rides: 0 },
    foodCreated: n, foodPaid: n, foodShipped: n, foodCancelled: n, csat: 4.5, ratingCount: n,
  };
  const amounts = { sales: n, reversals: n, priorPeriodReversals: n, orders:{paid:n,cancelled:n,prior:n} };
  const margin = { cost: n, difference: -n };
  const measured = {
    tourCohort: { guests: n, registrations: n, attended: n },
    foodRevenue: { bot: 0, assisted: 0, breakdown: { bot: amounts, assisted: amounts } },
    foodMargins: { bot: margin, assisted: margin },
    campaignRegistrations: { accounts: n, orders: n, reentries: 0 },
    slaAtClose: Object.fromEntries(["support", "floor", "cashier", "service", "security", "tracker"].map(dept =>
      [dept, { late: n / 4, within: 0, unrated: 0, replied: dept === "support" ? n / 2 : 0 }])),
  };
  for (const backlog of [undefined, { aiOpen: 2*n, aiReview: n }]) for (const extra of [undefined, measured]) {
    const crowded = fixture("ok", {
      ...large,
      ...extra,
      privateLookups: { ticket: n, food: n, journey: n, accounts: n },
      telegramServed: { supportOnly: 0, both: n, lookupOnly: n },
      reminderDelivery: { accepted: n, suppressed: n, unknown: n, pending: n },
      queue: { ...large.queue, ...backlog, intakeStaffOpen: n, intakeStaffClosed: 0,
        conversations: { count: 2*n, turns: n },
        intakeUsage: { cases: 4*n, verified: n, without: 2*n, pending: 0,
          verifiedPending: 0, micros: String(4*n), verifiedMicros: String(n) },
        directTurns: { turns: n, threads: n, pending: 0, micros: String(4*n),
          usage: { without: 2*n, unknown: 0, verifiedPending: 0, verifiedMicros: String(n) } },
        complaints: n, waitingComplaints: n, unclassified: n, reopenEligible: n, reopened: n, reopenExcluded: n },
      botSeats: { seated: 0, waiting: n, review: 0, closed: 0, refunded: 0 },
      flightReview: { pending: n, bot: n },
      entryCheckins: { people: n, visits: n },
      roomAllotment: { matched: true, capacity: n, reserved: n, percent: 100 },
      foodCreated: 3 * n, foodPaid: 2 * n, foodWork: { open: n, paidOpen: n },
    });
    crowded.enable();
    if (await crowded.runtime.dispatch() !== "accepted" || crowded.sends.length !== 1) throw Error("compact send");
    if(!JSON.stringify(crowded.buttons[0]).includes("&supportRevision=1&supportGroup=campaign#support-day"))
      throw Error("compact campaign link");
    const compact = crowded.sends[0];
    if (!compact.includes("Ghế lúc báo cáo · Lượt tạo trong ngày thu đủ trước 06:00, chưa trừ hoàn tiền " + 5*n))
      throw Error("compact seat cohort");
    if (compact.indexOf("Còn mở phía AI:")<0 || compact.indexOf("Còn mở phía AI:")>compact.indexOf("Hạn phản hồi lúc 06:00"))
      throw Error("missing core intake in compact report");
    if (!backlog && compact.includes("Tồn toàn CLB lúc 06:00:")) throw Error("invented AI backlog");
    if (compact.length > 4096 || !compact.endsWith("&supportRevision=1#support-day") ||
      !compact.includes("Xem báo cáo đầy đủ trên web.")) throw Error("compact link");
    for (const marker of [
      "Telegram đã nhận phản hồi cho " + 2*n + " tài khoản",
      backlog ? "Tồn toàn CLB lúc 06:00: " + 4*n + " · AI " + 2*n + " · Nhân viên " + 2*n + " · Cần kiểm tra riêng " + n
        : "Chờ nhận: " + n + " · Đang xử lý: " + n,
      ...(!extra ? ["Model Telegram gồm hỏi tiếp · USD bình quân · Hội thoại 0,000004 · Yêu cầu 0,000002 · AI giải quyết có xác nhận 0,000001 · Không gọi model 50%"] : []),
      costLine(large.modelCosts),
      "Bot tạo trong ngày (kể cả hủy) · " + (6 * n) + " đơn · Trong đó F&B " + (3 * n) +
        " · Đăng ký " + n + " · Phòng " + n + " · Xe " + n,
      ...(extra ? [
        "Doanh thu F&B theo nguồn tạo đơn",
        "Chưa trừ chi phí AI và vận hành",
        "Hạn phản hồi lúc 06:00 · " + (1.5 * n) + " chờ phản hồi đầu · " + (1.5 * n) + " quá hạn",
        "Theo dõi giải " + n / 4,
      ] : ["Hạn phản hồi lúc 06:00 · Chưa đủ dữ liệu"]),
      "Tiết kiệm ước tính", "Thủ công ước tính",
      "Chờ ghế " + n + " · Cần kiểm tra " + n,
      "đăng ký cần kiểm tra · Bot tạo " + n,
      "Tin nhân viên chưa rõ kết quả: " + n,
      "Tin bot trong ngày lúc 06:00 · Chờ gửi " + n + " · Chờ biên nhận " + n + " · Chưa rõ kết quả " + n,
      "Lời nhắc lịch giải · Telegram nhận " + n + " · Chặn " + n + " · Chưa rõ " + n + " · Đang xử lý lúc 06:00 " + n,
      "Yêu cầu độc lập qua Telegram: " + 4 * n,
      "Khiếu nại còn mở lúc 06:00 · " + n,
      "Đơn cần kiểm tra khi xác nhận: " + 4 * n,
      "Chưa giao và chưa hủy lúc 06:00: " + n + " · Trong đó đã thu " + n,
      "Còn chờ " + n,
      "Một phần " + n + " · Cần kiểm tra " + n,
      bookingSupportLine(large.bookingSupport, large.bookingReview),
      "Thiếu thời điểm xử lý · " + n + " hành trình toàn CLB chưa phân bổ theo ngày",
    ]) if (compact.split(marker).length !== 2) throw Error("lost or repeated " + marker);
  }
  // Daily votes and stars may include replies to earlier invitations.
  for (const [confirmed, rated, vote, stars] of [
    [1, 2, "1 (25%)", "2 (50%)"], [0, 0, "0 (0%)", "0 (0%)"],
    [4, 1, "Chưa đủ dữ liệu", "1 (25%)"], [1, 5, "1 (25%)", "Chưa đủ dữ liệu"],
  ] as const) {
    const day = fixture("ok", { ...large,
      invitationCounts: { sent: 4, confirmed, unresolved: 1, unknown: 2, rated },
    });
    day.enable();
    if (await day.runtime.dispatch() !== "accepted" || day.sends.length !== 1) throw Error("survey dispatch");
    const text = day.sends[0];
    const rates = "4 lời mời trong ngày · Trước 06:00 · Khách xác nhận đã giải quyết " + vote + " · Chấm sao " + stars;
    if (text.length > 4096 || text.split(rates).length !== 2 || text.includes("Lời mời phản hồi trong ngày:") ||
      !text.endsWith("&supportRevision=1#support-day")) throw Error("compact invitation cohort " + rates);
  }
  for (const sent of [0, -1, undefined]) {
    const day = fixture("ok", { ...large,
      invitationCounts: { sent, confirmed: 0, unresolved: 0, unknown: 2, rated: 0 },
    });
    day.enable();
    if (await day.runtime.dispatch() !== "accepted" || day.sends.length !== 1 ||
      day.sends[0].includes("lời mời trong ngày · Trước 06:00")) throw Error("missing denominator");
  }
  const emptyDelivery = { total: 1, queued: 0, pending: 0, unknown: 0, suppressed: 0 };
  for (const field of ["queued", "pending", "unknown"] as const) {
    const replyDelivery = { ...emptyDelivery, [field]: 1 };
    const daily = fixture("ok", { ...large, ...measured, replyDelivery });
    daily.enable();
    if (await daily.runtime.dispatch() !== "accepted" || daily.sends.length !== 1) throw Error(field);
    const message = daily.sends[0];
    if (message.length > 4096 || message.split(replyDeliveryLine(replyDelivery)).length !== 2 ||
      !message.endsWith("&supportRevision=1#support-day")) throw Error("delivery priority " + field);
  }
  const incomplete = fixture("ok", { ...large, bookingSupport: undefined });
  incomplete.enable();
  await incomplete.runtime.dispatch();
  if (incomplete.sends[0]?.split("Hỗ trợ hành trình · Chưa có dữ liệu").length !== 2 ||
      incomplete.sends[0].includes("Chưa có phiếu 0")) throw Error("missing ticket data reported as zero");
  // A pending opening cannot turn into a verified no-model percentage.
  for (const [turns, expected] of [[0, "Chờ đối soát"], [1, null]] as const) {
    const daily = fixture("ok", {
      ...large, queue: { ...large.queue,
        intakeUsage: { cases: 4*n, verified: n, without: n, pending: n, verifiedPending: 0,
          micros: null, verifiedMicros: String(n) },
        conversations: { count: 2*n, turns },
      },
    });
    daily.enable();
    await daily.runtime.dispatch();
    const line = daily.sends[0].split("\n").find(s => s.startsWith("Model Telegram"));
    if (expected ? line !== "Model Telegram · USD bình quân · Hội thoại Chờ đối soát · Yêu cầu Chờ đối soát · AI giải quyết có xác nhận 0,000001 · Không gọi model " + expected : !!line)
      throw Error("missing or inconsistent conversation cohort");
  }
  const { runtime, sends, enable } = fixture("ok", large);
  enable();
  if (await runtime.dispatch() !== "accepted" || sends.length !== 1) throw Error("receipt");
  const text = sends[0];
  if (text.length > 4096) throw Error("oversized digest " + text.length);
  for (const alert of [
    costLine(large.modelCosts),
    "CSAT · 4,5/5 · " + n + " lượt đánh giá",
    "Chiến dịch gửi riêng · " + n + " tin cho " + n + " tài khoản VinPoker",
    "Phản hồi trực tiếp trước 06:00 · " + n + "/" + n + " · 100%",
    "Yêu cầu độc lập qua Telegram: " + 4 * n,
    "Tin nhân viên chưa rõ kết quả: " + n,
    "Đơn cần kiểm tra khi xác nhận: " + 4 * n,
    "Một phần " + n + " · Cần kiểm tra " + n,
  ]) {
    if (text.split(alert).length !== 2) throw Error("missing or duplicate alert " + alert);
  }
  if (!text.includes("Đóng góp tài chính · Chưa có số đối soát trong bản tin")) {
    throw Error("missing financial coverage in long report");
  }
  if (
    /[\ud800-\udfff]/u.test(text) || !text.includes("Tồn đầu ngày: " + 2 * n) ||
    !text.includes("đủ điều kiện đo: " + n) || !text.includes("Bot tạo: " + n) || !text.includes("Còn chờ " + n) ||
    !text.endsWith("club=92000000-0000-4000-8000-000000000001&date=2026-12-01&supportRevision=1#support-day")
  ) throw Error("digest length " + text.length + " unpaired surrogate " + /[\ud800-\udfff]/u.test(text));
});

Deno.test("Owner keeps tournament start cohorts separate from daily orders and withholds invalid groups", async () => {
  for (const [tourCohort, expected] of [
    [{ guests: 2, registrations: 3, attended: 1 }, "2 khách · 3 đăng ký · 1 khách đã đến"],
    [{ guests: 0, registrations: 0, attended: 0 }, "0 khách · 0 đăng ký · 0 khách đã đến"],
    [{ guests: 2, registrations: 1, attended: 1 }, "Cần đối chiếu"],
    [{ guests: 0, registrations: 1, attended: 0 }, "Cần đối chiếu"],
    [{ guests: 1, registrations: 2, attended: 2 }, "Cần đối chiếu"],
    [{ guests: 1, registrations: 2, attended: -1 }, "Cần đối chiếu"],
    [{ review: true }, "Cần đối chiếu"],
    [undefined, null],
  ] as const) {
    const f = fixture("ok", { tourCohort, orders: 1, botOrders: 1 });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted" || f.sends.length !== 1) throw Error("delivery");
    const label = "Qua bot · Giải bắt đầu trong ngày · ";
    const text = f.sends[0];
    if (expected ? text.split(label + expected).length !== 2 : text.includes(label)) throw Error("tour coverage");
    if (!text.includes("Lượt đăng ký tạo trong ngày (kể cả hủy): 1") ||
      !text.endsWith("&supportRevision=1#support-day")) throw Error("daily cohort drift");
  }
});

Deno.test("F&B order counts separate prior cancellations, same-day reversals and new sales", async () => {
  const bot = {sales: 40000, reversals: 110000, priorPeriodReversals: 70000,
    orders:{paid:1,cancelled:2,prior:1}};
  const assisted = {sales:30000,reversals:0,priorPeriodReversals:0,
    orders:{paid:1,cancelled:0,prior:0}};
  const send = async (orders:unknown) => {
    const f = fixture("ok", {foodRevenue:{bot:-70000,assisted:30000,
      breakdown:{bot:{...bot,orders},assisted}}});
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const markup = JSON.stringify(f.buttons[0]);
    if (orders === bot.orders) {
      if (!markup.includes("F&B bot · 2 đơn") || !markup.includes("F&B hỗ trợ · 1 đơn") ||
          !["food-bot","food-staff"].every(group=>markup.includes("&supportRevision=1&supportGroup="+group+"#support-day")))
        throw Error("missing distinct receipts");
    } else if (markup.includes("supportGroup=food-")) throw Error("unverified orders linked");
    return f.sends[0];
  };
  const text = await send(bot.orders);
  if (!text.includes("Bot tạo · Thu 1 đơn 40.000 ₫ · Hủy 2 đơn 110.000 ₫ · Trong đó thu kỳ trước 1 đơn 70.000 ₫ · Còn −70.000 ₫") ||
      !text.includes("Nhân viên tạo có AI hỗ trợ · Thu 1 đơn 30.000 ₫") ||
      !text.includes("Hủy đơn chưa xác nhận đã hoàn tiền")) throw Error("wrong source counts");
  for (const orders of [undefined,null,{}, {paid:Number.MAX_SAFE_INTEGER,cancelled:2,prior:1}, {paid:1,cancelled:2,prior:0},{paid:0,cancelled:2,prior:1},
    {paid:1,cancelled:1,prior:2},{paid:1,cancelled:2,prior:2},{paid:1.5,cancelled:2,prior:1}]) {
    const bad = await send(orders);
    if (bad.includes("70.000 ₫") || !bad.includes("Chưa có số đối soát")) throw Error("inconsistent breakdown");
  }
});

Deno.test("Owner separates retained payments from earlier F&B reversals by source", async () => {
  const bot = { sales: 80000, reversals: 120000, priorPeriodReversals: 90000,
    orders: { paid: 3, cancelled: 3, prior: 2 } };
  const assisted = { sales: 40000, reversals: 25000, priorPeriodReversals: 25000,
    orders: { paid: 1, cancelled: 1, prior: 1 } };
  const f = fixture("ok", { revision: 5, foodCreated: 1, foodPaid: 0,
    foodRevenue: { bot: -40000, assisted: 15000, breakdown: { bot, assisted } } });
  f.enable();
  if (await f.runtime.dispatch() !== "accepted") throw Error("delivery");
  const text = f.sends[0], buttons = JSON.stringify(f.buttons);
  for (const line of [
    "Bot tạo · Thu trong ngày chưa hủy 2 đơn 50.000 ₫ · Hủy cùng ngày 1 đơn 30.000 ₫",
    "Nhân viên tạo có AI hỗ trợ · Thu trong ngày chưa hủy 1 đơn 40.000 ₫ · Hủy cùng ngày 0 đơn 0 ₫",
    "Còn −40.000 ₫", "Còn 15.000 ₫", "Hủy đơn chưa xác nhận đã hoàn tiền",
  ]) if (!text.includes(line)) throw Error("missing " + line);
  if (!buttons.includes("F&B bot · 5 đơn") || !buttons.includes("F&B hỗ trợ · 2 đơn") ||
    !buttons.includes("&supportRevision=5&supportGroup=food-bot#support-day")) throw Error("source count");
});

Deno.test("Owner keeps the payment split with its F&B cutoff and avoids implying a second sale", async () => {
  const empty = { sales: 0, reversals: 0, priorPeriodReversals: 0, orders: {paid:0,cancelled:0,prior:0} };
  const max = Number.MAX_SAFE_INTEGER;
  for (const [paid, cancelled, earlier, sales, reversals, prior, expected] of [
    [1,1,0,40000,40000,0,"0 đơn 0 ₫ · Hủy cùng ngày 1 đơn 40.000 ₫"],
    [0,1,1,0,70000,70000,"Chỉ hủy đơn thu kỳ trước"],
    [2,2,1,max,max,1,"1 đơn 1 ₫ · Hủy cùng ngày 1 đơn 9.007.199.254.740.990 ₫"],
    [1,0,0,20000,0,0,null], [0,0,0,0,0,0,null],
  ] as const) {
    const bot = {sales,reversals,priorPeriodReversals:prior,orders:{paid,cancelled,prior:earlier}};
    const f = fixture("ok", { foodRevenue:{bot:sales-reversals,assisted:0,breakdown:{bot,assisted:empty}} });
    f.enable();
    await f.runtime.dispatch();
    const text = f.sends[0];
    const head = "F&B · Đối chiếu đơn thu trong ngày lúc 06:00";
    const prefix = paid ? "Thu trong ngày chưa hủy " : "";
    if (expected ? !text.includes(head + "\nBot tạo · " + prefix + expected) :
      text.includes(head)) throw Error("wrong F&B cohort " + expected);
  }
});

Deno.test("Owner F&B split follows source receipts across mixed payment windows", async () => {
  // Each order is retained, paid and cancelled today, or paid previously and cancelled today.
  const amounts = [0, 13000, 37000];
  for (let combination = 0; combination < 27; combination++) {
    const orders = amounts.map((amount, i) => ({ amount, state: Math.floor(combination / 3 ** i) % 3 }));
    const sum = (group: typeof orders) => group.reduce((total, item) => total + item.amount, 0);
    const kept = orders.filter(o => o.state === 0), voided = orders.filter(o => o.state === 1);
    const earlier = orders.filter(o => o.state === 2), paid = orders.filter(o => o.state !== 2);
    const cancelled = orders.filter(o => o.state !== 0);
    const row = { sales:sum(paid), reversals:sum(cancelled), priorPeriodReversals:sum(earlier),
      orders:{ paid:paid.length, cancelled:cancelled.length, prior:earlier.length } };
    const net = sum(kept) - sum(earlier);
    const f = fixture("ok", {revision:9,
      foodRevenue:{ bot:net, assisted:net, breakdown:{bot:row,assisted:row} } });
    f.enable();
    await f.runtime.dispatch();
    const text = f.sends[0], links = JSON.stringify(f.buttons);
    if (text.length > 4096 || !["bot","staff"].every(key =>
      links.includes("&supportRevision=9&supportGroup=food-" + key + "#support-day"))) throw Error("source links");
    const line = !paid.length ? "Chỉ hủy đơn thu kỳ trước" :
      "Thu trong ngày chưa hủy " + kept.length + " đơn " + sum(kept).toLocaleString("vi-VN") +
      " ₫ · Hủy cùng ngày " + voided.length + " đơn " + sum(voided).toLocaleString("vi-VN") + " ₫";
    for (const source of ["Bot tạo","Nhân viên tạo có AI hỗ trợ"]) {
      if (text.includes(source + " · " + line) !== !!cancelled.length) throw Error("window " + combination);
    }
  }
});

Deno.test("Owner requires matching F&B cost direction even when the difference adds up", async () => {
  const empty = { sales: 0, reversals: 0, priorPeriodReversals: 0 };
  const none = { paid: 0, cancelled: 0, prior: 0 };
  for (const [orders, cost, valid] of [
    [none, 1, false], [none, -1, false], [none, 0, true],
    [{paid:1,cancelled:1,prior:0}, -1, false],
    [{paid:1,cancelled:1,prior:0}, 15000, true],
    [{paid:0,cancelled:1,prior:1}, 1, false],
    [{paid:0,cancelled:1,prior:1}, -9000, true],
    [{paid:1,cancelled:1,prior:1}, -9000, true],
    [{paid:1,cancelled:1,prior:1}, 9000, true],
  ] as const) {
    for (const source of ["bot","assisted"]) {
      const idle = { ...empty, orders: none }, zero = { cost: 0, difference: 0 };
      const f = fixture("ok", {
        foodRevenue: { bot: 0, assisted: 0, breakdown: { bot: idle, assisted: idle, [source]: { ...empty, orders } } },
        foodMargins: { bot: zero, assisted: zero, [source]: { cost, difference: -cost } },
      });
      f.enable();
      if (await f.runtime.dispatch() !== "accepted") throw Error("delivery");
      const text = f.sends[0];
      if (text.includes("Giá vốn sau hoàn") !== valid || text.includes("Chênh lệch") !== valid ||
        !text.includes("Còn 0 ₫") || text.includes("Chưa đối chiếu được giá vốn F&B") === valid) {
        throw Error("incorrect cost for " + source + " " + JSON.stringify({ orders, cost }));
      }
    }
  }
});

Deno.test("Daily food exceptions keep club totals separate from AI attribution", async () => {
  const row = { sales: 0, reversals: 0, priorPeriodReversals: 0 };
  const zero = { cost: 0, difference: 0 };
  const foodRevenue = { bot: 0, assisted: 0, breakdown: { bot: row, assisted: row } };
  const label = "F&B toàn CLB trong ngày · Đơn tặng ";
  for (const counts of [{comp:2,below:3,total:5},{comp:0,below:0,total:0},undefined,
    {comp:1,below:2,total:4},{comp:-1,below:2,total:1},{comp:0.5,below:0.5,total:1}]) {
    for (const valid of [false,true]) {
      const f=fixture("ok",{foodRevenue,foodMargins:valid?{bot:zero,assisted:zero}:undefined,foodSupportCounts:counts});
      f.enable();
      if(await f.runtime.dispatch()!=="accepted") throw Error("delivery");
      const text=f.sends[0];
      if(valid && counts && (counts.total===5 || counts.total===0)) {
        if(text.split(label+counts.comp+" · Đơn bán dưới giá vốn "+counts.below).length!==2 ||
          !text.includes("Không phân bổ vào giải")) throw Error("missing daily food counts");
      } else if(text.includes(label)) throw Error("unverified daily food counts");
    }
  }
});

Deno.test("Owner shows signed costs and differences only with both reconciled sources", async () => {
  const breakdown = {
    bot: { sales: 0, reversals: 70000, priorPeriodReversals: 70000 },
    assisted: { sales: 30000, reversals: 0, priorPeriodReversals: 0 },
  };
  const bot = { cost: -10000, difference: -60000 };
  const assisted = { cost: 19000, difference: 11000 };
  for (const margins of [
    { bot, assisted }, undefined, null, { bot }, { assisted }, { bot: null, assisted },
    { bot: { ...bot, cost: "−10000" }, assisted }, { bot: { ...bot, cost: 10000 }, assisted },
    { bot, assisted: { ...assisted, difference: 11001 } },
    { bot, assisted: { cost: 19000.5, difference: 10999.5 } },
    { bot, assisted: { cost: 1e16, difference: 30000 - 1e16 } },
  ]) {
    const f = fixture("ok", { foodRevenue: { bot: -70000, assisted: 30000, breakdown }, foodMargins: margins });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted" || f.sends.length !== 1) throw Error("delivery");
    const text = f.sends[0];
    if (!text.includes("Còn −70.000 ₫") || !text.includes("Còn 30.000 ₫") ||
      !text.endsWith("&supportRevision=1#support-day") || text.length > 4096) throw Error("lost receipts");
    if (margins?.bot === bot && margins.assisted === assisted) {
      for (const part of [
        "Bot tạo · Giá vốn sau hoàn −10.000 ₫ · Chênh lệch −60.000 ₫",
        "Nhân viên tạo có AI hỗ trợ · Giá vốn sau hoàn 19.000 ₫ · Chênh lệch 11.000 ₫",
        "Chưa trừ chi phí AI và vận hành",
      ]) if (!text.includes(part)) throw Error("missing signed food margin");
    } else if (!text.includes("Chưa đối chiếu được giá vốn F&B") || text.includes("Chênh lệch")) {
      throw Error("unverified margin");
    }
  }
  for (const revenue of [undefined, {bot:-70000,assisted:30000}, {bot:-70000,assisted:30000,breakdown:null}]) {
    const f=fixture("ok",{foodRevenue:revenue,foodMargins:{bot,assisted}});
    f.enable();
    await f.runtime.dispatch();
    if (f.sends[0].includes("Giá vốn sau hoàn")) throw Error("margin without receipts");
  }
});

Deno.test("Owner distinguishes cancelled sales from no receipts and isolates prior-period deductions", async () => {
  const bot = { sales:0, reversals:15000, priorPeriodReversals:15000 };
  const assisted = { sales:30000, reversals:30000, priorPeriodReversals:0 };
  for (const breakdown of [
    { bot, assisted }, null, { bot }, { bot:{...bot,sales:1}, assisted },
    { bot:{...bot,priorPeriodReversals:1}, assisted },
    { bot:{...bot,priorPeriodReversals:15001}, assisted },
    { bot, assisted:{...assisted,sales:-1,reversals:-1} },
    { bot, assisted:{...assisted,sales:"30000"} },
  ]) {
    const f=fixture("ok",{foodRevenue:{bot:-15000,assisted:0,breakdown}});
    f.enable();
    await f.runtime.dispatch();
    const text=f.sends[0];
    if (breakdown?.bot===bot && breakdown?.assisted===assisted) {
      for (const line of [
        "Bot tạo · Thu 0 ₫ · Hủy 15.000 ₫ · Trong đó thu kỳ trước 15.000 ₫ · Còn −15.000 ₫",
        "Nhân viên tạo có AI hỗ trợ · Thu 30.000 ₫ · Hủy 30.000 ₫ · Trong đó thu kỳ trước 0 ₫ · Còn 0 ₫",
        "Hủy đơn chưa xác nhận đã hoàn tiền",
      ]) if (!text.includes(line)) throw Error("missing cancellation breakdown");
    } else if (!text.includes("Chưa có số đối soát") || text.includes("15.000 ₫")) throw Error("invalid breakdown");
  }
});

Deno.test("Owner reports separate signed F&B receipts after cancellations only for a complete pair", async () => {
  for (const [foodRevenue, expected] of [
    [{ bot: -40000, assisted: 130000 }, "Bot tạo −40.000 ₫ · Nhân viên tạo có AI hỗ trợ 130.000 ₫"],
    [{ bot: 0, assisted: 0 }, "Bot tạo 0 ₫ · Nhân viên tạo có AI hỗ trợ 0 ₫"],
    [{ bot: 90000 }, null],
    [{ bot: 1.5, assisted: 100 }, null],
    [{ bot: "90000", assisted: 100 }, null],
    [{ bot: 100, assisted: Number.MAX_SAFE_INTEGER + 1 }, null],
  ] as const) {
    const f = fixture("ok", { foodRevenue });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted" || f.sends.length !== 1) throw Error("send");
    const text = f.sends[0];
    const label = "Doanh thu F&B sau giảm trừ do hủy · ";
    if (expected ? !text.includes(label + expected) || text.includes("Chưa có số đối soát")
      : text.includes(label) || !text.includes("Chưa có số đối soát")) throw Error("F&B coverage");
    if (!text.endsWith("&supportRevision=1#support-day")) throw Error("revision");
  }
});

Deno.test("Owner distinguishes the bot share of registrations from financial contribution", async () => {
  for (const [orders, botOrders, expected] of [
    [6, 3, "3/6 (50%)"], [3, 1, "1/3 (33,3%)"], [2, 0, "0/2 (0%)"],
    [0, 0, "Không áp dụng"], [undefined, 0, "Chưa đủ dữ liệu"],
    [4, undefined, "Chưa đủ dữ liệu"], [1, 2, "Cần đối soát"], [0, -1, "Cần đối soát"],
  ] as const) {
    const { runtime, sends, enable } = fixture("ok", { orders, botOrders, players: 1, rides: 7 });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("owner delivery");
    const text = sends[0];
    const label = "Tỷ trọng đăng ký qua bot · ";
    if (text.split(label).length !== 2 || !text.includes(label + expected) ||
      !text.includes("Đóng góp tài chính · Chưa có số đối soát trong bản tin") ||
      text.length > 4096) throw Error("registration cohort " + expected);
  }
});

Deno.test("owner text preserves the complete link and summary at the Telegram limit", () => {
  const link = "https://vinpoker.vercel.app/club/admin/daily-digest?club=test&date=2026-12-01";
  const summary = ["CLB", "Bản 1", "Chờ nhận: 12"];
  const available = 4096 - [...summary, "", link].join("\n").length;
  const full = ownerMessage(summary, ["a".repeat(available)], link);
  const short = ownerMessage(summary, ["a".repeat(available + 1)], link);
  const withHistory = ownerMessage(summary, ["a".repeat(available)], link, ["7 ngày"]);
  if (withHistory !== full) throw Error("history displaced daily metrics");
  if (full.length !== 4096 || !full.endsWith(link) ||
    short !== [...summary, "Xem báo cáo đầy đủ trên web.", link].join("\n")) {
    throw Error("digest split or truncated");
  }
});

Deno.test("a full summary keeps exactly one complete cost cohort when only compact averages fit", () => {
  const link = "https://example.test/report";
  const costs = { full: "detailed ".repeat(100), compact: "three rates with their cohort" };
  const summary = ["Owner", "day", "x".repeat(3900)];
  const text = ownerMessage(summary, ["y".repeat(200)], link, [], [], [], costs);
  if (text.length > 4096 || text.split(costs.compact).length !== 2 ||
      text.includes("detailed") || !text.endsWith(link)) throw Error("wrong compact rates");
  const full = ownerMessage(["Owner", "day"], ["detail"], link, [], [], [], costs);
  if (full.split(costs.full).length !== 2 || full.includes(costs.compact)) throw Error("repeated rates");
});

Deno.test("owner retains complete metric groups that fit when other groups overflow", () => {
  const link = "https://vinpoker.vercel.app/club/admin/daily-digest?date=2026-12-01&supportRevision=1";
  const summary = ["CLB", "Bản 1", "Chờ nhận: 12"];
  const survey = "CSAT · 4/5 · 2 lượt đánh giá";
  const campaign = "Chiến dịch gửi riêng · 10 tin cho 8 tài khoản\nPhản hồi · 4/8";
  const message = ownerMessage(summary, [survey, "x".repeat(4096), campaign], link, ["7 ngày"]);
  if (message !== [...summary, survey, campaign, "Xem báo cáo đầy đủ trên web.", link].join("\n")) {
    throw Error("dropped metrics that fit");
  }
});

Deno.test("owner sees reconciled cancellation work before service details", async () => {
  const base = { opening: 2, received: 3, approved: 2, declined: 1, pending: 2, nights: 3, rides: 1 };
  for (const patch of [{}, { pending: 0 }, { approved: -1, pending: 5 },
    { rides: 3 }, { nights: 33 }, { nights: null }, { received: "3" }]) {
    const { runtime, enable, sends } = fixture("ok", { cancellations: { ...base, ...patch } });
    enable();
    await runtime.dispatch();
    const text = sends[0];
    if (Object.keys(patch).length) {
      if (!text.includes("Hủy phòng và xe · Cần đối soát") || text.includes("Đã trả vào tồn")) {
        throw Error("inconsistent cancellation counts published");
      }
    } else if (!text.includes("Còn chờ 2") || !text.includes("Đã trả vào tồn: 3 đêm") ||
      text.indexOf("Còn chờ 2") > text.indexOf("Đơn cần kiểm tra khi xác nhận")) {
      throw Error("pending work missing from summary");
    }
  }
});

Deno.test("food work counts overlapping milestones without double subtraction", async () => {
  for (const [foodWork, expected] of [
    [{ open: 2, paidOpen: 1 }, "Chưa giao và chưa hủy lúc 06:00: 2 · Trong đó đã thu 1"],
    [{ open: 0, paidOpen: 0 }, "F&B · Cần đối soát"],
    [{ open: 2, paidOpen: 0 }, "F&B · Cần đối soát"],
    [undefined, "Chưa giao và chưa hủy lúc 06:00: Chưa có dữ liệu"],
  ] as const) {
    const { runtime, enable, sends } = fixture("ok", {
      foodCreated: 3, foodPaid: 2, foodShipped: 1, foodCancelled: 1, foodWork,
    });
    enable();
    await runtime.dispatch();
    if (!sends[0].includes(expected)) throw Error(expected);
  }
});

Deno.test("owner distinguishes missing bundle sources from zero journeys", async () => {
  const zero = { confirmed: 0, partial: 0, review: 0, expired: 0, cancelled: 0, undated: 0 };
  for (const bundles of [undefined, null, {}, { ...zero, partial: -1 },
    { ...zero, undated: null }, { ...zero, review: 0.5 }, zero]) {
    const { runtime, sends, enable } = fixture("ok", { bundles });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("delivery");
    const expected = bundles === zero
      ? "Đủ 0 · Một phần 0 · Cần kiểm tra 0 · Hết hạn 0 · Đã hủy 0"
      : "Chưa có dữ liệu";
    if (!sends[0].includes("Hành trình kết hợp · " + expected)) throw Error(expected);
  }
});

Deno.test("morning effort keeps half seconds and total hours across staff", () => {
  for (const [savedSeconds, expected] of [
    [59.5, "Tiết kiệm ước tính · 59,5 giây"],
    [60, "Tiết kiệm ước tính · 1 phút"],
    [3600, "Tiết kiệm ước tính · 1 giờ"],
    [-3660.5, "Tốn thêm ước tính · 1 giờ 1 phút 0,5 giây"],
    [90002, "Tiết kiệm ước tính · 25 giờ 2 giây"],
  ] as const) {
    const line = effortLine({ cases: 15, samples: 32, savedSeconds });
    if (!line.startsWith(expected + " · 15 phiếu · 32 mẫu")) throw Error(line);
  }
});

Deno.test("bot initial and re-entry counts reconcile with paid registrations at the same revision",async()=>{
  const good={initial:2,repeat:1,initialPaid:1,repeatPaid:1};
  for(const split of [good,undefined,null,{}, {...good,initial:1}, {...good,repeatPaid:2},
    {...good,initialPaid:0}, {...good,initial:-1}, {...good,repeat:1.5}, {...good,repeat:"1"},
    {...good,initial:1,repeat:2}, {...good,initial:3,repeat:0,repeatPaid:1,initialPaid:1}]) {
    const f=fixture("ok",{revision:4,orders:5,paidOrders:3,botOrders:3,reentries:1,botEntries:split,
      seatCheck:{botPaid:2,seated:1,waiting:1,closed:1,review:0,refunded:0}});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
    const sent=f.sends[0], buttons=JSON.stringify(f.buttons);
    if(sent.includes("Qua bot · Lần đầu 2 (thu đủ 1) · Re-entry 1 (thu đủ 1)")!==(split===good) ||
      buttons.includes("&supportRevision=4&supportGroup=bot-entries#support-day")!==(split===good) ||
      buttons.includes("Đăng ký qua bot · 3")!==(split===good)) throw Error("bot breakdown");
  }
});

Deno.test("paid receipt links separate bot, snapshot, historical assignments and terminal states", async () => {
  for (const [paidOrders,historyVerified] of [[5,2],[5,0],[5,6],[4,1]]) {
    const f=fixture("ok",{revision:4,orders:6,paidOrders,botOrders:3,
      seatCheck:{botPaid:2,seated:1,waiting:1,closed:1,review:1,refunded:1,historyVerified},
      botSeats:{seated:1,waiting:1,closed:0,review:0,refunded:0}});
    f.enable();
    if (await f.runtime.dispatch()!=="accepted") throw Error("dispatch");
    const markup=JSON.stringify(f.buttons[0]);
    for (const [key,label] of Object.entries({paid:"Thu đủ · 5",bot:"Qua bot thu đủ · 2",
      seated:"Có ghế · 1",history:"Từng xếp ghế · 2",refunded:"Đã hoàn · 1",closed:"Đã đóng/hủy · 1"})) {
      const show=paidOrders===5 && (key!=="history" || historyVerified===2);
      if (markup.includes("&supportRevision=4&supportGroup=seat-"+key+"#support-day")!==show ||
          markup.includes(label)!==show) throw Error(key);
    }
  }
});

Deno.test("paid review shortcut is independent of waiting and requires matching receipts", async () => {
  for (const review of [0,1,2]) {
    const { runtime, buttons, enable } = fixture("ok", {
      seatCheck:{botPaid:1,seated:0,waiting:0,closed:0,review,refunded:0},
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const json=JSON.stringify(buttons);
    if (json.includes("Kiểm tra ghế · 1") !== (review===1) || json.includes("seat-waiting") ||
        json.includes("&supportRevision=1&supportGroup=seat-review#support-day") !== (review===1)) throw Error(json);
  }
});

Deno.test("paid waiting shortcut requires a matching paid cohort", async () => {
  for (const waiting of [1,2]) {
    const { runtime, buttons, enable } = fixture("ok", {
      seatCheck:{botPaid:1,seated:0,waiting,closed:0,review:0,refunded:0},
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const json=JSON.stringify(buttons);
    if (json.includes("Chờ ghế · 1") !== (waiting===1) ||
      json.includes("&supportRevision=1&supportGroup=seat-waiting#support-day") !== (waiting===1)) throw Error(json);
  }
});

Deno.test("owner can open the matching report and distinguish live deadlines from cutoff", async () => {
  for (const [waiting, assigned] of [[0, 0], [1, 0], [0, 1]]) {
    const backlog = waiting + assigned;
    const { runtime, sends, buttons, enable } = fixture("ok", {
      waiting, assigned, opened: backlog, closed: 0, revision: 4,
      queue: { opening: 0, backlog, carried: 0, oldestSeconds: waiting ? 3600 : null },
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const url = "https://vinpoker.vercel.app/club/admin/daily-digest?club=92000000-0000-4000-8000-000000000001&date=2026-12-01&supportRevision=4#support-day";
    const expected = { inline_keyboard: [[{ text: "Mở báo cáo CLB", url }],
      ...(backlog ? [[{ text: "Phiếu còn mở · 1", url: url.replace("#", "&supportGroup=backlog#") }]] : [])] };
    if (JSON.stringify(buttons) !== JSON.stringify([expected])) throw Error("report button");
    if (!sends[0].includes(url) ||
      sends[0].includes("Xem hạn phản hồi hiện tại") !== Boolean(backlog)) {
      throw Error("live queue guidance");
    }
  }
});

Deno.test("owner registration rates use orders then paid, never people", async () => {
  for (const [orders, paidOrders, reentries] of [[82, 61, 16], [0, 0, 0], [60, 61, 62]]) {
    const { runtime, sends, enable } = fixture("ok", {
      orders, paidOrders, reentries, players: orders ? 50 : 0, botOrders: 0,
      seatCheck: { seated: paidOrders ? 54 : 0, waiting: paidOrders ? 7 : 0,
        review: 0, closed: 0, refunded: 0, botPaid: 0 },
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("missing digest");
    const line = sends[0].split("\n").find(s => s.startsWith("Trong các lượt tạo trong ngày, thu đủ trước"));
    if (!line) throw Error("missing registration cohort label");
    if (orders === 82) {
      for (const text of ["Lần đầu: 66", "61 (74,4%)", "Có ghế 88,5% · Chờ ghế 11,5%"]) {
        if (!sends[0].includes(text)) throw Error(text);
      }
    } else if (!line || line.includes("%") || sends[0].includes("Có ghế 88,5%") ||
      sends[0].includes("Lần đầu: -")) throw Error("invalid denominator");
  }
});

Deno.test("missing registration snapshot never implies zero first entries or seat rates", async () => {
  const { runtime, sends, enable } = fixture("ok", {
    orders: undefined, reentries: 0, paidOrders: 1,
    seatCheck: { seated: 1, waiting: 0, review: 0, closed: 0, refunded: 0, botPaid: 1 },
  });
  enable();
  if (await runtime.dispatch() !== "accepted" ||
    !sends[0].includes("Lần đầu: —") || !sends[0].includes("chưa trừ hoàn tiền: —") ||
    !sends[0].includes("Ghế của nhóm thu đủ · Chưa có dữ liệu")) throw Error("missing cohort");
});

Deno.test("registration subsets cannot exceed the same day's orders", async () => {
  for (const orders of [undefined, 0, 2]) {
    const { runtime, sends, enable } = fixture("ok", {
      orders, players: 3, botOrders: 4, reentries: 5, paidOrders: 0,
      seatCheck: { seated: 0, waiting: 0, review: 0, closed: 0, refunded: 0, botPaid: 0 },
    });
    enable();
    if (await runtime.dispatch() !== "accepted" ||
      !sends[0].includes("Người chơi: —") ||
      !sends[0].includes("Bot tạo: — · Tổng re-entry: — · Lần đầu: —") ||
      sends[0].includes("Trong đó qua bot: 0")) throw Error("unsupported order subset");
  }
});

Deno.test("bot paid intersection cannot omit more registrations than the unpaid group", async () => {
  for (const botPaid of [4, 5]) {
    const { runtime, sends, enable } = fixture("ok", {
      orders: 10, botOrders: 8, paidOrders: 7, players: 3, reentries: 7,
      seatCheck: { seated: 6, waiting: 1, review: 0, closed: 0, refunded: 0, botPaid },
    });
    enable();
    if (await runtime.dispatch() !== "accepted" ||
      !sends[0].includes("chưa trừ hoàn tiền: 7 (70%)") ||
      sends[0].includes("Trong đó qua bot: " + botPaid) !== (botPaid === 5) ||
      sends[0].includes("Ghế của nhóm thu đủ · Chưa có dữ liệu") !== (botPaid === 4)) {
      throw Error("inconsistent bot payments");
    }
  }
});

Deno.test("private campaign reach uses distinct accounts across repeated sends", () => {
  const lines = reachLines(
    { privatePeers: 10, privateReplies: 15, channelPosts: 4 },
    { accepted: 400, accounts: 320, responded: 128 },
  );
  if (!lines.includes("Chiến dịch gửi riêng · 400 tin cho 320 tài khoản VinPoker") ||
    !lines.includes("Phản hồi trực tiếp trước 06:00 · 128/320 · 40%")) {
    throw Error("campaign response denominator");
  }
});

Deno.test("staff backlog and unanswered invitations are not total AI cases", async () => {
  const { runtime, sends, enable } = fixture("ok", {
    opened: 29, closed: 25, waiting: 5, assigned: 3,
    queue: { opening: 4, backlog: 8, carried: 3, oldestSeconds: 420 },
    resolved: 119, unresolved: 29, verifiedCases: 119,
    invitationCounts: { sent: 156, confirmed: 119, unresolved: 29, unknown: 0 },
  });
  enable();
  if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
  const text = sends[0];
  for (const label of [
    "Chưa trả lời: 8", "Phiếu chuyển nhân viên · Mở mới: 29 · Đã đóng: 25",
    "Còn tồn lúc 06:00: 8", "Chờ nhận: 5 · Đang xử lý: 3",
    "Tổng yêu cầu toàn CLB và số còn ở AI: Chưa đủ dữ liệu",
  ]) {
    if (!text.includes(label)) throw Error(label);
  }
  if (text.includes("AI tự giải quyết: 119/156")) throw Error("false denominator");
});

Deno.test("distinct staff requests are bounded by tickets and independent of backlog", () => {
  const queue = { opening: 4, backlog: 3, carried: 2, oldestSeconds: 120 };
  for (const staffRequests of [null, 0, 1, 2, 3, 1.5]) {
    const line = queueLine({ ...queue, staffRequests }, 2, 3, 1, 2);
    const expected = staffRequests === 1 || staffRequests === 2
      ? String(staffRequests) : "Chưa có dữ liệu";
    if (!line.startsWith("Yêu cầu riêng biệt trong phiếu mở mới: " + expected + "\n") ||
      !line.includes("Còn tồn lúc 06:00: 3")) throw Error("staff cohort");
  }
  const empty = queueLine({ ...queue, staffRequests: 0, carried: 3 }, 0, 1, 1, 2);
  if (!empty.includes("phiếu mở mới: 0\n")) throw Error("zero new requests");
});

Deno.test("Owner morning intake precedes registrations and requires consistent resolution evidence", async () => {
  const queue = {opening:0,backlog:0,carried:0,oldestSeconds:0,staffRequests:0,
    intakeTotal:6,intakeVerified:3,intakeStaff:0,intakeOpen:3,intakeUnknown:0,
    intakeUsage:{cases:6,verified:3,without:4,pending:0,verifiedPending:0,micros:"13",verifiedMicros:"10"}};
  for(const resolved of [2, null, undefined, 3.5, -1, 3, 5]){
    const {runtime,sends,buttons,enable}=fixture("ok",{
      resolved,verifiedCases:3,opened:0,closed:0,waiting:0,assigned:0,queue,
    });
    enable();
    if(await runtime.dispatch()!=="accepted" || sends.length!==1) throw Error("dispatch");
    const text=sends[0], valid=resolved===3||resolved===5;
    for(const marker of ["Yêu cầu độc lập qua Telegram: 6","AI giải quyết có xác nhận: 3 (50%)",
      "Còn mở phía AI: 3 (50%)","Mỗi yêu cầu AI đã xác nhận: 0,000003 USD"]){
      if(text.includes(marker)!==valid) throw Error("resolution evidence "+marker);
    }
    if(JSON.stringify(buttons).includes("supportGroup=case-")!==valid) throw Error("unverified link");
    if(!valid && !text.includes("Yêu cầu độc lập qua Telegram: Chưa đủ dữ liệu")) throw Error("missing notice");
    if(valid && text.indexOf("Còn mở phía AI:")>text.indexOf("Lượt đăng ký tạo trong ngày")) throw Error("buried intake");
  }
});

Deno.test("independent requests use the frozen intake denominator, not votes or staff backlog", async () => {
  const queue = {
    opening: 4, backlog: 8, carried: 3, oldestSeconds: 60, staffRequests: 29,
    intakeTotal: 156, intakeVerified: 119, intakeStaff: 29, intakeOpen: 8, intakeUnknown: 0,
  };
  for (const patch of [{}, { intakeTotal: 155 }, { intakeOpen: null }, { intakeStaff: 30, intakeOpen: 7 },
    { intakeVerified: 120, intakeOpen: 7 }, { intakeUnknown: -1, intakeOpen: 9 }]) {
    const { runtime, sends, buttons, enable } = fixture("ok", {
      opened: 30, closed: 26, waiting: 5, assigned: 3, verifiedCases: 119, resolved: 122,
      queue: { ...queue, ...patch },
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const digest = sends[0];
    if (!digest.includes("Còn tồn lúc 06:00: 8")) throw Error("missing staff queue");
    const action = JSON.stringify(buttons);
    const eligible = Object.keys(patch).length === 0;
    if (action.includes("Phía AI còn mở · 8") !== eligible ||
        action.includes("&supportRevision=1&supportGroup=case-open#support-day") !== eligible)
      throw Error("incorrect AI open shortcut");
    for (const key of ["verified", "staff"]) {
      if (action.includes("&supportRevision=1&supportGroup=case-"+key+"#support-day") !== eligible)
        throw Error("incorrect "+key+" shortcut");
    }
    if (action.includes("case-unknown")) throw Error("empty group");
    if (Object.keys(patch).length) {
      if (digest.includes("Yêu cầu độc lập qua Telegram: 156") ||
        digest.includes("Yêu cầu độc lập qua Telegram: 155")) throw Error("invalid cohort");
    } else {
      for (const line of ["Yêu cầu độc lập qua Telegram: 156", "AI giải quyết có xác nhận: 119 (76,3%)",
        "Chuyển nhân viên: 29 (18,6%)", "Còn mở phía AI: 8 (5,1%)", "Chưa phân loại: 0 (0%)"]) {
        if (!digest.includes(line)) throw Error(line);
      }
    }
  }
});

Deno.test("seven day staff reopenings use only fully observed roots", async () => {
  for (const [eligible, reopened, excluded, expected] of [
    [2, 1, 3, "1/2 (50%) · Thiếu bằng chứng: 3"],
    [3, 0, 0, "0/3 (0%) · Thiếu bằng chứng: 0"],
    [0, 0, 2, "Chưa đủ mẫu · Thiếu bằng chứng: 2"],
    [0, 0, 0, "Chưa đủ mẫu · Thiếu bằng chứng: 0"],
    [1, 2, 0, null], [1, 1, -1, null], [null, 0, 0, null],
  ] as const) {
    const {runtime, sends, buttons, enable} = fixture("ok", {
      queue: { reopenEligible: eligible, reopened, reopenExcluded: excluded },
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const keys = JSON.stringify(buttons);
    const hasSources = !!expected && !!(eligible || excluded);
    if (keys.includes("&supportRevision=1&supportGroup=reopen-7#support-day") !== hasSources ||
      (hasSources && !keys.includes(eligible ? "Mở lại 7 ngày · "+reopened+"/"+eligible : "Mở lại 7 ngày · Thiếu theo dõi "+excluded))) {
      throw Error("reopen evidence link");
    }
    const line = sends[0].split("\n").find(s => s.startsWith("Mở lại trong 7 ngày"));
    if (expected ? line !== "Mở lại trong 7 ngày sau khi nhân viên đóng: " + expected : line) {
      throw Error("seven day observation mismatch");
    }
  }
});

Deno.test("morning effort shows missing evidence, never extrapolates from partial data", () => {
  const coverage = { cases: 6, measured: 3, missingTime: 1, missingSample: 2 };
  const line = effortLine(undefined, coverage);
  for (const part of ["Chưa đủ dữ liệu", "Đã đo 3/6 phiếu", "Thiếu thời gian xử lý và sửa lại: 1", "Thiếu mẫu thủ công: 2"]) {
    if (!line.includes(part)) throw Error(part);
  }
  for (const invalid of [{ cases: 5 }, { measured: -1, missingTime: 5 }, { missingSample: 2.5 }, {measured:6,missingTime:0,missingSample:0}]) {
    if (effortLine(undefined, {...coverage,...invalid}) !== effortLine()) throw Error("bad coverage");
  }
  if (!effortLine(undefined,{cases:0,measured:0,missingTime:0,missingSample:0}).includes("Không có phiếu đủ điều kiện")) throw Error("empty cohort");
  if (effortLine({cases:3,samples:2,savedSeconds:120},coverage).includes("2 phút")) throw Error("partial total");
});

Deno.test("owner dispatch identifies missing samples in the protected message", async () => {
  const {runtime, sends, enable} = fixture("ok", {
    effortCoverage: {cases:2,measured:1,missingTime:0,missingSample:1},
  });
  enable();
  await runtime.dispatch();
  if (!sends[0]?.includes("Đã đo 1/2 phiếu · Thiếu mẫu thủ công: 1") ||
    sends[0].includes("Thiếu thời gian xử lý và sửa lại")) throw Error("missing evidence notice");
});

Deno.test("morning complaint count requires consistent waiting and assigned subsets", async () => {
  for (const pending of [1, 2, -1, 0.5]) {
    const {runtime, sends, enable} = fixture("ok", {
      waiting:1,assigned:1,queue:{backlog:2,complaints:1,waitingComplaints:pending,unclassified:1},
    });
    enable();
    await runtime.dispatch();
    const expected = pending === 1 ? "Khiếu nại còn mở lúc 06:00 · 1 · Chờ nhận 1 · Chưa phân loại 1" : "Chưa đủ dữ liệu phân loại phiếu còn mở";
    if (!sends[0]?.includes(expected)) throw Error("complaints");
  }
});

Deno.test("Owner campaign shortcut counts distinct accounts even when the report is compact",async()=>{
  for (const [accepted,accounts,responded,expected] of [[400,320,128,true],[2,2,0,true],[0,0,0,false],
    [1,2,1,false],[2,1,2,false],[3,0,0,false],[1,1,-1,false]] as const) {
    const f=fixture("ok",{revision:7,privateCampaigns:{accepted,accounts,responded}});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted") throw Error("send");
    const keyboard=JSON.stringify(f.buttons[0]);
    if(keyboard.includes("&supportRevision=7&supportGroup=campaign#support-day")!==expected ||
      keyboard.includes("Chiến dịch · Phản hồi "+responded+"/"+accounts+" tài khoản")!==expected)
      throw Error("wrong campaign denominator or link");
  }
});

Deno.test("Owner distinguishes responding accounts and subsequent registrations on the send day", async () => {
  const good={accounts:1,orders:2,reentries:1};
  for (const row of [good,{...good,accounts:3},{...good,orders:0},{...good,orders:3},
    {...good,reentries:2},{...good,accounts:0},null,undefined]) {
    const f=fixture("ok",{orders:2,reentries:1,privateCampaigns:{accepted:4,accounts:3,responded:2},
      campaignRegistrations:row});
    f.enable();
    if(await f.runtime.dispatch()!=="accepted")throw Error("send");
    const text=f.sends[0];
    if(!text.includes("Phản hồi trực tiếp trước 06:00 · 2/3"))throw Error("lost campaign cohort");
    if(row===good){
      if(!text.includes("Đăng ký sau phản hồi trong ngày gửi · 1/2 tài khoản · 50% · 2 lượt, gồm 1 đăng ký lại"))
        throw Error("missing response cohort");
    }else if(text.includes("Đăng ký sau phản hồi trong ngày gửi"))throw Error("unverified cohort");
  }
});

Deno.test("owner shows direct replies by send day without merging overlapping accounts", async () => {
  const recent = { day: "2026-11-30", accounts: 320, responded: 129, complete: false };
  const mature = { day: "2026-11-24", accounts: 320, responded: 131, complete: true };
  const { runtime, enable, sends } = fixture("ok", {
    privateCampaigns: { accepted: 400, accounts: 320, responded: 128 },
    privateFollowup: [recent, mature],
  });
  enable();
  if (await runtime.dispatch() !== "accepted" || sends.length !== 1) throw Error("dispatch");
  for (const expected of [
    "Phản hồi trực tiếp trước 06:00 · 128/320 · 40%",
    "2026-11-30 · 129/320 · 40,3% · Đang theo dõi",
    "2026-11-24 · 131/320 · 40,9% · Đủ 7 ngày",
  ]) {
    if (!sends[0].includes(expected)) throw Error(expected);
  }
  for (const invalid of [
    [recent, recent], [mature, recent], [null], [7], "unknown",
    [{ ...recent, responded: 321 }], [{ ...recent, complete: "false" }],
    [{ ...recent, day: "2026-12-01" }], [{ ...recent, day: "2026-11-22" }],
    [{ ...recent, day: "2026-11-31" }], [{ ...recent, accounts: 0, responded: 0 }],
    [{ ...recent, day: "2026-11-30\nTEST" }],
  ]) {
    const bad = fixture("ok", { privateFollowup: invalid });
    bad.enable();
    if (await bad.runtime.dispatch() !== "accepted" ||
        !bad.sends[0].includes("Phản hồi 7 ngày · Chưa xác minh") ||
        bad.sends[0].includes("129/320")) throw Error("invalid followup");
  }
});

Deno.test("owner declines a report without an exact day and revision", async () => {
  for (const patch of [
    { day: "2026-02-29" }, { day: "0000-01-01" }, { day: ["2026-12-01"] },
    { revision: null }, { revision: "1" }, { revision: 0 }, { revision: -1 },
    { revision: 1.5 }, { revision: 2147483648 },
  ]) {
    const { runtime, sends, enable } = fixture("ok", patch);
    enable();
    const result = await runtime.dispatch().catch(e => e.message);
    if (result !== "invalid owner job" || sends.length) throw Error("ambiguous digest");
  }
});

Deno.test("check-ins count people separately from entries without inferring attendance from purchases", () => {
  if (checkinLine({people: 2, visits: 3}) !== "Check-in giải trong ngày · 2 người · 3 lượt") throw Error("scope");
  if (!checkinLine({people: 0, visits: 0}).includes("Chưa ghi nhận")) throw Error("empty");
  for (const row of [undefined, {people: 2, visits: 1}, {people: 0, visits: 2}, {people: 1, visits: 1.5},
    {people: -1, visits: 1}, {people: 1, visits: Number.MAX_SAFE_INTEGER + 1}]) {
    if (!checkinLine(row).includes("Chưa có dữ liệu")) throw Error("bad check-ins");
  }
});

Deno.test("per-service accounts are distinct and old revisions have no invented split", () => {
  const row = { accounts: 2, rooms: 2, rides: 3, roomAccounts: 1, rideAccounts: 2, bothServices: 1 };
  if (!usageLine(row).includes("Tài khoản nhận phòng: 1 · Lên xe: 2 · Dùng cả hai: 1")) throw Error("overlap");
  for (const rideSlots of [1,2,3,0,4,1.5,undefined]) {
    const text=usageLine({...row,rideSlots});
    if (text.includes("Lịch đón có xác nhận lên xe: "+rideSlots) !== [1,2,3].includes(rideSlots ?? 0))
      throw Error("pickup slots");
  }
  if (!usageLine({...row, accounts: 3, bothServices: 0}).includes("Dùng cả hai: 0")) throw Error("separate");
  for (const patch of [{roomAccounts: 0}, {rideAccounts: 3}, {bothServices: 2}, {rideAccounts: undefined},
    {roomAccounts: 1.5}, {bothServices: -1}, {rides: 1}]) {
    const text = usageLine({...row, ...patch});
    if (text.includes("Dùng cả hai") || !text.includes("2 tài khoản")) throw Error("invalid service split");
  }
});

Deno.test("room bookings cannot stand in for verified nights in a different cohort", async () => {
  for (const [roomNightsUsed, expected] of [[undefined, "—"], [0, "0"], [3, "3"], [-1, "—"], [0.5, "—"]] as const) {
    const { runtime, enable, sends } = fixture("ok", { roomNightsUsed });
    enable();
    if (await runtime.dispatch() !== "accepted" || !sends[0].includes("1 đơn · 2 đêm · Đơn xe: 3") ||
      !sends[0].includes("Đêm lưu trú đã xác minh: " + expected + "\n")) throw Error("night evidence");
  }
});

Deno.test("allotment distinguishes missing, zero and unmatched confirmed orders", async () => {
  const a = { capacity: 3, reserved: 1, matched: true, percent: 33.3 };
  for (const [roomAllotment, expected] of [[undefined, "—"], [a, "1/3 đêm (33,3%)"],
    [{ ...a, percent: 34 }, "—"], [{ ...a, matched: false }, "Cần đối chiếu"],
    [{ ...a, reserved: 0, percent: 0 }, "0/3 đêm (0%)"],
    [{ ...a, capacity: 0, reserved: 0, percent: null }, "Không có quỹ"]] as const) {
    const { runtime, enable, sends } = fixture("ok", { roomAllotment });
    enable();
    if (await runtime.dispatch() !== "accepted" || !sends[0].includes("Quỹ phòng đã đặt: " + expected + "\n")) {
      throw Error("allotment " + expected);
    }
  }
});

Deno.test("open flight work is independent of yesterday's registrations and has no private identifiers", async () => {
  for (const [flightReview, label] of [
    [{ pending: 2, bot: 1, reference: "VINREG12345678" }, "2 đăng ký cần kiểm tra · Bot tạo 1"],
    [{ pending: 0, bot: 0 }, "Không còn đăng ký chờ ở các lượt đấu đã kết thúc"],
    [{ pending: 1, bot: 2 }, "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu"],
    [undefined, "Đăng ký sau khi kết thúc lượt đấu · Chưa có dữ liệu"],
  ] as const) {
    const { runtime, sends, enable } = fixture("ok", { orders: 0, flightReview });
    enable();
    if (await runtime.dispatch() !== "accepted" || !sends[0].includes(label) ||
      sends[0].includes("VINREG12345678")) throw Error(label);
  }
});

Deno.test("new handoffs cannot borrow prior tickets from either closing state", async () => {
  // Four existing tickets and five fresh ones. Three old and two fresh remain open.
  for (const [pending, done, valid] of [[2,2,true],[1,3,true],[3,1,false],[0,4,false]] as const) {
    const f = fixture("ok", {
      revision: 7, opened: 5, closed: 4, waiting: 3, assigned: 2, verifiedCases: 0, resolved: 0,
      queue: { opening: 4, backlog: 5, carried: 3, oldestSeconds: 60, staffRequests: 4,
        intakeTotal: 7, intakeVerified: 0, intakeStaff: 4, intakeOpen: 2, intakeUnknown: 1,
        intakeStaffOpen: pending, intakeStaffClosed: done },
    });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text = f.sends[0];
    if (text.includes("Yêu cầu mới còn mở đã xác định: ") !== valid ||
      text.includes("Trạng thái sau chuyển: Chưa đủ dữ liệu") === valid ||
      !text.includes("Chuyển nhân viên: 4 ") || !text.includes("Còn mở phía AI: 2 ") ||
      !JSON.stringify(f.buttons).includes("&supportRevision=7&supportGroup=backlog#support-day")) {
      throw Error("borrowed older tickets " + pending);
    }
  }
});

Deno.test("frozen ticket sources reconcile every mix of old and fresh closing states", () => {
  // Assign two prior and two new tickets independently to waiting, assigned or closed.
  for (let scenario = 0; scenario < 81; scenario++) {
    const states = Array.from({ length: 4 }, (_, i) => Math.floor(scenario / 3 ** i) % 3);
    const waiting = states.filter(s => s === 0).length;
    const assigned = states.filter(s => s === 1).length;
    const closed = states.filter(s => s === 2).length;
    const carried = states.slice(0, 2).filter(s => s !== 2).length;
    const freshClosed = states.slice(2).filter(s => s === 2).length;
    const q = { opening: 2, backlog: waiting + assigned, carried, oldestSeconds: 30 };
    const text = queueLine(q, 2, closed, waiting, assigned);
    if (!text.includes("Phiếu mở trong ngày · Còn mở " + (2 - freshClosed) + " · Đã đóng " + freshClosed) ||
      !text.includes("Đã đóng từ tồn đầu ngày: " + (closed - freshClosed)) ||
      !queueLine(q, 2, closed + 1, waiting, assigned).includes("Chưa đủ dữ liệu")) {
      throw Error("incorrect ticket breakdown " + scenario);
    }
  }
});

Deno.test("staff movement separates fresh and carried tickets at the cutoff", () => {
  const q = {opening:4,backlog:5,carried:3,oldestSeconds:300};
  const summary = queueLine(q,5,4,3,2);
  if (!summary.includes("Phiếu mở trong ngày · Còn mở 2 · Đã đóng 3") ||
    !summary.includes("Đã đóng từ tồn đầu ngày: 1")) throw Error("missing movement");
  const max = Number.MAX_SAFE_INTEGER;
  // Rounded sums of max+1 and max+2 compare equal in JavaScript.
  if (!queueLine({...q,opening:max,backlog:max,carried:max},1,2,max,0).includes("Chưa đủ dữ liệu")) {
    throw Error("rounded balance");
  }
});

Deno.test("new open requests exclude old backlog, unknowns and unproven handoff counts", async () => {
  for (const [pending, done, ok] of [[1, 2, true], [0, 3, true], [null, 3, false],
    [2, 2, false], [3, 0, false], [-1, 4, false]] as const) {
    const { runtime, sends, enable } = fixture("ok", {
      opened: 4, closed: 3, waiting: 1, assigned: 1, verifiedCases: 0, resolved: 0,
      queue: { opening: 1, backlog: 2, carried: pending === 0 ? 1 : 0, oldestSeconds: 60, staffRequests: 3,
        intakeTotal: 6, intakeVerified: 0, intakeStaff: 3, intakeOpen: 2, intakeUnknown: 1,
        intakeStaffOpen: pending, intakeStaffClosed: done },
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const digest = sends.join("\n");
    const label = "Yêu cầu mới còn mở đã xác định: ";
    if (ok ? !digest.includes(label + (2 + pending)) ||
      !digest.includes("Trong nhóm đã chuyển: Còn mở " + pending + " · Đã đóng " + done)
      : digest.includes(label) || !digest.includes("Trạng thái sau chuyển: Chưa đủ dữ liệu"))
      throw Error("incorrect open workload");
  }
});

Deno.test("a quiet morning can have old tickets, but no invented resolution rate", async () => {
  const queue = { opening: 3, backlog: 3, carried: 3, oldestSeconds: 90000, staffRequests: 0,
    intakeTotal: 0, intakeOpen: 0, intakeVerified: 0, intakeStaff: 0, intakeUnknown: 0 };
  for (const change of [{}, {contacts: 1}, {answers: 1}, {verifiedCases: 1},
    {queue: {...queue, intakeOpen: null}}, {queue: {...queue, intakeUnknown: 1}},
    {queue: {...queue, intakeTotal: null}}]) {
    const {runtime, sends, enable} = fixture("ok", {
      opened: 0, closed: 0, waiting: 1, assigned: 2, verifiedCases: 0, resolved: 0,
      contacts: 0, answers: 0, queue, ...change,
    });
    enable();
    if (await runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text = sends.join("\n");
    const empty = !Object.keys(change).length;
    if (!text.includes("Còn tồn lúc 06:00: 3") ||
      !text.includes("Yêu cầu độc lập qua Telegram: " + (empty ? "0 · Chốt lúc 06:00" : "Chưa đủ dữ liệu")) ||
      text.includes("Không có yêu cầu mới để tính tỷ lệ xử lý.") !== empty ||
      text.includes("Còn mở phía AI: 0 (") || text.includes("NaN")) throw Error("quiet day");
  }
});

Deno.test("morning brief shows verified outcomes, effort, work and orders before survey details", async () => {
  const { runtime, sends, enable } = fixture("ok", {
    closed: 0, closedForRelink: 0, verifiedCases: 1, effort: { cases: 1, samples: 3, savedSeconds: -120 },
    unresolved: 1, invitationCounts: { sent: 5, confirmed: 2, unresolved: 1, rated: 1, unknown: 0 },
  });
  enable();
  await runtime.dispatch();
  const [brief] = sends[0].split("Lời mời phản hồi trong ngày");
  for (const item of ["Tài khoản có tin CSKH xếp hàng: 3", "đủ điều kiện đo: 1",
    "Tốn thêm ước tính · 2 phút", "Chờ nhận: 1 · Đang xử lý: 0",
    "Lượt đăng ký tạo trong ngày (kể cả hủy): 2", "Bot tạo: 1 · Tổng re-entry:",
    "Bot đặt phòng: 1 đơn · 2 đêm · Đơn xe: 3"]) {
    if (!brief.includes(item) || sends[0].split(item).length !== 2) throw Error(item);
  }
  if (!sends[0].includes("Lời mời phản hồi trong ngày: 5")) throw Error("lost survey");
});

Deno.test("oversize summary preserves the complete brief and scoped link", () => {
  const brief = ["CLB", "Bản 1", "Chờ nhận: 12", "Bot đặt phòng: 5 đơn"];
  const link = "https://example.org/?supportRevision=1";
  const text = ownerMessage([...brief, "x".repeat(4096)], [], link, [], brief);
  if (!text.startsWith(brief.join("\n")) || !text.endsWith(link) || text.length > 4096) {
    throw Error("lost morning brief");
  }
});

Deno.test("partial cohorts never display complete occupancy or an empty wait list", () => {
  for (const [paid, waiting, filled, left] of [
    [3000, 1, ">99,9%", "<0,1%"], [3000, 0, "100%", "0%"],
    [3000, 3000, "0%", "100%"], [2000, 1, ">99,9%", "0,1%"],
    [1999, 1, "99,9%", "0,1%"], [Number.MAX_SAFE_INTEGER, 1, ">99,9%", "<0,1%"],
  ] as const) {
    const row = { seated: paid - waiting, waiting, review: 0, closed: 0, refunded: 0, botPaid: paid };
    const text = seatLine(row, paid, paid, paid, row);
    if (!text.includes("Có ghế " + filled + " · Chờ ghế " + left) ||
      !text.includes("Chờ ghế " + waiting + " (" + left + ")")) throw Error("seat share " + paid);
    if (!returnLines({"7": {eligible:paid, returned:waiting}})[1].endsWith(" · " + left))
      throw Error("return share " + paid);
  }
});

Deno.test("nonzero model averages below display precision stay distinct from free calls", async () => {
  for (const [micros, expected] of [["0","0,000000"],["1","<0,000001"],["3","0,000001"]]) {
    const { runtime, sends, enable } = fixture("ok", {
      verifiedCases:3,resolved:3,queue:{intakeTotal:6,intakeVerified:3,intakeStaff:0,
        intakeOpen:3,intakeUnknown:0,staffRequests:0,conversations:{count:3,turns:0},
        intakeUsage:{cases:6,verified:3,without:5,pending:0,verifiedPending:0,micros,verifiedMicros:micros}},
    });
    enable();
    await runtime.dispatch();
    for(const label of ["Mỗi yêu cầu: ","Mỗi yêu cầu AI đã xác nhận: ",
      "Bình quân trên 3 hội thoại Telegram có yêu cầu trong ngày: "]) {
      if(!sends[0].includes(label + expected + " USD")) throw Error(label + micros);
    }
  }
});

Deno.test("request costs isolate the verified subset and never count unknown usage as no model", async () => {
  const usage = {cases:6,verified:3,without:4,pending:0,verifiedPending:0,micros:"13",verifiedMicros:"10"};
  const send = async (intakeUsage: Record<string,unknown>) => {
    const { runtime, sends, enable } = fixture("ok", {
      verifiedCases:3,resolved:3,queue:{intakeTotal:6,intakeVerified:3,intakeStaff:0,
        intakeOpen:3,intakeUnknown:0,staffRequests:0,intakeUsage},
    });
    enable();
    await runtime.dispatch();
    return sends[0];
  };
  const settled = await send(usage);
  for(const label of ["Không ghi nhận gọi model: 4/6 (66,7%)","Mỗi yêu cầu: 0,000002 USD",
    "Mỗi yêu cầu AI đã xác nhận: 0,000003 USD"]) {
    if(!settled.includes(label)) throw Error(label);
  }
  const pending=await send({...usage,pending:1,micros:null});
  if(!pending.includes("Mỗi yêu cầu: Chờ đối soát") ||
    !pending.includes("Mỗi yêu cầu AI đã xác nhận: 0,000003 USD") ||
    !pending.includes("Chưa rõ: 1/6")) throw Error("pending");
  for(const patch of [{cases:7},{verified:2},{micros:"9"},{pending:1},{without:6},{verifiedPending:2}]) {
    if((await send({...usage,...patch})).includes("Mỗi yêu cầu:")) throw Error("bad attribution");
  }
});

Deno.test("Owner links model costs to the opening cohort and rejects impossible no-call shares", async () => {
  const send = async (without:number, micros:string, openingPending=0) => {
    const {runtime,sends,buttons,enable}=fixture("ok", {
      verifiedCases:1,resolved:1,queue:{intakeTotal:2,intakeVerified:1,intakeStaff:0,
        intakeOpen:1,intakeUnknown:0,staffRequests:0,conversations:{count:1,turns:2},
        intakeUsage:{cases:2,verified:1,without:2-openingPending,pending:openingPending,
          verifiedPending:0,micros:openingPending?null:"0",verifiedMicros:openingPending?"4":"0"},
        directTurns:{turns:2,threads:1,pending:0,micros,usage:{
          without,unknown:0,verifiedPending:0,verifiedMicros:micros}},
      },
    });
    enable();
    if(await runtime.dispatch()!=="accepted")throw Error("delivery");
    return {text:sends[0],actions:JSON.stringify(buttons)};
  };
  const paid=await send(1,"9");
  for(const marker of ["Bình quân trên 2 yêu cầu: 0,000005 USD","Bình quân trên 1 hội thoại Telegram có yêu cầu trong ngày: 0,000009 USD",
    "AI giải quyết có xác nhận (1): 0,000009 USD/yêu cầu · Không gọi model: 1/2 (50%)"]){
    if(!paid.text.includes(marker))throw Error(marker);
  }
  const free=await send(2,"0");
  if(!free.text.includes("Không gọi model: 2/2 (100%)"))throw Error("free cohort");
  const zeroPrice=await send(1,"0");
  if(!zeroPrice.text.includes("Không gọi model: 1/2 (50%)") ||
    !zeroPrice.text.includes("AI giải quyết có xác nhận (1): 0,000000 USD/yêu cầu"))throw Error("free call lost");
  const conflict=await send(2,"9");
  if(conflict.text.includes("Không gọi model: 2/2") || !conflict.text.includes("Gồm hỏi tiếp · Cần đối soát")) {
    throw Error("paid turn attributed to zero calls");
  }
  const pending=await send(1,"4",1);
  if(pending.text.includes("Mỗi yêu cầu AI đã xác nhận:") || pending.actions.includes("supportGroup=model-costs")) {
    throw Error("paid opening with only stopped and pending cases");
  }
  const expected="https://vinpoker.vercel.app/club/admin/daily-digest?club=92000000-0000-4000-8000-000000000001"+
    "&date=2026-12-01&supportRevision=1&supportGroup=model-costs#support-day";
  for(const report of [paid,free,zeroPrice]) {
    if(!report.actions.includes("Chi phí model · 2 yêu cầu") ||
      report.actions.split(expected).length!==2) throw Error("cost receipt link");
  }
});

Deno.test("Telegram chat cost groups multiple requests and never substitutes a missing denominator", async () => {
  for (const [count,turns,pending,expected] of [
    [2,1,false,"0,000007 USD"],[2,1,true,"Chờ đối soát"],[1,0,false,"0,000009 USD"],
    [0,1,false,null],[4,1,false,null],[2,2,false,null],
  ] as const) {
    const {runtime,sends,enable}=fixture("ok",{
      verifiedCases:0,resolved:0,queue:{intakeTotal:3,intakeVerified:0,intakeStaff:0,
        intakeOpen:3,intakeUnknown:0,staffRequests:0,conversations:{count,turns},
        directTurns:turns?{turns:1,threads:1,pending:pending?1:0,micros:pending?null:"4"}:undefined,
        intakeUsage:{cases:3,verified:0,without:1,pending:0,verifiedPending:0,micros:"9",verifiedMicros:null}},
    });
    enable();
    await runtime.dispatch();
    const line=sends[0].split("\n").find(s=>s.startsWith("Bình quân trên ") && s.includes("hội thoại Telegram"));
    if(expected ? line!=="Bình quân trên "+count+" hội thoại Telegram có yêu cầu trong ngày: "+expected : !!line)
      throw Error("daily chat denominator");
  }
});

Deno.test("linked verified cost uses only confirmed cases and distinguishes unknown model usage", async () => {
  for (const [usage, cost, share] of [
    [{without:3, unknown:0, verifiedPending:0, verifiedMicros:"14"}, "0,000005 USD", "3/6 (50%)"],
    [{without:4, unknown:0, verifiedPending:1, verifiedMicros:null}, "Chờ đối soát", "4/6 (66,7%)"],
    [{without:3, unknown:1, verifiedPending:0, verifiedMicros:"10"}, "0,000003 USD", "Chờ đối soát"],
    [{without:5, unknown:0, verifiedPending:0, verifiedMicros:"10"}, null, null],
    [{without:4, unknown:0, verifiedPending:0, verifiedMicros:"9"}, null, null],
    [{without:4, unknown:0, verifiedPending:0, verifiedMicros:"22"}, null, null],
    [{without:4, unknown:0, verifiedPending:0, verifiedMicros:"1.5"}, null, null],
  ] as const) {
    const pending = usage.verifiedPending || usage.unknown;
    const {runtime,sends,enable} = fixture("ok", {
      verifiedCases:3,resolved:3,queue:{intakeTotal:6,intakeVerified:3,intakeStaff:0,
        intakeOpen:3,intakeUnknown:0,staffRequests:0,
        directTurns:{turns:2,threads:1,pending,micros:pending?null:"8",usage},
        intakeUsage:{cases:6,verified:3,without:4,pending:0,verifiedPending:0,micros:"13",verifiedMicros:"10"}},
    });
    enable();
    await runtime.dispatch();
    const line=sends[0].split("\n").find(s=>s.startsWith("Gồm hỏi tiếp · AI giải quyết có xác nhận"));
    if (cost ? line !== "Gồm hỏi tiếp · AI giải quyết có xác nhận (3): "+cost+(cost.endsWith(" USD")?"/yêu cầu":"")+" · Không gọi model: "+share : !!line)
      throw Error("linked request breakdown");
  }
});

Deno.test("linked turns use one opening cohort and do not round before combining", async () => {
  for (const [turns, expected] of [
    [{turns:2,threads:1,pending:0,micros:"8"}, "0,000004 USD"],
    [{turns:2,threads:1,pending:1,micros:null}, "Chờ đối soát"],
    [{turns:2,threads:1,pending:1,micros:"8"}, null],
    [{turns:2,threads:3,pending:0,micros:"8"}, null],
  ] as const) {
    const { runtime, sends, enable } = fixture("ok", {
      verifiedCases:3,resolved:3,queue:{intakeTotal:6,intakeVerified:3,intakeStaff:0,
        intakeOpen:3,intakeUnknown:0,staffRequests:0,directTurns:turns,
        intakeUsage:{cases:6,verified:3,without:4,pending:0,verifiedPending:0,micros:"13",verifiedMicros:"10"}},
    });
    enable();
    await runtime.dispatch();
    const line=sends[0].split("\n").find(s=>s.startsWith("Tính cả 2 lượt hỏi tiếp"));
    if(expected ? !line?.endsWith("trên 6 yêu cầu: "+expected) : !!line) throw Error("turn total");
  }
});

Deno.test("a single sample or a single case with odd sample count cannot save half a second", () => {
  const seconds = { manual: 90.5, handling: 30, rework: 10 };
  for (const [cases, samples] of [[1, 1], [2, 1], [1, 3]]) {
    for (const parts of [{}, { seconds }]) {
      const line = effortLine({ cases, samples, savedSeconds: 50.5, ...parts });
      if (!line.includes("Cần đối soát thời gian") || line.includes("50,5")) throw Error("unexpected median");
    }
  }
  // Three distinct samples can span an even-sized group and a singleton.
  for (const [cases, samples] of [[1, 2], [2, 3]]) {
    const line = effortLine({ cases, samples, savedSeconds: 50.5, seconds });
    if (!line.includes("50,5 giây")) throw Error("valid median suppressed");
  }
});

Deno.test("morning effort separates AI and staff net time on the same revision", async () => {
  const effort = { cases: 2, samples: 2, savedSeconds: 74, seconds: { manual: 201, handling: 115, rework: 12 } };
  const cohort = { closed: 2, closedForRelink: 1, verifiedCases: 1, resolved: 1 };
  for (const bySource of [{ ai: 95.5, staff: -21.5 }, { ai: 0, staff: 74 }, { ai: -21.5, staff: 95.5 },
    null, { ai: 95, staff: -21.5 }, { ai: 1.25, staff: 72.75 }, { ai: 202, staff: -128 }]) {
    const {runtime,sends,enable} = fixture("ok", { ...cohort, effort: {...effort,bySource} });
    enable();
    if (await runtime.dispatch() !== "accepted" || sends.length !== 1) throw Error("dispatch");
    const line = sends[0];
    if (bySource && [95.5,0,-21.5].includes(bySource.ai)) {
      const a = bySource.ai===0 ? "0 giây" : bySource.ai<0 ? "tốn thêm 21,5 giây" : "tiết kiệm 1 phút 35,5 giây";
      if (!line.includes("Phiếu AI " + a) || !line.includes("Tiết kiệm ước tính · 1 phút 14 giây") ||
        !line.includes("Phiếu nhân viên " + (bySource.staff<0 ? "tốn thêm 21,5 giây" :
          bySource.staff===74 ? "tiết kiệm 1 phút 14 giây" : "tiết kiệm 1 phút 35,5 giây"))) throw Error("missing net split");
    } else if (!line.includes("Cần đối soát thời gian") || line.includes("1 phút 14 giây")) throw Error("invalid split");
  }
  for (const verifiedCases of [0,2]) {
    const {runtime,enable,sends}=fixture("ok",{closed:2-verifiedCases,closedForRelink:0,verifiedCases,resolved:2,
      effort:{...effort,bySource:{ai:75,staff:-1}}});
    enable();
    await runtime.dispatch();
    if (!sends[0].includes("Cần đối soát thời gian")) throw Error("credit without cases");
  }
});

Deno.test("effort components reconcile manual work, handling and corrections on the delivered day", async () => {
  const seconds = { manual: 100.5, handling: 90, rework: 30 };
  const effort = { cases: 3, samples: 2, savedSeconds: -19.5, followups: 2, seconds };
  const {runtime,sends,enable} = fixture("ok", {
    closed:3,closedForRelink:0,verifiedCases:0,resolved:0,effort,
  });
  enable();
  if (await runtime.dispatch() !== "accepted" || sends.length !== 1) throw Error("missing day");
  for (const part of ["Tốn thêm ước tính · 19,5 giây",
    "Thủ công ước tính 1 phút 40,5 giây · Xử lý 1 phút 30 giây · Sửa lại 30 giây",
    "2 phiếu tiếp nối"]) {
    if (!sends[0].includes(part)) throw Error("missing " + part);
  }
  for (const bad of [null, {}, {...seconds,manual:101}, {...seconds,rework:-1,handling:121},
    {...seconds,handling:90.5,rework:29.5}]) {
    if (!effortLine({...effort,seconds:bad} as typeof effort).includes("Cần đối soát")) throw Error("bad components");
  }
  if (!effortLine({...effort,followups:3}).includes("Cần đối soát")) throw Error("follow-up credit");
  const debit = {...effort,followups:3,savedSeconds:-120,seconds:{...seconds,manual:0}};
  const follow = effortLine(debit);
  if (!follow.includes("Tốn thêm ước tính · 2 phút") || !follow.includes("Thủ công ước tính 0 giây")) throw Error("follow-up debit");
});

Deno.test("follow-up effort explains why the same baseline is not counted twice", async () => {
  for (const followups of [2,4]) {
    const {runtime,sends,enable}=fixture("ok",{
      closed:3,closedForRelink:0,verifiedCases:0,resolved:0,
      effort:{cases:3,samples:1,savedSeconds:-20,followups},
    });
    enable();
    await runtime.dispatch();
    if(followups===2 ? !sends[0].includes("2 phiếu tiếp nối chỉ trừ giờ xử lý và sửa lại") ||
      !sends[0].includes("Tốn thêm ước tính · 20 giây") : sends[0].includes("20 giây")) throw Error("follow-up effort");
  }
});

Deno.test("two manual samples only yield half seconds for an odd number of credited cases", () => {
  for (const [cases, followups] of [[2,0],[3,1],[4,0]]) {
    const row = { cases, followups, samples:2, savedSeconds:-24.5 };
    for (const parts of [{}, {seconds:{manual:100.5,handling:125,rework:0}}]) {
      if (!effortLine({...row,...parts}).includes("Cần đối soát thời gian")) throw Error("impossible median");
    }
  }
  for (const [cases, followups] of [[2,1],[3,0],[4,1]]) {
    const row = { cases, followups, samples:2, savedSeconds:-24.5,
      seconds:{manual:100.5,handling:125,rework:0} };
    if (!effortLine(row).includes("24,5 giây")) throw Error("valid median");
    if (cases-followups===3 && !effortLine({...row,seconds:{...row.seconds,manual:101.5,handling:126}})
      .includes("Cần đối soát thời gian")) throw Error("inconsistent shared median");
  }
  const single = {cases:3, samples:1, savedSeconds:1, seconds:{manual:100,handling:99,rework:0}};
  if (!effortLine(single).includes("Cần đối soát thời gian")) throw Error("inconsistent single baseline");
  if (!effortLine({...single,followups:1}).includes("1 giây")) throw Error("valid shared sample");
  if (!effortLine({...single,samples:2}).includes("1 giây")) throw Error("separate singleton groups");
});

Deno.test("manual sample groups retain valid savings and debits for every follow-up split", () => {
  // One shared group, or two distinct kinds with one sample each.
  for (const [samples,first,second] of [[1,15,15],[2,15.5,15.5],[2,15,16],[2,14,16]]) {
    for (let cases=1; cases<=6; cases++) {
      for (let followups=0; followups<=cases; followups++) {
        for (let left=0; left<=cases; left++) {
          if (first!==second && (left===0 || left===cases)) continue;
          const baselines=Array.from({length:cases},(_,i)=>i<left?first:second);
          const manual=baselines.slice(followups).reduce((sum,value)=>sum+value,0);
          const seconds={manual,handling:10*cases,rework:cases};
          const savedSeconds=manual-seconds.handling-seconds.rework;
          const line=effortLine({cases,samples,followups,seconds,savedSeconds});
          if (!line.startsWith(savedSeconds<0?"Tốn thêm ước tính":"Tiết kiệm ước tính") ||
            !line.includes("Thủ công ước tính")) throw Error(JSON.stringify({samples,baselines,followups,line}));
        }
      }
    }
  }
});

Deno.test("time shortcut follows valid complete or partial receipts only", async () => {
  for (const [values,label] of [
    [{effort:{cases:2,samples:2,savedSeconds:-24.5}},null],
    [{effort:{cases:2,samples:2,followups:1,savedSeconds:-24.5}},"Đối chiếu thời gian · 2 phiếu"],
    [{effortCoverage:{cases:2,measured:1,missingTime:0,missingSample:1}},"Thiếu số đo · 1/2 phiếu"],
    [{effort:{cases:2,samples:1,savedSeconds:0.5}},null],
    [{effortCoverage:{cases:2,measured:1,missingTime:1,missingSample:1}},null],
    [{effort:{cases:3,samples:2,savedSeconds:20}},null],
    [{},null],
  ] as const) {
    const {runtime,buttons,enable}=fixture("ok",{closed:2,closedForRelink:0,verifiedCases:0,resolved:0,...values});
    enable();
    await runtime.dispatch();
    const action=JSON.stringify(buttons);
    if(action.includes("&supportRevision=1&supportGroup=work#support-day")!==!!label ||
      (label && !action.includes(label))) throw Error("time shortcut scope");
  }
});

Deno.test("effort explains the mixed cohort and excludes closures for relinking", async () => {
  const { runtime, sends, enable } = fixture("ok", {
    closed: 4, closedForRelink: 2, verifiedCases: 1,
    effort: { cases: 3, samples: 2, savedSeconds: 120 },
  });
  enable();
  await runtime.dispatch();
  for (const part of ["Tiết kiệm ước tính · 2 phút · 3 phiếu · 2 mẫu",
    "Trong 3 phiếu đủ điều kiện: AI 1 · Nhân viên 2", "trung vị", "30 ngày"]) {
    if (!sends[0]?.includes(part)) throw Error(part);
  }
});

Deno.test("effort rejects inconsistent measured and incomplete cohorts without dropping the report", async () => {
  for (const invalid of [
    { effort: { cases: 2, samples: 2, savedSeconds: 120 } },
    { effortCoverage: { cases: 2, measured: 1, missingTime: 0, missingSample: 1 } },
    { closedForRelink: 4, verifiedCases: 2 },
    { verifiedCases: 1.5 },
    { resolved: 0 },
    { verifiedCases: undefined },
    { closedForRelink: null },
  ]) {
    const { runtime, sends, enable } = fixture("ok", {
      closed: 3, closedForRelink: 1, verifiedCases: 1,
      effort: "effortCoverage" in invalid ? undefined : { cases: 3, samples: 2, savedSeconds: 120 },
      ...invalid,
    });
    enable();
    await runtime.dispatch();
    if (!sends[0]?.includes("Tiết kiệm ước tính · Cần đối soát số phiếu") ||
      sends[0].includes("2 phút") || sends[0].includes("Đã đo 1/2") ||
      !sends[0].includes("Bot đặt phòng: 1 đơn")) throw Error("inconsistent cohort");
  }
});

Deno.test("bot seat breakdown uses bot orders for collection and the paid bot subset for seats", async () => {
  const seatCheck = { seated: 3, waiting: 2, review: 1, closed: 1, refunded: 1, botPaid: 6 };
  const good = { seated: 2, waiting: 1, review: 1, closed: 1, refunded: 1 };
  for (const botSeats of [good, undefined, { ...good, waiting: 0 }, { ...good, closed: 2, seated: 1 },
    { ...good, seated: 1.5, waiting: 1.5 }, { ...good, review: -1, seated: 4 }]) {
    const { runtime, sends, enable } = fixture("ok", {
      orders: 12, paidOrders: 8, botOrders: 9, players: 4, seatCheck, botSeats,
    });
    enable();
    await runtime.dispatch();
    const text = sends[0];
    if (!text.includes("trong 8 lượt thu đủ · Có ghế 3") ||
      !text.includes("Lượt do bot tạo, thu đủ trước 06:00, chưa trừ hoàn tiền: 6/9 lượt (66,7%)") ||
      text.includes("Trong 6 lượt qua bot thu đủ · Có ghế 2 (33,3%) · Chờ ghế 1 (16,7%) · Cần kiểm tra 1 · Đã hoàn 1 · Đã đóng/hủy 1") !== (botSeats === good) ||
      text.includes("lượt qua bot thu đủ · Có ghế ") !== (botSeats === good) ||
      text.includes("Ghế qua bot · Chưa đủ dữ liệu") !== (botSeats !== good)) throw Error("wrong bot seat cohort");
  }
});

Deno.test("morning bot seat rates use the paid bot cohort and link to that revision", async () => {
  for (const waiting of [7, 0]) {
    const botSeats = { seated: 54, waiting, closed: 7 - waiting, refunded: 0, review: 0 };
    const f = fixture("ok", {
      revision: 4, orders: 110, botOrders: 82, paidOrders: 80, botSeats,
      seatCheck: { botPaid: 61, seated: 60, waiting: 10, closed: 7, refunded: 1, review: 2, historyVerified: 67 },
    });
    f.enable();
    if (await f.runtime.dispatch() !== "accepted") throw Error("dispatch");
    const text = f.sends[0];
    const rates = "61 lượt qua bot thu đủ · Có ghế 54 (88,5%) · Chờ ghế " + (waiting ? "7 (11,5%)" : "0 (0%)");
    if (!text.includes("61/82 lượt (74,4%)") || !text.includes("Trong nhóm thu đủ · Có ghế 75% · Chờ ghế 12,5%") ||
      text.split(rates).length !== 2 || text.length > 4096 ||
      !JSON.stringify(f.buttons[0]).includes("&supportRevision=4&supportGroup=seat-bot#support-day")) {
      throw Error("wrong seat denominator or source");
    }
  }
});

Deno.test("no bot orders differs from bot orders with no paid registrations", async () => {
  for (const botOrders of [0, 2]) {
    const { runtime, sends, enable } = fixture("ok", {
      orders: 3, paidOrders: 1, botOrders,
      seatCheck: { seated: 1, waiting: 0, review: 0, closed: 0, refunded: 0, botPaid: 0 },
    });
    enable();
    await runtime.dispatch();
    if (sends[0].includes("Lượt do bot tạo, thu đủ trước 06:00, chưa trừ hoàn tiền: 0/2 lượt (0%)") !== (botOrders === 2) ||
      sends[0].includes("0/0 lượt") || sends[0].includes("lượt qua bot thu đủ · Có ghế ") || sends[0].includes("Ghế qua bot ·")) throw Error("empty bot denominator");
  }
});

Deno.test("lookup totals omit impossible account counts without losing the owner summary", async () => {
  const valid = { ticket: 2, food: 1, journey: 0, accounts: 2 };
  for (const privateLookups of [valid, undefined, { ...valid, accounts: 4 }, { ...valid, food: -1 },
    { ...valid, accounts: 0 }, { ...valid, journey: "1" }]) {
    const { runtime, sends, buttons, enable } = fixture("ok", { privateLookups });
    enable();
    await runtime.dispatch();
    const action = JSON.stringify(buttons);
    if (action.includes("Tra cứu riêng · 3 lượt") !== (privateLookups === valid) ||
      action.includes("&supportRevision=1&supportGroup=lookups#support-day") !== (privateLookups === valid)) {
      throw Error("lookup source shortcut");
    }
    if (!sends[0]?.includes("CSKH") || sends[0].includes("Tra cứu riêng") !== (privateLookups === valid)) {
      throw Error("invalid lookup counts");
    }
  }
});

Deno.test("support acceptance counts distinct peers even without private lookup evidence", async () => {
  for (const supportAccepted of [2, 0, undefined, null, -1, 4, 1.5, "2"]) {
    const { runtime, sends, buttons, enable } = fixture("ok", { contacts: 3, answers: 0, supportAccepted });
    enable();
    await runtime.dispatch();
    const shown = supportAccepted === 2 || supportAccepted === 0;
    const action = JSON.stringify(buttons);
    if (action.includes("CSKH · 2 tài khoản") !== (supportAccepted===2) ||
        action.includes("&supportRevision=1&supportGroup=support#support-day") !== (supportAccepted===2) ||
        action.includes("supportGroup=served")) throw Error("invalid support shortcut");
    if (!sends[0]?.includes("Tài khoản có tin CSKH xếp hàng: 3") ||
      sends[0].includes("Telegram đã nhận phản hồi CSKH cho") !== shown ||
      (shown && !sends[0].includes("phản hồi CSKH cho " + supportAccepted + " tài khoản")) ||
      sends[0].includes("Chỉ tra cứu 0")) throw Error("incorrect support cohort");
  }
});

Deno.test("served Telegram peers union is distinct from linked accounts and queued contacts", async () => {
  const good = { supportOnly: 1, lookupOnly: 2, both: 1 };
  for (const telegramServed of [good, undefined, { ...good, both: -1 }, { ...good, both: 1.5 },
    { ...good, supportOnly: 3 }, { ...good, lookupOnly: 3 }, { ...good, lookupOnly: 0, both: 0 }]) {
    const { runtime, sends, buttons, enable } = fixture("ok", {
      contacts: 3, privateLookups: { ticket: 1, food: 1, journey: 1, accounts: 2 }, telegramServed,
    });
    enable();
    await runtime.dispatch();
    const action = JSON.stringify(buttons);
    if (action.includes("Đã phục vụ · 4 tài khoản Telegram") !== (telegramServed===good) ||
        action.includes("&supportRevision=1&supportGroup=served#support-day") !== (telegramServed===good) ||
        action.includes("supportGroup=support")) throw Error("invalid served shortcut");
    const line = "Telegram đã nhận phản hồi cho 4 tài khoản · Chỉ CSKH 1 · Chỉ tra cứu 2 · Cả hai 1";
    if (!sends[0]?.includes("Tra cứu riêng đã ghi nhận · 2 tài khoản") ||
      sends[0].includes("Telegram đã nhận phản hồi cho") !== (telegramServed === good) ||
      (telegramServed === good && !sends[0].includes(line))) throw Error("invalid served union");
  }
});

Deno.test("owner first response alert requires the complete frozen backlog", async () => {
  const good = { cashier: { late: 2, within: 1, unrated: 1, replied: 1 },
    support: { late: 0, within: 1, unrated: 0, replied: 0 } };
  for (const slaAtClose of [good, undefined, { cashier: good.cashier }, { ...good, bad: good.support },
    { ...good, support: { ...good.support, late: -1, within: 2 } }]) {
    const { runtime, sends, enable } = fixture("ok", { waiting: 4, assigned: 2, slaAtClose });
    enable();
    await runtime.dispatch();
    const expected = slaAtClose === good
      ? "5 chờ phản hồi đầu · 2 quá hạn · 1 chưa có hạn · Thu ngân 2"
      : "Chưa đủ dữ liệu";
    if (!sends[0]?.includes("Hạn phản hồi lúc 06:00 · " + expected)) throw Error("SLA coverage");
  }
});

Deno.test("owner reminder totals stay separate from contacts and never include source ids", async () => {
  const good = { accepted: 3, suppressed: 2, unknown: 1, pending: 4, id: "private-source-id" };
  const empty = { accepted: 0, suppressed: 0, unknown: 0, pending: 0 };
  for (const reminderDelivery of [good, empty, undefined, { ...good, unknown: -1 },
    { ...good, pending: 1.5 }, { ...good, accepted: "3" }, { ...good, suppressed: null }]) {
    const { runtime, sends, enable } = fixture("ok", { contacts: 2, reminderDelivery });
    enable();
    await runtime.dispatch();
    const expected = reminderDelivery === good
      ? "Telegram nhận 3 · Chặn 2 · Chưa rõ 1 · Đang xử lý lúc 06:00 4"
      : reminderDelivery === empty
      ? "Telegram nhận 0 · Chặn 0 · Chưa rõ 0 · Đang xử lý lúc 06:00 0"
      : "Chưa đủ dữ liệu";
    if (!sends[0]?.includes("Lời nhắc lịch giải · " + expected) ||
      !sends[0].includes("Tài khoản có tin CSKH xếp hàng: 2") || sends[0].includes(good.id) || sends[0].length > 4096) {
      throw Error("incorrect reminder coverage");
    }
  }
});

Deno.test("overflow keeps the brief and whole alert groups even when one group cannot fit", () => {
  const brief = ["CLB", "Bản 2", "Chờ nhận: 3"];
  const link = "https://example.org/?supportRevision=2";
  const text = ownerMessage([...brief, "x".repeat(4096)], [], link, [], brief,
    ["Ghế\n" + "x".repeat(4096), "Đơn cần kiểm tra: 4", "F&B\nĐã thu: 2"]);
  if (!text.startsWith(brief.join("\n")) || !text.endsWith(link) || text.length > 4096 ||
    text.includes("Ghế") || !text.includes("Đơn cần kiểm tra: 4\nF&B\nĐã thu: 2")) throw Error("split alerts");
});

Deno.test("daily commands require a Telegram timestamp before requesting a subscription change", async () => {
  const { runtime, calls, sends, enable } = fixture("ok");
  enable();
  for (const text of ["/daily_on", "/daily_off"]) {
    for (const date of [undefined, null, 0, -1, 1.5, "1700000000"]) {
      await runtime.webhook(new Request("http://localhost", {
        method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "local" },
        body: JSON.stringify({ update_id: 1, message: {
          message_id: 9, date, text, chat: { id: 81, type: "private" }, from: { id: 81, is_bot: false },
        } }),
      }));
    }
  }
  if (calls.length || sends.length) throw Error("undated command processed");
});

Deno.test("Owner checks current delivery rights after claim and before sending", async () => {
  for (const mode of ["revoked", "unavailable", "malformed"]) {
    const { runtime, sends, calls, enable } = fixture(mode);
    enable();
    if (await runtime.dispatch() !== "unknown" || sends.length ||
      calls.map(path => path.split("_").at(-1)).join() !== "claim,authorize,finish") throw Error(mode);
  }
});

Deno.test("daily bot orders count separate service IDs once and never replace missing groups with zero", async () => {
  const base = { foodCreated: 2, foodPaid: 1, foodShipped: 1, foodCancelled: 1,
    bundles: { confirmed: 1, partial: 1, review: 2, cancelled: 3, expired: 4, undated: 5 } };
  for (const [override, expected] of [
    [{}, "7 đơn · Trong đó F&B 2 · Đăng ký 1 · Phòng 1 · Xe 3"],
    [{ botOrders: 0, rooms: 0, rides: 0, nights: 0, foodCreated: 0, foodPaid: 0, foodShipped: 0, foodCancelled: 0 },
      "0 đơn · Trong đó F&B 0 · Đăng ký 0 · Phòng 0 · Xe 0"],
    [{ foodCreated: undefined }, "Chưa đủ dữ liệu"],
    [{ rooms: null }, "Chưa đủ dữ liệu"],
    [{ botOrders: 3 }, "Cần đối soát"],
    [{ rides: -1 }, "Cần đối soát"],
    [{ foodCreated: "2" }, "Cần đối soát"],
    [{ rooms: Number.MAX_SAFE_INTEGER }, "Cần đối soát"],
  ] as const) {
    const { runtime, sends, buttons, enable } = fixture("ok", { ...base, ...override });
    enable();
    await runtime.dispatch();
    const json = JSON.stringify(buttons);
    const linked = expected.startsWith("7 đơn");
    if (json.includes("Đơn bot tạo · 7") !== linked ||
        json.includes("&supportRevision=1&supportGroup=orders#support-day") !== linked) throw Error(expected);
    const label = "Bot tạo trong ngày (kể cả hủy) · ";
    if (sends[0]?.split(label).length !== 2 ||
      !sends[0].split("Lời mời phản hồi trong ngày")[0].includes(label + expected)) throw Error(expected);
  }
});

Deno.test("a delayed owner claim or authorization cannot start a digest send", async () => {
  const now = Date.now;
  for (const mode of ["late", "late-auth"]) {
    const { runtime, sends, calls, enable } = fixture(mode);
    enable();
    try {
      if (await runtime.dispatch() !== "unknown" || sends.length ||
        !calls.at(-1)?.endsWith("finish")) throw Error(mode);
    } finally {
      Date.now = now;
    }
  }
});

Deno.test("Owner distinguishes queued contacts, incomplete coverage and contradictory receipts", async () => {
  const lookups = { ticket: 2, food: 1, journey: 0, accounts: 1 };
  const lookupOnly = { supportOnly: 0, both: 0, lookupOnly: 2 };
  for (const [metrics, expected] of [
    [{}, "Tài khoản Telegram đã phục vụ · Chưa đủ dữ liệu"],
    [{ supportAccepted: 0, answers: 0 }, "phản hồi CSKH cho 0 tài khoản · Chưa gộp tra cứu riêng"],
    [{ supportAccepted: 0, answers: 1 }, "Tài khoản Telegram đã phục vụ · Cần đối soát"],
    [{ privateLookups: lookups, telegramServed: lookupOnly, answers: 1 }, "Tài khoản Telegram đã phục vụ · Cần đối soát"],
    [{ privateLookups: lookups, telegramServed: lookupOnly, answers: 0 }, "Telegram đã nhận phản hồi cho 2 tài khoản"],
    [{ privateLookups: lookups, telegramServed: { ...lookupOnly, both: 1 }, supportAccepted: 3 },
      "Tài khoản Telegram đã phục vụ · Cần đối soát"],
  ] as const) {
    const { runtime, sends, enable } = fixture("ok", metrics);
    enable();
    if (await runtime.dispatch() !== "accepted" || sends.length !== 1) throw Error("delivery");
    const text = sends[0];
    if (!text.includes(expected) || !text.includes("Tài khoản có tin CSKH xếp hàng: 3") ||
      ("privateLookups" in metrics && !text.includes("1 tài khoản VinPoker")) ||
      (expected.includes("đối soát") && text.includes("Telegram đã nhận phản hồi")) ||
      !text.endsWith("&supportRevision=1#support-day") || text.length > 4096) throw Error(expected);
  }
});
