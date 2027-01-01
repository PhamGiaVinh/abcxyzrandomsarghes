// Compiled app with intercepted Auth. Optional support RPCs use the disposable loopback fixture.
const { chromium } = require("playwright");
const { mkdtempSync, readFileSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");

const out = mkdtempSync(join(tmpdir(), "vp-owner-route-"));
console.log(out);
const origin = "http://127.0.0.1:56485", api = "http://127.0.0.1:56484";
// Only the synthetic owner-reminders snapshot. Authentication and RPC are intercepted.
const backlogFixture = require.main===module && process.env.VINPOKER_TEST_BACKLOG
  ? JSON.parse(readFileSync(process.env.VINPOKER_TEST_BACKLOG,"utf8")) : null;
const club = backlogFixture?.club ?? "92000000-0000-4000-8000-000000000001";
const id = backlogFixture?.viewer ?? "91000000-0000-4000-8000-000000000001";
const ticket = "93000000-0000-4000-8000-000000000001";
const day = "2026-12-01", path = "/club/admin/daily-digest";
const target = path + "?club=" + club + "&date=" + day + "&supportRevision=2";
const user = {
  id,
  email: "owner@example.test",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  role: "authenticated",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const registrations = Array.from({ length: 7 }, (_, i) =>
  "94000000-0000-4000-8000-00000000000" + (i + 1));
const opening = "95000000-0000-4000-8000-000000000001";
const other = "95000000-0000-4000-8000-000000000002";
const charge = n => "96000000-0000-4000-8000-00000000000"+n;
const followup = "98000000-0000-4000-8000-000000000001";
const previous = "98000000-0000-4000-8000-000000000002";
const snap = {
  revision: 2,
  day,
  timezone: "Asia/Ho_Chi_Minh",
  start: day + "T06:00:00+07:00",
  endExclusive: "2026-12-02T06:00:00+07:00",
  generatedAt: "2026-12-02T07:00:00+07:00",
  opened: 1,
  closed: 1,
  backlog: 1,
  waiting: 1,
  assigned: 0,
  uncertainStaff: 0,
  oldestWaitingSeconds: 3600,
  sources: {
    opened: [ticket],
    closed: [followup],
    waiting: [ticket],
    assigned: [],
    uncertainStaff: [],
  },
  activity: {
    contacts: ["882:1"],
    answers: ["882:1","882:2","882:3","882:4"],
    offers: [],
    clarifications: [],
    decisions: [],
    unconfirmed: [],
  },
  feedback: { resolved: ["882:1"], unresolved: [], ratings: {}, csat: null },
  verifiedCases:{["97000000-0000-4000-8000-000000000001"]:"882:1"},
  standaloneCases:{
    [opening]:{source:"882:1",outcome:"verified"},
    [other]:{source:"882:2",outcome:"open"},
  },
  chatDay:{roots:{[opening]:opening,[other]:opening},turns:2},
  intakeUsage:{
    [opening]:{source:"882:1",request:charge(1),day:null,state:"no_hold",micros:"0"},
    [other]:{source:"882:2",request:charge(2),day:null,state:"no_hold",micros:"0"},
  },
  directTurns:{
    "882:4":{case:opening,parent:"882:3",request:charge(4),day,state:"used",micros:"4"},
    "882:3":{case:opening,parent:"882:1",request:charge(3),day,state:"used",micros:"5"},
  },
  registrations: {
    created: registrations, players: registrations.slice(0, 4), reentries: registrations.slice(4),
    paid: registrations.slice(0, 6), bot: [...registrations.slice(0, 5), registrations[6]],
    movements: [],
    seatCheck: {
      asOf: "2026-12-02T07:00:00+07:00", botPaid: registrations.slice(0, 5),
      states: Object.fromEntries(["waiting", "review", "seated", "refunded", "closed", "waiting"]
        .map((state, i) => [registrations[i], state])),
    },
  },
};
const queue = {
  club,
  asOf: "2026-12-02T08:00:00+07:00",
  pending: [{
    id: ticket,
    dept: "cashier",
    zone: snap.timezone,
    revision: 1,
    opened_at: "2026-12-02T05:00:00+07:00",
    due: "2026-12-02T07:30:00+07:00",
    overdue: true,
    destinations: [],
  }],
};
async function generatedDigest(revision) {
  const {loadFixtureDefinition, materializeCanonicalSnapshotFixture, materializeSnapshotCreatedEvent} =
    await import("../../automation-platform/src/fixtures.js");
  const {buildDigestArtifactFromCanonicalSnapshot} = await import("../../automation-platform/src/domain/digest.js");
  const fixture = loadFixtureDefinition();
  const tenant = fixture.clubs[0];
  const scheduled = fixture.scheduled_events.find(row => row.club_id === tenant.club_id);
  tenant.club_id = scheduled.club_id = club;
  tenant.timezone = snap.timezone;
  tenant.canonical_snapshot_template.snapshot_version = revision;
  const snapshot = materializeCanonicalSnapshotFixture({club:tenant,scheduled,nowMs:Date.parse(snap.generatedAt)});
  const event = materializeSnapshotCreatedEvent({club:tenant,scheduled,snapshot});
  return buildDigestArtifactFromCanonicalSnapshot({event,club:{...tenant,canonical_snapshot:snapshot}});
}
async function checkServiceMorning(panel,group,snapshot) {
  if(group==="reopen-7"){
    const {eligible,reopened,unobserved}=snapshot.staffReopen7;
    assert.deepEqual([eligible.length,Object.keys(reopened).length,unobserved.length],[2,1,1]);
    await panel.getByText("Mở lại trong 7 ngày · 1/2 yêu cầu do nhân viên xử lý · 50%",{exact:true}).waitFor();
    assert.deepEqual(await panel.locator("li").allTextContents(),[
      ...eligible.map(id=>"Phiếu gốc "+id+" · "+(reopened[id]?"Tiếp nối "+reopened[id]:"Không ghi nhận mở lại")),
      "Thiếu bằng chứng theo dõi · "+unobserved[0],
    ]);
    return;
  }
  if(group==="guests"){
    const {linked,unlinked}=snapshot.guestReach;
    assert.deepEqual([linked.length,unlinked.length],[1,71]);
    await panel.getByText("Tài khoản VinPoker đã phục vụ · 1",{exact:true}).waitFor();
    await panel.getByText("Telegram có lượt chưa ghép · 71",{exact:true}).waitFor();
    const lists=panel.locator("ol");
    assert.equal(await lists.count(),2);
    for(const [index,groups] of [linked,unlinked].entries()){
      assert.deepEqual(await lists.nth(index).locator("li").allTextContents(),groups.map(ids=>ids.join(" · ")));
    }
    return;
  }
  const ai=Object.entries(snapshot.aiBacklog);
  const refs=status=>ai.filter(([,r])=>r.status===status).map(([id,r])=>id+" · "+r.source);
  const staff=[...snapshot.sources.waiting,...snapshot.sources.assigned];
  const open=[...staff,...refs("open")];
  assert.deepEqual([staff.length,open.length,refs("review").length],[16,72,1]);
  await panel.getByText("Tồn toàn CLB lúc 06:00 · 72",{exact:true}).waitFor();
  const shown=panel.locator("ul li span");
  if(group==="club-review"){
    await panel.getByRole("button",{name:"Cần kiểm tra riêng · 1",pressed:true}).waitFor();
    assert.deepEqual(await shown.allTextContents(),refs("review"));
    await panel.getByText("Các yêu cầu này chưa tính vào tổng tồn.",{exact:true}).waitFor();
    return;
  }
  const captured=[];
  for(let offset=0;offset<open.length;offset+=20){
    if(offset)await panel.getByRole("button",{name:"Trang sau"}).click();
    await panel.getByText((offset+1)+"–"+Math.min(offset+20,open.length)+" / 72",{exact:true}).waitFor();
    captured.push(...await shown.allTextContents());
  }
  assert.deepEqual(captured.sort(),open.sort());
  await panel.getByRole("button",{name:"Nhân viên · 16"}).click();
  assert.deepEqual((await shown.allTextContents()).sort(),staff.sort());
  await panel.getByRole("button",{name:"Từ ngày trước · 3"}).click();
  assert.deepEqual((await shown.allTextContents()).sort(),[
    ...staff.filter(id=>!snapshot.sources.opened.includes(id)),
    ...ai.filter(([,r])=>r.status==="open" && r.carried).map(([id,r])=>id+" · "+r.source),
  ].sort());
  await panel.getByRole("button",{name:"Cần kiểm tra riêng · 1"}).click();
  assert.deepEqual(await shown.allTextContents(),refs("review"));
}

async function run(browser, width, root, local, mode = "owner", scenario = "matching", clubId = local?.club ?? club) {
  const club = clubId;
  const changedTotal = scenario === "changed";
  const stale = scenario === "stale";
  const v2 = !local && mode === "owner" && process.env.VINPOKER_TEST_DIGEST_V2==="1"
    ? await generatedDigest(stale ? snap.revision - 1 : snap.revision) : null;
  if(v2 && changedTotal) v2.content_payload.metrics.registered_players.value++;
  const reportDay = local?.day ?? day;
  const revision = local?.revision ?? 2;
  const expectedTicket = local?.ticket ?? ticket;
  const scoped = local
    ? path + "?club=" + club + "&date=" + reportDay + "&supportRevision=" +
      revision
    : target;
  const responses = [], scopeReads = [], artifactReads = [];
  const pgV2=local?.archivedOwner && process.env.VINPOKER_PG_DIGEST_V2==="1";
  const delayed = local?.delayedLookup;
  const gate = delayed ? Promise.withResolvers() : null;
  const account = mode === "unconfirmed"
    ? { ...user, email_confirmed_at: null }
    : user;
  const group = ["reopen-7","guests","club-open","club-review","backlog","seat-waiting","case-open","case-verified","case-staff","case-unknown","orders","seat-review","served","model-costs","lookups","support","work","food-bot","seat-paid","seat-bot","seat-seated","seat-history","seat-refunded","seat-closed","bot-entries","ratings","invitations","campaign"].includes(scenario) ? scenario : null;
  const destination = (mode === "foreign"
    ? scoped.replace(club, club.slice(0, -1) + "2")
    : scoped) + (group ? "&supportGroup="+group : "");
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    serviceWorkers: "block",
    locale: "vi-VN",
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const calls = [], errors = [], workReads = [];
  page.on("pageerror", (e) => errors.push(e.name));
  let denied = false, logins = 0, disconnected = false;
  const attempts = [];
  const approvalTest=(!local || (local.changeAudience && !local.supportOnly && !local.inboxTarget)) &&
    process.env.VINPOKER_APPROVAL_TEST==="1";
  let approvalResult;
  const approvalReads=[], agendaWrites=[], shiftWrites=[];
  let shiftReceipt;
  const decisions=[], marketing=new Map();
  let agendaReceipt;
  await context.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    const p = url.pathname;
    if (url.origin === origin) {
      if (root instanceof Map) {
        const name=req.resourceType()==="document"?"index.html":p.slice(1);
        const body=root.get(name);
        if (!body) return route.abort();
        const type={html:"text/html",css:"text/css",js:"application/javascript",json:"application/json",
          svg:"image/svg+xml",woff2:"font/woff2",png:"image/png"}[name.split(".").pop()];
        return route.fulfill({body,contentType:type??"application/octet-stream"});
      }
      const file = join(
        root,
        req.resourceType() === "document" ? "index.html" : p,
      );
      if (
        !existsSync(file) ||
        !/\.(html|css|js|json|png|svg|woff2?|webp|ico|jpg)$/.test(file)
      ) return route.abort();
      return route.fulfill({ path: file });
    }
    if (url.origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "access-control-allow-headers":
        req.headers()["access-control-request-headers"] || "*",
    };
    const send = (json, status = 200) =>
      route.fulfill({ headers, json, status });
    if (req.method() === "OPTIONS") {
      return route.fulfill({ headers, status: 204 });
    }
    if (p === "/auth/v1/token") {
      logins++;
      return send({
        user: account,
        access_token: "offline",
        refresh_token: "offline",
        token_type: "bearer",
        expires_in: 3600,
      });
    }
    if (p === "/auth/v1/user") return send(account);
    if (p === "/rest/v1/clubs") return send([{ id: club,name:local?.intake?"AI TEST B":"AI TEST A" }]);
    if (local?.inboxTarget && p === "/rest/v1/rpc/cashier_club_ids") {
      assert.deepEqual(req.postDataJSON(),{_user_id:id});
      const scope = await local.read("cashier_club_ids",req.postDataJSON(),false);
      assert.deepEqual(scope.data,[club]);
      return send(scope.data,scope.status);
    }
    if (
      local?.archivedOwner && p === "/rest/v1/rpc/list_owner_daily_digest_clubs"
    ) {
      const result = await local.read(
        "list_owner_daily_digest_clubs",
        {},
        denied,
      );
      scopeReads.push(result);
      return send(result.data, result.status);
    }
    if (
      local?.archivedOwner &&
      p === "/rest/v1/rpc/get_latest_owner_daily_digest_artifact"
    ) {
      const payload = req.postDataJSON();
      const result = await local.read(
        "get_latest_owner_daily_digest_artifact",
        payload,
        false,
      );
      artifactReads.push({ payload, status: result.status, data: result.data });
      return send(result.data, result.status);
    }
    if (p === "/rest/v1/rpc/list_owner_daily_digest_clubs") {
      return send([{ club_id: club, club_name: "VinPoker TEST" }]);
    }
    if (!local && ["/rest/v1/rpc/assistant_effort_receipt","/rest/v1/rpc/assistant_work_report"].includes(p)) {
      workReads.push([p.split("/").at(-1),req.postDataJSON()]);
      const median=p.endsWith("assistant_effort_receipt")?100:150;
      const sample="98000000-0000-4000-8000-000000000003";
      const group={locale:"vi",kind:"faq",complexity:2};
      const row={...group,n:1,samples:[sample],median,handling:50,rework:10};
      return send({club,day,revision:2,from:"2026-11-01",until:"2026-11-30",
        sampleEvidence:{[sample]:{...group,day:"2026-11-12",seconds:median}},
        cases:[{...row,id:followup,previous,saved:-60},
          {...row,id:Object.keys(snap.verifiedCases)[0],saved:median-60}],savedSeconds:median-120});
    }
    if (local?.archivedOwner && group!=="work" && p === "/rest/v1/rpc/assistant_effort_receipt") {
      const result=await local.read("assistant_effort_receipt",req.postDataJSON(),denied);
      return send(result.data,result.status);
    }
    if (pgV2 && p === "/rest/v1/rpc/assistant_owner_operating_sources") {
      const result=await local.read("assistant_owner_operating_sources",req.postDataJSON(),denied);
      return send(result.data,result.status);
    }
    if (pgV2 && p === "/rest/v1/rpc/assistant_owner_payroll_sources") {
      const result=await local.read("assistant_owner_payroll_sources",req.postDataJSON(),denied);
      return send(result.data,result.status);
    }
    if (pgV2 && p === "/rest/v1/rpc/assistant_owner_payout_sources") {
      const result=await local.read("assistant_owner_payout_sources",req.postDataJSON(),denied);
      return send(result.data,result.status);
    }
    if (p === "/rest/v1/rpc/assistant_owner_digest_v2") {
      if (gate) {
        artifactReads.push(req.postDataJSON());
        await gate.promise;
        return send(delayed.v2);
      }
      if(!pgV2) return send(null);
      const payload=req.postDataJSON();
      const result=await local.read("assistant_owner_digest_v2",payload,denied);
      artifactReads.push({payload,status:result.status,data:result.data});
      return send(result.data,result.status);
    }
    if (p === "/rest/v1/rpc/get_latest_owner_daily_digest_artifact") {
      if (gate) {
        artifactReads.push(req.postDataJSON());
        return send(delayed.v1 ?? null);
      }
      return send(v2);
    }
    if (p.startsWith("/rest/v1/rpc/assistant_") ||
        (local?.supportOnly && p==="/rest/v1/rpc/get_tour_revenue_buy_close_v1")) {
      const method = p.split("/").pop();
      if(approvalTest && local && ["assistant_marketing_review_detail","assistant_campaign_decide","assistant_private_approve"].includes(method)){
        const args=req.postDataJSON(), read=method==="assistant_marketing_review_detail";
        if(!read){
          const expected=method==="assistant_private_approve"?marketing.get("private")?.id:marketing.get("campaign")?.review;
          if(!expected || expected!==(args.p_batch??args.p_review))return send({code:"wrong_review"},400);
          decisions.push(method);
        }
        const result=await local.read(method,args,denied);
        if(result.status!==200)console.log("marketing fixture",method,result.status,result.data?.code);
        if(read && result.data?.status==="pending")marketing.set(args.p_kind,result.data);
        if(!read && result.status===200)return send({message:"TEST lost acknowledgement"},503);
        return send(result.data,result.status);
      }
      if(approvalTest && local && ["assistant_shift_review_state","assistant_review_shifts","assistant_publish_shifts"].includes(method)){
        const args=req.postDataJSON();
        const task=approvalResult.data.items.find(x=>x.kind==="shift");
        const read=method==="assistant_shift_review_state";
        const expected=read?{p_club:club,p_day:task.work_day}:task.stage==="review"?
          {p_club:club,p_day:task.work_day,p_id:task.id,p_revision:1,p_decision:"approved"}:
          {p_club_id:club,p_work_date:task.work_day,p_id:task.id,p_revision:1};
        if(JSON.stringify(Object.keys(args).sort())!==JSON.stringify(Object.keys(expected).sort()) ||
          Object.keys(expected).some(k=>args[k]!==expected[k]))return send({code:"wrong_shift"},400);
        if(!read)shiftWrites.push(method);
        const result=await local.read(method,args,denied);
        if(result.status!==200)console.log("shift fixture",method,result.status,result.data?.code);
        if(read && result.data?.publication)shiftReceipt=result.data.publication;
        if(!read && result.status===200)return send({message:"TEST response lost after commit"},503);
        return send(result.data,result.status);
      }
      if(approvalTest && local && ["assistant_tour_agenda","assistant_decide_agenda"].includes(method)){
        const args=req.postDataJSON();
        if(method==="assistant_decide_agenda"){
          const task=approvalResult.data.items.find(x=>x.kind==="agenda");
          assert.deepEqual(args,{p_club:club,p_id:task.id,p_revision:1,p_action:task.stage==="review"?"approve":"publish"});
          agendaWrites.push(args.p_action);
        }
        const result=await local.read(method,args,denied);
        assert.equal(result.status,200,method+" "+result.data?.code);
        if(method==="assistant_tour_agenda"){
          const task=approvalResult.data.items.find(x=>x.kind==="agenda");
          const v=result.data;
          assert.deepEqual([v.id,String(v.revision),v.actor,v.source,Date.parse(v.expires_at),v.owner,v.expired,v.rows[0].name],
            [task.id,task.revision,task.creator,task.source,Date.parse(task.deadline),true,false,"TEST event"]);
        }
        if(result.data?.receipt)agendaReceipt=result.data.receipt;
        return send(result.data,result.status);
      }
      if(approvalTest && method==="assistant_approval_inbox"){
        approvalReads.push(req.postDataJSON());
        if(local){
          const result=await local.read(method,req.postDataJSON(),denied);
          approvalResult=result;
          return send(result.data,result.status);
        }
        return send({club_id:club,viewer:id,as_of:"2031-01-01T10:00:00Z",
          items:["shift","agenda","campaign","private"].map((kind,i)=>({
            kind,id:registrations[i],creator:ticket,revision:"3",source:"TEST",
            stage:i===0?"publish":"review",deadline:"2031-01-01T14:00:00Z",
            ...(i===0?{work_day:"2031-01-03"}:{}),
            ...(i>=2?{post_id:registrations[2],send_at:"2031-01-01T18:00:00Z"}:{}),
          }))});
      }
      calls.push([method, req.postDataJSON()]);
      if (local) {
        if (disconnected && method==="assistant_inbox") return route.abort("internetdisconnected");
        const result = await local.read(method, req.postDataJSON(), denied);
        if (local.retry && method==="assistant_staff_send") {
          attempts.push({args:req.postDataJSON(),result});
          if (attempts.length===1 && result.status===200 && result.data==="queued") {
            disconnected=true;
            return route.abort("connectionreset");
          }
        }
        if (result.status===204) return route.fulfill({headers,status:204});
        responses.push(result);
        if(local.archivedOwner && method==="assistant_wage_review" && req.postDataJSON().p_expense &&
          width===390 && result.status===200)return send({message:"TEST lost decision response"},503);
        if(local.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="correction" &&
          method==="assistant_correct_support_day" && width===390 && result.status===200)
          return send({message:"TEST lost correction response"},503);
        return send(result.data, result.status);
      }
      if (method === "assistant_owner_period") return send({
        club,from:day,until:day,period:"range",sources:[{day,revision:2}],
        metrics:{contacts:1,answers:4,verified:1,opened:0,closed:0,backlog:0,registrations:0,rooms:0,rides:0,meals:0},
        intake:{total:2,verified:1,staff:0,open:1,unknown:0},
        intakeCosts:{cases:2,verified:1,chatDays:1,turns:2,pending:0,without:1,micros:"9",verifiedMicros:"9",days:[day]},
      });
      if (method === "assistant_support_version") return send(v2
        ? {...snap,crmSource:{club,day,revision:snap.revision,readAt:snap.generatedAt}} : snap);
      if (method === "assistant_sla_queue") {
        return denied ? send({ code: "42501" }, 403) : send(queue);
      }
      return send({ code: "unexpected" }, 400);
    }
    return send([]);
  });
  try {
    if (local) assert.equal(local.destination, (group ? destination : scoped) + "#support-day");
    await page.goto(
      origin +
        (mode === "owner" && local
          ? local.destination
          : destination + "#support-day"),
    );
    await page.locator('input[type="email"]:visible').fill(user.email);
    assert.equal(new URL(page.url()).searchParams.get("next"), destination);
    assert.equal(calls.length, 0);
    await page.locator('input[type="password"]:visible').fill(
      "offline-fixture",
    );
    await page.locator('[role="tabpanel"]:visible button.gradient-gold')
      .click();
    if (mode !== "owner") {
      if (mode === "unconfirmed") {
        await page.waitForURL(origin + "/verify-email");
      } else await page.getByText("Bạn không có quyền xem CLB này").waitFor();
      assert.equal(await page.locator("#support-day").count(), 0);
      assert.equal(logins, 1);
      assert.deepEqual(calls, []);
      if (local?.archivedOwner && mode === "foreign") {
        assert.deepEqual(scopeReads.map((r) => r.data.map((c) => c.club_id)), [[
          club,
        ]]);
        assert.deepEqual(artifactReads, []);
      }
      console.log("PASS no support read", mode);
      return;
    }
    if(local?.periodWork){
      await page.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
      await page.getByLabel("Từ ngày",{exact:true}).fill(reportDay);
      await page.getByText("Xem kỳ đã chọn",{exact:true}).click();
      const region=page.getByRole("region",{name:"Thời gian tiết kiệm theo kỳ"});
      await region.getByText("Đối chiếu theo ngày có phiếu",{exact:true}).click();
      const show=region.getByText("Xem phiếu và mẫu",{exact:true});
      await show.click();
      const hide=region.getByText("Ẩn phiếu và mẫu",{exact:true});
      await hide.waitFor();
      const effort=responses.at(-3).data.effort;
      const work=responses.at(-1).data;
      const scope={p_club:club,p_day:reportDay,p_revision:revision};
      assert.equal(calls.at(-3)[0],"assistant_owner_period");
      assert.deepEqual(calls.slice(-2),[["assistant_support_version",scope],
        ["assistant_work_report",{...scope,p_from:effort.from,p_until:effort.until}]]);
      assert.equal(work.savedSeconds,null);
      assert.equal(work.cases.length,10);
      for(const c of work.cases)
        await region.getByText("Nhân viên · "+c.id+" · "+c.locale,{exact:true}).waitFor();
      assert.equal(await region.getByText("Chưa có số đo cho phiếu này",{exact:true}).count(),8);
      assert.equal(await region.getByText("Thiếu mẫu phù hợp",{exact:true}).count(),1);
      const median=region.locator("summary").filter({hasText:"Trung vị"}).first();
      await median.click();
      for(const id of work.cases.find(c=>c.samples?.length).samples)
        await region.getByText(id,{exact:true}).waitFor();
      assert.equal(await region.locator("input,button").count(),1);
      assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await median.locator("..").evaluate(n=>n.scrollIntoView({block:"center",behavior:"instant"}));
      await page.screenshot({path:join(out,"period-cases-"+width+".png")});
      await hide.click();
      denied=true;
      await show.click();
      await page.getByText("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.").waitFor();
      assert.equal(responses.at(-1).status,403);
      assert.equal(await region.count(),0);
      console.log("PASS period work receipts and revocation",width);
      return;
    }
    if(local?.periodPeers){
      await page.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
      await page.getByLabel("Từ ngày",{exact:true}).fill("2024-04-30");
      await page.getByLabel("Đến ngày",{exact:true}).fill("2024-05-01");
      await page.getByText("Xem kỳ đã chọn",{exact:true}).click();
      const panel=page.getByRole("region",{name:"Tài khoản Telegram trong kỳ"});
      await panel.getByText("3 tài khoản Telegram đã có phản hồi").waitFor();
      await panel.getByText("Đối chiếu từng tài khoản").click();
      const rows=panel.getByRole("listitem");
      assert.equal(await rows.count(),3);
      const paired=rows.filter({hasText:"Cả hai"});
      const show=paired.getByText("Xem mã sự kiện");
      await show.click();
      await paired.getByText("998:0",{exact:true}).waitFor();
      const revisions=[["2024-05-01",1],["2024-04-30",2]];
      assert.deepEqual(calls.slice(-2),revisions.map(([p_day,p_revision])=>
        ["assistant_support_version",{p_club:club,p_day,p_revision}]));
      const receipt=responses.at(-1).data.privateLookups.journey[0];
      await paired.getByText(receipt,{exact:true}).waitFor();
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
      await panel.screenshot({path:join(out,"period-peers-"+width+".png")});
      await paired.getByText("Ẩn mã sự kiện").click();
      denied=true;
      await show.click();
      await page.getByText("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.").waitFor();
      assert.equal(responses.at(-1).status,403);
      assert.equal(await panel.count(),0);
      assert.deepEqual(errors,[]);
      console.log("PASS cross-month peer, pinned answer and corrected lookup, revoked read",width);
      return;
    }
    if(local?.periodOrders){
      await page.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
      await page.getByText("Xem kỳ đã chọn",{exact:true}).click();
      const block=page.getByRole("region",{name:"Đơn bot tạo trong kỳ"});
      const live=local.orderIndex!==undefined;
      await block.getByText(live?"6 đơn":"5 đơn",{exact:true}).waitFor();
      await block.getByText("Xem đơn theo ngày",{exact:true}).click();
      const links=block.getByRole("link");
      assert.deepEqual(await links.allInnerTexts(),[live?"01/07/2024 · Bản 2 · 4 đơn":"01/07/2024 · Bản 1 · 3 đơn","02/07/2024 · Bản 1 · 2 đơn"]);
      for(const [i,date] of ["2024-07-01","2024-07-02"].entries()){
        assert.equal(await links.nth(i).getAttribute("href"),path+"?club="+club+"&date="+date+"&supportRevision="+(live && i===0?2:1)+"&supportGroup=orders#support-day");
      }
      await block.getByText(live?"Đăng ký 3 · Phòng 1 · Xe 0 · F&B 0":"Đăng ký 2 · Phòng 1 · Xe 0 · F&B 0",{exact:true}).waitFor();
      await block.getByText("Đăng ký 0 · Phòng 0 · Xe 1 · F&B 1",{exact:true}).waitFor();
      assert.deepEqual(calls,[["assistant_owner_period",{p_club:club,p_day:"2024-07-02",p_period:"from:2024-07-01"}]]);
      assert.deepEqual(errors,[]);
      assert.ok(await block.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
      await block.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      if(live){
        const i=local.orderIndex;
        const targetDay=i===0?"2024-07-01":"2024-07-02";
        const revision=i===0?2:1;
        if(i===0) await block.screenshot({path:join(out,"period-corrected-"+width+".png")});
        await links.nth(i).click();
        const list=page.locator('details[open][data-morning="orders"]');
        await list.locator("li").first().waitFor();
        const order=n=>"83000000-0000-4000-8000-0000000000"+n;
        const expected=i===0?[[11,12,13],[21]]:[[31],[41]];
        assert.deepEqual(await list.locator("h4").allTextContents(),i===0?["Đăng ký · 3","Phòng · 1"]:["Xe · 1","F&B · 1"]);
        for(const [index,ids] of expected.entries()){
          assert.deepEqual(await list.locator("ul").nth(index).locator("li").allTextContents(),ids.map(order));
        }
        assert.deepEqual(calls.slice(1),[["assistant_support_version",{p_club:club,p_day:targetDay,p_revision:revision}]]);
        const saved=responses[1].data;
        assert.deepEqual([saved.day,saved.revision],[targetDay,revision]);
        if(i===0){
          assert.equal(saved.bookings.rooms[order(21)],3);
          assert.deepEqual(saved.registrations.reentries,[order(12),order(13)]);
        }else assert.deepEqual(saved.food.cancelled,[order(41)]);
        assert.equal(logins,1);
        assert.deepEqual(errors,[]);
        assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
        await list.screenshot({path:join(out,"period-day-"+i+"-"+width+".png")});
        console.log("PASS PostgREST period link to exact service IDs",targetDay,revision,width);
        return;
      }
      await block.screenshot({path:join(out,"period-orders-"+width+".png")});
      console.log("PASS five service orders on two pinned days and matching daily links",width);
      return;
    }
    if(group==="bot-entries" && local?.archivedOwner) {
      const panel=page.locator('details[open][data-morning="bot-entries"]');
      await panel.getByText("Đăng ký qua bot · 2 lượt",{exact:true}).waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:1}]]);
      const [prior,first,again,manual]=local.feeReceipts;
      const reg=responses[0].data.registrations;
      assert.equal(first.kind,"initial");
      assert.equal(again.kind,"reentry");
      assert.ok(Date.parse(prior.at)<Date.parse(responses[0].data.start));
      assert.equal(manual.at,null);
      assert.deepEqual(reg.paid,[first.order,again.order,manual.order].sort());
      assert.deepEqual(reg.movements,[first.payment,again.payment,manual.payment].sort());
      assert.deepEqual(await panel.locator("h5").allTextContents(),["Lần đầu · 1 lượt · Thu đủ 1","Re-entry · 1 lượt · Thu đủ 1"]);
      assert.deepEqual(await panel.locator("li").allTextContents(),["Thu đủ · "+first.order,"Thu đủ · "+again.order]);
      await page.waitForTimeout(600);
      const box=await panel.locator("summary").boundingBox();
      assert.ok(box && box.y>=65 && box.y+box.height<=825,JSON.stringify(box));
      assert.ok(await panel.evaluate(el=>el.clientWidth>=el.scrollWidth && document.activeElement===el.querySelector("summary")));
      await page.screenshot({path:join(out,"mixed-"+width+".png")});
      console.log("PASS paid initial and reentry with matching Cashier references, prior day and manual excluded",width);
      return;
    }
    if(group==="bot-entries") {
      const panel=page.locator('details[open][data-morning="bot-entries"]');
      await panel.getByText("Đăng ký qua bot · 3 lượt",{exact:true}).waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:4}]]);
      const {bot,paid,reentries}=responses[0].data.registrations;
      assert.equal(reentries.length,0);
      assert.equal(bot.filter(id=>paid.includes(id)).length,2);
      assert.deepEqual(await panel.locator("h5").allTextContents(),["Lần đầu · 3 lượt · Thu đủ 2","Re-entry · 0 lượt · Thu đủ 0"]);
      assert.deepEqual(await panel.locator("li").allTextContents(),
        bot.map(id=>(paid.includes(id)?"Thu đủ":"Chưa ghi nhận thu đủ")+" · "+id));
      await page.waitForTimeout(600);
      const box=await panel.locator("summary").boundingBox();
      assert.ok(box && box.y>=65 && box.y+box.height<=825,JSON.stringify(box));
      assert.ok(await panel.evaluate(el=>el.clientWidth>=el.scrollWidth && document.activeElement===el.querySelector("summary")));
      await page.screenshot({path:join(out,"bot-entries-"+width+".png")});
      console.log("PASS registration split by payment and entry type",width);
      return;
    }
    if(group==="food-bot") {
      const panel=page.locator('[data-morning="food-bot"]');
      await panel.locator("details[open] li").first().waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      const sales=responses[0].data.foodSales;
      assert.equal(sales.afterCancellations,-70000);
      assert.equal(sales.sources.length,1);
      const [row]=sales.sources;
      assert.ok(!row.sale && row.cancel && row.payment && row.order);
      const text=await panel.innerText();
      for(const value of [row.order,row.payment,row.cancel,"Thu kỳ trước","-70.000 ₫"]) assert.ok(text.includes(value));
      await page.waitForTimeout(600);
      const title=await panel.locator("h4").boundingBox();
      assert.ok(title && title.y>=65 && title.y+title.height<=825,JSON.stringify(title));
      assert.ok(await panel.evaluate(el=>document.activeElement===el),"focus");
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"overflow");
      await page.screenshot({path:join(out,"food-bot-"+width+".png")});
      console.log("PASS prior period food receipts",width);
      return;
    }
    if (local?.morningPaths && (group==="invitations" || group==="ratings")) {
      const panel=page.locator('[data-morning="'+group+'"]');
      await panel.waitFor();
      await page.waitForFunction(key=>document.activeElement?.dataset.morning===key,group);
      assert.equal(page.url().split("#")[0],origin+destination);
      assert.equal(logins,1);
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      assert.deepEqual(responses,[{status:200,data:local.snapshot}]);
      const {invitations:i,feedback:f}=local.snapshot;
      if(group==="invitations"){
        assert.deepEqual([i.sent.length,i.confirmed.length,i.unresolved.length,i.rated.length],[24,12,6,12]);
        await panel.getByText("Đã chấm sao · 12/24 · 50%",{exact:true}).waitFor();
        await panel.getByText("Xác nhận đã giải quyết · 12/24 · 50%",{exact:true}).waitFor();
        assert.deepEqual(await panel.locator("details[open] li").allInnerTexts(),i.sent.map(id=>
          id+" · "+(i.confirmed.includes(id)?"Đã giải quyết":i.unresolved.includes(id)?"Chưa giải quyết":"Chưa trả lời")+
          (i.rated.includes(id)?" · Đã chấm sao":"")));
        assert.ok(!i.sent.includes("719:1"));
      }else{
        await panel.getByText("CSAT 3,31/5 · 13 lượt chấm",{exact:true}).waitFor();
        assert.equal(await panel.locator("details[open]").count(),3);
        for(const [score,count,status] of [[1,1,"Chưa xác nhận"],[2,6,"Chưa giải quyết"],[5,6,"Đã giải quyết"]]){
          const rows=panel.locator("details[open]").filter({hasText:score+" sao · "+count+" lượt"});
          const expected=Object.keys(f.ratings).filter(id=>f.ratings[id]===score);
          assert.equal(expected.length,count);
          if(score===1) assert.deepEqual(expected,["719:1"]);
          assert.deepEqual((await rows.locator("li").allInnerTexts()).sort(),expected.map(id=>id+" · "+status).sort());
        }
      }
      assert.equal(calls.length,1);
      assert.deepEqual(errors,[]);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
      await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
      await panel.screenshot({path:join(out,group+"-"+width+".png")});
      console.log("PASS morning link after sign-in",group,width);
      return;
    }
    if (local?.checkMismatch) {
      const alert=page.getByText("Tồn toàn CLB lúc 06:00 · Cần đối soát mã yêu cầu",{exact:true});
      await alert.waitFor();
      await page.getByText("Tài khoản VinPoker đã phục vụ · Cần đối chiếu nguồn",{exact:true}).waitFor();
      for (const key of ["guests","club-open"]) assert.equal(await page.locator(`[data-morning="${key}"]`).count(),0);
      const staff=page.locator('details[data-morning="backlog"]');
      await staff.locator("summary").click();
      await staff.getByText(ticket,{exact:false}).first().waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      assert.deepEqual(errors,[]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByText("Đăng nhập thành công!",{exact:true}).first().waitFor({state:"hidden",timeout:12000});
      await alert.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      assert.ok(await alert.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
      }));
      await page.screenshot({path:join(out,"mismatch-"+width+".png")});
      console.log("PASS conflicting guests and AI queue withheld, staff ticket retained",width);
      return;
    }
    if (group==="reopen-7" || group==="guests" || group==="club-open" || group==="club-review") {
      const section=group==="club-review"?"club-open":group;
      const panel=page.locator('details[open][data-morning="'+section+'"]');
      const summary=panel.locator(":scope > summary");
      await summary.waitFor();
      await page.waitForFunction(g=>document.activeElement?.parentElement?.dataset.morning===g,section);
      assert.equal(page.url().split("#")[0],origin+destination);
      assert.equal(logins,1);
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      assert.ok(await summary.evaluate(el=>el.getBoundingClientRect().top>=0 &&
        el.getBoundingClientRect().bottom<=innerHeight));
      if(local?.morningPaths){
        assert.deepEqual(responses,[{status:200,data:local.snapshot}]);
        await checkServiceMorning(panel,group,local.snapshot);
        assert.equal(calls.length,1);
      } else if (group==="reopen-7") {
        assert.match(await summary.innerText(),/1\/2 yêu cầu do nhân viên xử lý · 50%/);
        assert.deepEqual(await panel.locator("li").allTextContents(),[
          "Phiếu gốc "+opening+" · Tiếp nối "+charge(1),
          "Phiếu gốc "+other+" · Không ghi nhận mở lại",
          "Thiếu bằng chứng theo dõi · "+charge(2),
        ]);
      } else if (group==="guests") {
        await panel.getByText("Tài khoản VinPoker đã phục vụ · 1").waitFor();
        await panel.getByText("882:1 · 882:3 · 882:4",{exact:true}).waitFor();
        await panel.getByText("Telegram có lượt chưa ghép · 1").waitFor();
        await panel.getByText("882:2",{exact:true}).waitFor();
      } else {
        await panel.getByText("Tồn toàn CLB lúc 06:00 · 2").waitFor();
        await panel.getByText(ticket,{exact:true}).waitFor();
        await panel.getByText(other+" · 882:2",{exact:true}).waitFor();
        await panel.getByRole("button",{name:"Cần kiểm tra riêng · 1"}).click();
        await panel.getByText(/882:10$/).waitFor();
        assert.equal(await panel.getByText(ticket,{exact:true}).count(),0);
      }
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1));
      assert.deepEqual(errors,[]);
      await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
      const last=panel.locator("li").last();
      await last.evaluate(row=>{row.parentElement.scrollTop=row.parentElement.scrollHeight;});
      await page.waitForFunction(g=>{
        const list=document.querySelector('details[open][data-morning="'+g+'"]');
        const row=Array.from(list.querySelectorAll("li")).at(-1);
        const box=row.getBoundingClientRect();
        return box.bottom<innerHeight && row.contains(document.elementFromPoint(box.left+box.width/2,box.bottom-3));
      },section);
      await panel.screenshot({path:join(out,group+"-"+width+".png")});
      console.log("PASS morning link after sign-in",group,width);
      return;
    }
    if(group==="work") {
      const panel=page.locator('details[open][data-morning="work"]');
      await panel.getByText(/Số liệu tại lúc lập bản tin/).waitFor();
      assert.deepEqual(calls,["assistant_support_version","assistant_effort_receipt"].map(name=>
        [name,{p_club:club,p_day:reportDay,p_revision:revision}]));
      const receipt=responses[1].data;
      assert.equal(await panel.locator("input,button").count(),0);
      assert.equal(receipt.revision,revision);
      assert.equal(receipt.day,reportDay);
      assert.equal(receipt.club,club);
      // Check the landing position before clicking the samples can scroll the page.
      await page.waitForTimeout(600);
      const summary=await panel.locator(":scope > summary").boundingBox();
      assert.ok(summary && summary.y>=65 && summary.y+summary.height<=825,JSON.stringify(summary));
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await page.screenshot({path:join(out,"time-"+width+".png")});
      if(local.archivedOwner) {
        assert.equal(receipt.savedSeconds,null);
        await panel.getByText("Chưa đủ số đo để ước tính",{exact:true}).waitFor();
        await panel.getByText("Đủ dữ liệu 1/10 phiếu",{exact:true}).waitFor();
        await panel.getByText("Thiếu thời gian xử lý và sửa lại · 8 phiếu",{exact:true}).waitFor();
        await panel.getByText("Thiếu mẫu thủ công phù hợp · 1 phiếu",{exact:true}).waitFor();
      } else {
        assert.equal(receipt.savedSeconds,-24.5);
        await panel.getByText("Tốn thêm 24,5 giây",{exact:true}).waitFor();
        const [row]=receipt.cases;
        assert.equal(row.samples.length,2);
        assert.equal(row.median-row.handling-row.rework,-24.5);
        await panel.locator("details summary").click();
        for(const id of row.samples) {
          const sample=panel.getByText(id,{exact:true});
          await sample.waitFor();
          await sample.scrollIntoViewIfNeeded();
          assert.ok(await sample.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          }),"sample hidden");
          assert.ok((await panel.innerText()).includes(receipt.sampleEvidence[id].seconds+" giây"));
        }
      }
      await panel.screenshot({path:join(out,"receipt-"+width+".png")});
      console.log("PASS frozen effort receipt",local.archivedOwner?"partial 1/10":"negative with two samples",width);
      return;
    }
    if (group==="model-costs") {
      const panel=page.locator('[data-morning="model-costs"]');
      await panel.waitFor();
      await page.waitForFunction(()=>document.activeElement?.getAttribute("data-morning")==="model-costs");
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      assert.equal(await panel.locator("details[open]").count(),3);
      const intake=local?.intake;
      const turns=intake?Object.values(intake.directTurns):[];
      if(intake){
        assert.deepEqual(responses,[{status:200,data:intake}]);
        assert.equal(turns.length,2);
        assert.equal(Object.keys(intake.intakeUsage).length,6);
        const charges=[...Object.values(intake.intakeUsage),...turns].filter(row=>row.day);
        const shown=await panel.getByText(/^Mã đối soát · /).allTextContents();
        assert.deepEqual(shown.sort(),charges.map(row=>"Mã đối soát · "+row.request).sort());
        for(const [event,row] of Object.entries(intake.directTurns)){
          const line=panel.getByText(event+" · Trả lời "+row.parent,{exact:true}).locator("..");
          await line.getByText("Mã đối soát · "+row.request,{exact:true}).waitFor();
        }
      }
      for(const label of intake?["Bình quân trên 6 hội thoại Telegram · 0,000004 USD",
        "Bình quân trên 6 yêu cầu · 0,000004 USD",
        "Bình quân trên 3 yêu cầu khách xác nhận AI đã giải quyết · 0,000003 USD",
        "Không gọi model trong cả yêu cầu · 4/6 (66,7%)",
        "Cả yêu cầu · 0,000014 USD"]:["Bình quân trên 1 hội thoại Telegram · 0,000009 USD",
        "Bình quân trên 2 yêu cầu · 0,000005 USD",
        "Bình quân trên 1 yêu cầu khách xác nhận AI đã giải quyết · 0,000009 USD",
        "Không gọi model trong cả yêu cầu · 1/2 (50%)",
        "Mã đối soát · "+charge(3),"Mã đối soát · "+charge(4)]) {
        await panel.getByText(label,{exact:true}).waitFor();
      }
      await page.waitForTimeout(400);
      const heading=await panel.locator("h4").first().boundingBox();
      assert.ok(heading && heading.y>=65 && heading.y<250,JSON.stringify(heading));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(out,"cost-start-"+width+".png")});
      const last=panel.getByText("Mã đối soát · "+(intake?turns[1].request:charge(4)),{exact:true});
      assert.ok(await last.evaluate(el=>{
        el.scrollIntoView({block:"center",behavior:"instant"});
        const b=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
      }));
      assert.deepEqual(errors,[]);
      await page.screenshot({path:join(out,"cost-turn-"+width+".png")});
      console.log(intake?"PASS Telegram cost link, pinned PG snapshot, six cases, three confirmed, two follow-ups and all charge IDs":"PASS model cost shortcut after login, one chat, two cases, two linked charges, one confirmed",width);
      return;
    }
    if (local?.netPayTest) {
      const {tour,rows}=local.netPayTest;
      await page.getByText("Xem báo cáo CSKH · Bản "+revision,{exact:true}).click();
      const summary=page.getByText("Giải "+tour+" · 1 lượt qua bot",{exact:true});
      await summary.click();
      const section=summary.locator("..");
      await section.getByText("Xem sổ chi theo giải trong ngày",{exact:true}).click();
      await section.getByText("Đối chiếu lương cơ bản của giải",{exact:true}).click();
      const panel=section.getByRole("region",{name:"Lương cơ bản theo giải"});
      await panel.getByText("Sau điều chỉnh đã trả trong ngày · 30.000 ₫",{exact:true}).waitFor();
      const scope={p_club:club,p_day:day,p_revision:revision};
      assert.deepEqual(calls,[["assistant_support_version",scope],["assistant_tour_expense_groups",{...scope,p_tour:tour}],["assistant_day_base_pay",scope]]);
      assert.equal(await panel.getByText(/Cùng số tiền với/).count(),1);
      const text=await panel.innerText();
      for (const row of rows) assert.ok(text.includes(row.id));
      assert.ok(text.includes("Chưa trả · 5.000 ₫") && text.includes("Tổng phân bổ · 30.000 ₫"));
      assert.ok(!text.includes("90.001 ₫") && !text.includes("Tổng chi bổ sung đã trả bằng"));
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      await panel.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      const bounds=await panel.boundingBox();
      assert.ok(bounds && bounds.y>=65 && bounds.y+bounds.height<=825,JSON.stringify(bounds));
      await panel.screenshot({path:join(out,"net-pay-"+width+".png")});
      console.log("PASS paid journal chain 37000 - 9000 + 2000, unpaid 5000 excluded, single allocation hint",width);
      return;
    }
    if(group==="lookups") {
      const panel=page.locator('[data-morning="lookups"]');
      await panel.waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      const report=responses[0].data;
      assert.equal(report.day,reportDay);
      assert.equal(report.revision,revision);
      if (gate) {
        await panel.locator("details[open]").first().waitFor();
        await page.waitForFunction(()=>document.activeElement?.getAttribute("data-morning")==="lookups");
        assert.equal(await page.getByText(/^V2 · Bản /).count(),0);
        gate.resolve();
        const scope={p_club_id:club,p_business_date:reportDay};
        const reads=[{...scope,p_revision:revision}];
        if (delayed.kind==="missing") {
          await page.getByText("Đây là khoản phải trả, không phải doanh thu của CLB.",{exact:true}).waitFor();
          await page.locator("dd").filter({hasText:/^17$/}).first().waitFor();
          reads.push(scope);
        } else if (delayed.kind==="stale") {
          await page.getByText("Không đọc được báo cáo",{exact:true}).waitFor();
          assert.equal(await page.getByText("Đối chiếu tài chính ngày này",{exact:true}).count(),0);
        } else {
          await page.getByText("V2 · Bản "+revision+" · "+report.timezone,{exact:false}).first().waitFor();
        }
        assert.deepEqual(artifactReads,reads);
      }
      const source=report.privateLookups;
      assert.equal(source.accounts.length,2);
      assert.deepEqual(new Set(source.accounts),new Set([...source.ticket,...source.journey]));
      const shortcut=page.getByRole("button",{name:"Tra cứu riêng · 3 lượt",exact:true});
      await shortcut.waitFor();
      for (const action of ["telegram","summary"]) {
        if(action==="summary") {
          await panel.locator("details").evaluateAll(rows=>rows.forEach(row=>row.open=false));
          await shortcut.click();
        }
        await page.waitForTimeout(600);
        assert.equal(await panel.evaluate(el=>el===document.activeElement),true);
        const heading=await panel.locator("h4").boundingBox();
        assert.ok(heading && heading.y>=65 && heading.y<=630,JSON.stringify(heading));
        assert.equal(await panel.locator("details[open]").count(),4);
        for (const [i,key] of ["accounts","ticket","food","journey"].entries()) {
          const row=panel.locator("details").nth(i);
          assert.equal(await row.locator("summary strong").innerText(),String(source[key].length));
          assert.deepEqual(await row.locator("li:visible").allTextContents(),source[key]);
          // A fixed footer can cover a row that still matches Playwright's :visible.
          const last = row.locator("li").last();
          assert.ok(await last.evaluate(el=>{
            const b=el.getBoundingClientRect();
            return b.bottom<=innerHeight && el.contains(document.elementFromPoint(b.left+b.width/2,b.bottom-2));
          }),"receipt obscured on " + action + " " + width + " " + key);
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      assert.equal(calls.length,1);
      await panel.screenshot({path:join(out,"lookup-link-"+(delayed ? delayed.kind+"-" : "")+width+".png")});
      assert.deepEqual(errors,[]);
      if (gate) console.log("PASS delayed V2 after pinned lookup focus",delayed.kind,"support revision",revision,width);
      console.log("PASS pinned lookups after login and summary, 2 accounts, 3 receipts",width);
      return;
    }
    if(group==="served" || group==="support") {
      const combined = group==="served";
      const panel = page.locator('[data-morning="'+group+'"]');
      await panel.waitFor();
      const report = responses[0].data;
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      assert.equal(report.day,reportDay);
      assert.equal(report.revision,revision);
      if(combined) {
        const ids=report.privateLookups;
        const expected=[Array.from({length:11},(_,i)=>"721:"+(1490+i)),
          [...ids.food,...ids.journey].sort(),["721:1489 · "+ids.ticket[0]]];
        await panel.getByText("Telegram đã nhận phản hồi cho 14 tài khoản",{exact:true}).waitFor();
        assert.equal(await panel.locator("details[open]").count(),3);
        for (const [i,rows] of expected.entries()) {
          assert.deepEqual(await panel.locator("details").nth(i).locator("li:visible").allTextContents(),rows);
        }
      } else {
        assert.equal(report.telegramServed,undefined);
        assert.deepEqual(await panel.locator("li:visible").allTextContents(),["422:1"]);
      }
      await page.waitForTimeout(600);
      const top=await panel.boundingBox();
      assert.ok(top && top.y>=65 && top.y+top.height<=825,JSON.stringify(top));
      const labels=combined ? panel.locator("summary") : panel.locator("li");
      for(const label of await labels.all()) {
        assert.ok(await label.evaluate(el=>{
          const b=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
        }),"source obscured");
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(out,group+"-link-"+width+".png")});
      console.log("PASS pinned peer sources after login",group,width);
      return;
    }
    if(local?.archivedOwner && group==="campaign"){
      const panel=page.locator('[data-morning="campaign"]');
      await panel.getByText("Có đăng ký sau phản hồi · 1/2 tài khoản · 50%",{exact:true}).waitFor();
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:1}]]);
      const snapshot=responses[0].data;
      const [,initial,reentry]=local.feeReceipts;
      assert.equal(initial.kind,"initial");
      assert.equal(reentry.kind,"reentry");
      assert.equal(snapshot.privateCampaigns.responded.length,2);
      const [match]=snapshot.campaignRegistrations;
      assert.ok(snapshot.privateCampaigns.responded.includes(match.response));
      assert.deepEqual(snapshot.campaignRegistrations,[{response:match.response,orders:[reentry.order]}]);
      const pairs=panel.getByRole("region",{name:"Đăng ký sau phản hồi chiến dịch"});
      await pairs.getByText("1 lượt đăng ký · 0 lần đầu · 1 đăng ký lại",{exact:true}).waitFor();
      assert.deepEqual(await pairs.locator("details[open] li p").allTextContents(),[
        "Lượt gửi có phản hồi · "+match.response,"Đăng ký lại · "+reentry.order]);
      assert.ok(await panel.evaluate(el=>document.activeElement===el && el.scrollWidth<=el.clientWidth));
      assert.deepEqual(errors,[]);
      await panel.screenshot({path:join(out,"campaign-reentry-"+width+".png")});
      console.log("PASS only the subsequent reentry linked to one of two responding accounts",width);
      return;
    }
    if(local?.seatRefresh && (group==="campaign" || group==="ratings")){
      const panel=page.locator('[data-morning="'+group+'"]');
      await panel.waitFor();
      await page.waitForFunction(key=>{
        const el=document.querySelector('[data-morning="'+key+'"]');
        const top=el?.getBoundingClientRect().top;
        return el===document.activeElement && top>=0 && top<innerHeight/2;
      },group,{timeout:5000});
      const snapshot=responses[0].data;
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:4}]]);
      if(group==="campaign"){
        await panel.getByText("3 tin được Telegram xác nhận gửi · 2 tài khoản VinPoker",{exact:true}).waitFor();
        await panel.getByText("Phản hồi trực tiếp · 1 tài khoản · 50%",{exact:true}).waitFor();
        const lists=panel.locator(":scope > details[open]");
        assert.equal(await lists.count(),3);
        for(const [i,key] of ["accepted","accounts","responded"].entries())
          assert.deepEqual(await lists.nth(i).locator("li").allInnerTexts(),snapshot.privateCampaigns[key]);
      }else{
        await panel.getByText("CSAT 4/5 · 1 lượt chấm",{exact:true}).waitFor();
        const votes=Object.entries(snapshot.feedback.ratings);
        assert.equal(votes.length,1);
        assert.equal(votes[0][1],4);
        assert.equal((await panel.locator("details[open] li").innerText()).split(" · ")[0],votes[0][0]);
      }
      assert.deepEqual(errors,[]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(out,group+"-source-"+width+".png")});
      console.log("PASS Telegram to matching PostgREST snapshot",group,width);
      return;
    }
    if(backlogFixture && group==="backlog"){
      const panel=page.locator('details[open][data-morning="backlog"]');
      await panel.locator("summary").waitFor();
      const report=backlogFixture.report;
      const buttons=panel.getByRole("group",{name:"Lọc phiếu lúc 06:00"});
      const all=[...report.sources.waiting,...report.sources.assigned];
      assert.equal(all.length,5);
      const late=report.slaAtClose.cases.filter(row=>!row.reply && row.due && Date.parse(row.due)<Date.parse(report.endExclusive)).map(row=>row.id);
      const complaints=all.filter(ticket=>report.openCategories[ticket]?.kind==="complaint");
      assert.equal(late.length,2);
      assert.equal(complaints.length,2);
      assert.equal(late.filter(key=>complaints.includes(key)).length,1);
      for(const [name,expected] of [["Chờ nhận",report.sources.waiting],["Quá hạn",late],["Khiếu nại",complaints],["Tất cả",all]]){
        const button=buttons.getByRole("button",{name:name+" · "+expected.length,exact:true});
        await button.click();
        assert.equal(await button.getAttribute("aria-pressed"),"true");
        const rows=panel.locator("li");
        assert.deepEqual((await rows.locator("span").allTextContents()).sort(),[...expected].sort());
        if(name==="Quá hạn") assert.ok((await rows.allTextContents()).every(line=>line.includes("Thu ngân · Quá hạn")));
        if(name==="Khiếu nại"){
          const lines=await rows.allTextContents();
          for(const key of complaints) assert.ok(lines.some(line=>line.includes(key) && line.includes("Khiếu nại · Sự kiện "+report.openCategories[key].event)));
          assert.ok(lines.some(line=>line.includes("Từ ngày trước") && line.includes("Quá hạn")));
          assert.ok(lines.some(line=>line.includes("Mở trong ngày") && line.includes("Còn hạn")));
          assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
          await panel.screenshot({path:join(out,"complaints-"+width+".png")});
        }
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      console.log("PASS 5 open, 3 waiting, 2 overdue, 2 complaints, 1 overlapping, one snapshot read",width);
      return;
    }
    if(local?.windowCheck){
      await local.windowCheck(page);
      assert.deepEqual(errors,[]);
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      return;
    }
    if(group) {
      const list=page.locator('details[open][data-morning="'+group+'"]');
      await list.locator("summary").waitFor();
      const saved=responses[0]?.data;
      const sources=group==="orders" ? [saved.registrations.bot,Object.keys(saved.bookings.rooms),
        saved.bookings.rides,saved.food.created] : null;
      const seats=saved.registrations?.seatCheck;
      const cohort=group==="seat-paid" ? saved.registrations.paid :
        group==="seat-bot" ? seats.botPaid : group==="seat-history" ? Object.keys(seats.history) : null;
      const expected=cohort ?? (sources ? sources.flat() : group.startsWith("case-") ? Object.entries(responses[0].data.standaloneCases)
        .filter(([,row])=>"case-"+row.outcome===group).map(([id])=>id)
        :local?.staffRows ? [...responses[0].data.sources.waiting,...responses[0].data.sources.assigned]
        :local ? Object.entries(responses[0].data.registrations.seatCheck.states)
        .filter(([,state])=>"seat-"+state===group).map(([id])=>id)
        :group==="backlog"?[ticket]:[registrations[0],registrations[5]]);
      if(cohort) {
        assert.equal(cohort.length,group==="seat-paid"?5:group==="seat-bot"?2:1);
        assert.equal(await page.locator("details[open][data-morning]").count(),1);
        if(group==="seat-history") {
          const proof=seats.history[cohort[0]];
          const line=await list.locator("li").innerText();
          assert.ok(line.includes(proof.assignment) && line.includes(proof.receipt));
        }
      }
      if(local?.staffRows) {
        const report = responses[0].data;
        assert.equal(report.day, reportDay);
        assert.equal(report.revision, revision);
        assert.equal(await page.locator('details[open][data-morning]').count(),1);
        const lines = await list.locator("li").allTextContents();
        const transferred = group==="case-staff";
        assert.equal(lines.length,transferred ? 12 : 3);
        const tickets = transferred ? local.staffRows : local.staffRows.filter(row=>row.probe>=499);
        for (const {ticket,source,probe} of tickets) {
          const row = lines.filter(line=>line.includes(ticket));
          assert.equal(row.length,1);
          const state = probe===500 ? "Chờ nhận" : probe===499 ? "Đang xử lý" : "Đã đóng";
          assert.ok(row[0].includes(state));
          if (transferred) {
            const id = expected.find(key=>report.standaloneCases[key].source===source);
            assert.ok(id && report.intakeHandoffs[id]===ticket);
            assert.ok(row[0].includes(id) && row[0].includes("Nguồn "+source) && row[0].includes("Phiếu gốc"));
          } else assert.ok(row[0].includes("Mở trong ngày"));
        }
        const prior = lines.filter(row=>row.includes(local.ticket));
        assert.equal(prior.length,transferred ? 0 : 1);
        if (!transferred) assert.ok(prior[0].includes("Từ ngày trước") && prior[0].includes("Chờ nhận"));
      } else if(sources) {
        await list.locator("li").first().waitFor();
        assert.deepEqual(sources.map(ids=>ids.length),[3,1,1,3]);
        assert.equal(await list.locator("ul").count(),4);
        for (const [index,ids] of sources.entries()) {
          assert.deepEqual(await list.locator("ul").nth(index).locator("li").allTextContents(),ids);
        }
        assert.ok(saved.food.cancelled.some(id=>saved.food.created.includes(id)));
        assert.equal(await page.locator('details[open][data-morning]').count(),1);
      } else if(local && !cohort) assert.equal(expected.length,1);
      if(group==="case-staff" && !local?.staffRows) {
        const text = await list.innerText();
        assert.ok(text.includes(ticket) && text.includes("Chờ nhận") && !text.includes(followup));
      }
      const displayed=(await list.locator("li").allTextContents()).map(row=>expected.find(id=>row.includes(id)));
      if(group==="seat-bot") assert.deepEqual(displayed.sort(),[...expected].sort());
      else assert.deepEqual(displayed,expected);
      assert.deepEqual(calls,[["assistant_support_version",{p_club:club,p_day:reportDay,p_revision:revision}]]);
      await page.evaluate(()=>document.fonts.ready.then(()=>true));
      // Let the page finish smooth scrolling and positioning its digest.
      await page.waitForFunction(key=>{
        const box=document.querySelector('details[open][data-morning="'+key+'"] summary')?.getBoundingClientRect();
        return box && box.top>=0 && box.bottom<=innerHeight;
      },group,{timeout:5000});
      await page.waitForTimeout(600);
      const box=await list.locator("summary").boundingBox();
      assert.ok(box && box.y>=0 && box.y+box.height<=900,JSON.stringify(box));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(out,group+"-"+width+".png")});
      if(local && group==="case-open") {
        const usage=responses[0].data.serviceUsage;
        assert.equal(usage.rideSlots,2);
        const summary=page.getByText("Lịch đón có xác nhận lên xe · 2",{exact:true});
        await summary.click({timeout:5000});
        const rows=summary.locator("..").locator("li");
        assert.equal(await rows.count(),2);
        for(const order of usage.orders.filter(o=>o.kind==="ride")) {
          const row=rows.filter({hasText:order.pickup});
          assert.ok((await row.innerText()).includes(order.id));
          assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth));
        }
        await summary.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await page.screenshot({path:join(out,"ride-slots-"+width+".png")});
        console.log("PASS two pickup slots and order sources",width);
      }
      console.log("PASS revision and list after login",group,width);
      return;
    }
    if(approvalTest){
      assert.deepEqual(approvalReads,[]);
      const panel=page.getByRole("heading",{name:/Phê duyệt hiện tại/}).locator("../..");
      await panel.getByRole("button",{name:"Xem việc cần duyệt"}).press("Enter");
      await panel.getByText(/4 việc cần xử lý/).waitFor();
      assert.deepEqual(approvalReads,[{p_club:club}]);
      const links=await panel.getByRole("link").evaluateAll(links=>links.map(a=>a.getAttribute("href")));
      if(local)assert.deepEqual(links,[]);
      else assert.ok(links.every(href=>["/marketing","/floor"].includes(href)));
      if(local){
        assert.equal(approvalResult.status,200);
        const rows=approvalResult.data.items;
        assert.deepEqual(rows.map(r=>r.kind+":"+r.stage).sort(),
          ["agenda:review","campaign:review","private:review","shift:review"]);
        assert.ok(!JSON.stringify(rows).includes("TEST private"));
        const foreign=await local.read("assistant_approval_inbox",{p_club:club},true);
        assert.equal(foreign.status,403);
        assert.equal(foreign.data.code,"42501");
      }
      await panel.locator("summary").first().click();
      await panel.getByText(local?approvalResult.data.items[0].id:registrations[0],{exact:true}).waitFor();
      assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
      const last=panel.getByRole("button",{name:"Xem phân ca",exact:true});
      await last.focus();
      await last.click({trial:true});
      if(width===390)await page.setViewportSize({width,height:1180});
      await panel.screenshot({path:join(out,"approvals-"+width+".png")});
      if(width===390)await page.setViewportSize({width,height:900});
      const openCampaign=panel.getByRole("button",{name:"Xem chiến dịch"});
      const openPrivate=panel.getByRole("button",{name:"Xem tin riêng"});
      const campaign=panel.getByRole("region",{name:"Xem chiến dịch"});
      const direct=panel.getByRole("region",{name:"Xem tin riêng"});
      if(local){
        await openCampaign.click();
        await campaign.getByText("TEST draft",{exact:true}).waitFor();
        await campaign.getByText(/TEST_A/).waitFor();
        await campaign.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await campaign.getByRole("button",{name:"Duyệt và xếp lịch"}).click({trial:true});
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await campaign.screenshot({path:join(out,"campaign-"+width+".png")});
        await openCampaign.click();
        await openPrivate.click();
        await direct.getByText("TEST private",{exact:true}).waitFor();
        await direct.getByText(/987.*1\/1/).waitFor();
        await direct.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await direct.getByRole("button",{name:"Duyệt gửi tin riêng"}).click({trial:true});
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await direct.screenshot({path:join(out,"private-"+width+".png")});
        await openPrivate.click();
        assert.deepEqual(decisions,[]);
        const foreign=await local.read("assistant_marketing_review_detail",{
          p_club:club,p_kind:"private",p_id:marketing.get("private").id,p_review:null},true);
        assert.equal(foreign.status,403);
        assert.equal(foreign.data.code,"42501");
      }
      const openShift=panel.getByRole("button",{name:"Xem phân ca",exact:true});
      const roster=panel.getByRole("region",{name:"Xem phân ca"});
      const reloadShift=roster.getByRole("button",{name:"Tải lại đề xuất"});
      const approveShift=roster.getByRole("button",{name:"Duyệt bản 1"});
      const openAgenda=panel.getByRole("button",{name:"Duyệt lịch giải từ ảnh",exact:true});
      const review=panel.getByRole("region",{name:"Duyệt lịch giải từ ảnh"});
      if(local){
        await openShift.click();
        await roster.getByText(/TEST dealer/).waitFor();
        await roster.getByText(/21:00.*03:00/).waitFor();
        await roster.getByText("Nghỉ trước ca 9 giờ 59 phút · Dưới 10 giờ",{exact:true}).waitFor();
        await roster.getByText("Nghỉ sau ca 8 giờ 1 phút · Dưới 10 giờ",{exact:true}).waitFor();
        console.log("PASS current adjacent shifts in approval inbox",width);
        await roster.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await approveShift.click({trial:true});
        await roster.getByRole("button",{name:"Từ chối"}).click({trial:true});
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await roster.screenshot({path:join(out,"shift-inbox-"+width+".png")});
        await openShift.click();
        await openAgenda.click();
        await review.getByText("TEST event",{exact:true}).waitFor();
        const approve=review.getByRole("button",{name:"Duyệt bản 1"});
        await review.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await approve.click({trial:true});
        await review.getByRole("button",{name:"Từ chối"}).click({trial:true});
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await review.screenshot({path:join(out,"agenda-inbox-"+width+".png")});
        await openAgenda.click();
      }
      if(local && width===1440){
        local.changeAudience();
        await panel.getByRole("button",{name:"Tải lại",exact:true}).click();
        await panel.getByText(/3 việc cần xử lý/).waitFor();
        assert.deepEqual(approvalResult.data.items.map(r=>r.kind+":"+r.stage).sort(),
          ["agenda:review","campaign:preview","shift:review"]);
        assert.equal(await panel.getByText(/Tin riêng/).count(),0);
        console.log("PASS changed target clears private review and requires fresh campaign preview");
        await openAgenda.click();
        await review.getByRole("button",{name:"Duyệt bản 1"}).click();
        await panel.getByText(/Lịch giải · Chờ công bố/).waitFor();
        await openAgenda.click();
        const publish=review.getByRole("button",{name:"Công bố bản 1"});
        page.once("dialog",dialog=>dialog.dismiss());
        await publish.click();
        assert.deepEqual(agendaWrites,["approve"]);
        page.once("dialog",dialog=>dialog.accept());
        await publish.click();
        await panel.getByText(/2 việc cần xử lý/).waitFor();
        await panel.getByText(agendaReceipt.tournaments[0].tournament_id,{exact:true}).waitFor();
        assert.equal(await openAgenda.count(),0);
        assert.deepEqual(agendaWrites,["approve","publish"]);
        console.log("PASS Owner pinned agenda approval, cancel, publish and receipt");
        await openShift.click();
        await approveShift.click();
        await roster.getByRole("alert").waitFor();
        await reloadShift.click();
        await panel.getByText(/Phân ca · Chờ công bố/).waitFor();
        await openShift.click();
        const publishShift=roster.getByRole("button",{name:"Công bố bản 1"});
        await roster.getByText("Nghỉ sau ca 8 giờ 1 phút · Dưới 10 giờ",{exact:true}).waitFor();
        page.once("dialog",dialog=>dialog.dismiss());
        await publishShift.click();
        assert.deepEqual(shiftWrites,["assistant_review_shifts"]);
        page.once("dialog",dialog=>dialog.accept());
        await publishShift.click();
        await roster.getByRole("alert").waitFor();
        await reloadShift.click();
        await panel.getByText(/1 việc cần xử lý/).waitFor();
        await panel.getByText(shiftReceipt.run_id,{exact:true}).waitFor();
        assert.deepEqual(shiftWrites,["assistant_review_shifts","assistant_publish_shifts"]);
        assert.equal(await openShift.count(),0);
        await panel.screenshot({path:join(out,"shift-receipt.png")});
        console.log("PASS Owner overnight roster, lost approval and publication, cancel and exact receipt");
        local.renewMarketing();
        await panel.getByRole("button",{name:"Tải lại",exact:true}).click();
        await panel.getByText(/2 việc cần xử lý/).waitFor();
        await openCampaign.click();
        await campaign.getByText(/TEST_B/).waitFor();
        const schedule=campaign.getByRole("button",{name:"Duyệt và xếp lịch"});
        page.once("dialog",d=>d.dismiss());await schedule.click();
        assert.deepEqual(decisions,[]);
        page.once("dialog",d=>d.accept());await schedule.click();
        await campaign.getByRole("alert").waitFor();
        await campaign.getByRole("button",{name:"Kiểm tra lại quyết định"}).click();
        await panel.getByText(/Đã duyệt lịch đăng/).waitFor();
        await panel.getByText(marketing.get("campaign").review,{exact:true}).waitFor();
        assert.deepEqual(decisions,["assistant_campaign_decide"]);
        await openPrivate.click();
        await direct.getByText("TEST private B",{exact:true}).waitFor();
        const approvePrivate=direct.getByRole("button",{name:"Duyệt gửi tin riêng"});
        page.once("dialog",d=>d.dismiss());await approvePrivate.click();
        assert.deepEqual(decisions,["assistant_campaign_decide"]);
        page.once("dialog",d=>d.accept());await approvePrivate.click();
        await direct.getByRole("alert").waitFor();
        await direct.getByRole("button",{name:"Kiểm tra lại quyết định"}).click();
        await panel.getByText(/Đã duyệt tin riêng/).waitFor();
        await panel.getByText(marketing.get("private").id,{exact:true}).waitFor();
        await panel.getByText(/Không có việc chờ duyệt/).waitFor();
        assert.deepEqual(decisions,["assistant_campaign_decide","assistant_private_approve"]);
        await panel.screenshot({path:join(out,"marketing-receipt.png")});
        console.log("PASS separate campaign and private approvals, cancellation, lost acknowledgements and receipts");
      }
      console.log(local?"PASS PostgREST approval list, source and foreign denial":"PASS simulated live approval list and source",width);
    }
    await page.getByText("Xem báo cáo CSKH · Bản " + revision, { exact: true })
      .click();
    if(local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="correction"){
      const panel=page.locator("[data-support-panel]");
      const button=name=>panel.getByRole("button",{name,exact:true});
      const original=await button("Về bản mới nhất").waitFor().then(()=>responses[0].data);
      assert.equal(original.revision,1);
      await button("Về bản mới nhất").click();
      await panel.getByText("Điều chỉnh báo cáo CSKH",{exact:true}).click();
      const prior=responses[1].data;
      const expected=width===390?1:width===820?3:4;
      assert.equal(prior.revision,expected);
      const args={p_club:club,p_day:reportDay,p_expected:expected,p_reason:"source_fix"};
      const other=async n=>{
        const req={...args,p_expected:n,p_request:require("node:crypto").randomUUID(),p_reason:"reconciliation"};
        const result=await local.read("assistant_correct_support_day",req,false);
        assert.equal(result.status,200);
        assert.equal(result.data.revision,n+1);
        return result.data;
      };
      await panel.getByLabel("Lý do điều chỉnh").selectOption("source_fix");
      const confirm=button("Xác nhận tạo bản "+(expected+1));
      if(width===820)await other(expected);
      await confirm.click();
      if(width===390){
        const lookup=button("Kiểm tra kết quả điều chỉnh");
        await lookup.waitFor();
        assert.equal(responses[2].status,200);
        await other(2);
        await lookup.click();
        await panel.getByText(/Bản 2 · Lịch sử/).waitFor();
        assert.equal(await panel.getByText("Điều chỉnh báo cáo CSKH",{exact:true}).count(),0);
        assert.deepEqual(calls[3],["assistant_correction_receipt",calls[2][1]]);
        assert.deepEqual(responses[3].data,responses[2].data);
        const req=calls[2][1];
        for(const change of [{p_reason:"late_event"},{p_expected:2},{p_request:require("node:crypto").randomUUID()}]){
          assert.deepEqual(await local.read("assistant_correction_receipt",{...req,...change},false),{status:200,data:null});
        }
        for(const method of ["assistant_correction_receipt","assistant_correct_support_day"])
          assert.equal((await local.read(method,req,true)).status,403);
        const replay=await Promise.all([0,1].map(()=>local.read("assistant_correct_support_day",req,false)));
        for(const r of replay)assert.deepEqual(r,responses[2]);
      }else if(width===820){
        await panel.getByText(/Báo cáo đã thay đổi/).waitFor();
        assert.equal(responses[2].status,409);
        assert.equal(responses[2].data.code,"PT409");
        assert.equal(await button("Kiểm tra kết quả điều chỉnh").count(),0);
      }else{
        await panel.getByText("Lý do điều chỉnh · Sửa dữ liệu nguồn",{exact:true}).waitFor();
        assert.equal(responses[2].data.revision,5);
      }
      assert.equal(calls.filter(([method])=>method==="assistant_correct_support_day").length,1);
      assert.deepEqual(calls[2],["assistant_correct_support_day",{...args,p_request:calls[2][1].p_request}]);
      const version=await local.read("assistant_support_version",{p_club:club,p_day:reportDay,p_revision:1},false);
      assert.deepEqual(version.data,original);
      assert.deepEqual(errors,[]);
      await page.screenshot({path:join(out,"correction-"+width+".png")});
      console.log("PASS correction",width,width===390?"lost response, historical lookup, foreign denial and duplicate replay":width===820?"stale owner conflict":"new revision and original intact");
      return;
    }
    if(local?.ptOverlap) {
      const tour=local.feeReceipts[0].tour;
      const summary=page.getByText("Giải "+tour+" · 2 lượt qua bot",{exact:true});
      await summary.click();
      const panel=summary.locator("..");
      await panel.getByText("Xem sổ chi theo giải trong ngày",{exact:true}).click();
      const alert=panel.getByRole("region",{name:"Phiếu lương có giờ giao nhau"});
      await alert.waitFor();
      const args={p_club:club,p_day:reportDay,p_revision:revision,p_tour:tour};
      assert.deepEqual(calls.slice(1),[["assistant_tour_expense_groups",args]]);
      const journal=responses[1].data;
      assert.equal(journal.ptPaid,213003);
      const base=journal.ptReceipts.find(r=>r.amount===71000).id;
      const pairs=journal.ptReceipts.filter(r=>r.id!==base).map(r=>[base,r.id].sort()).sort();
      assert.deepEqual(journal.ptOverlaps,pairs);
      assert.equal(await alert.locator("li").count(),2);
      for(const [i,pair] of pairs.entries()) for(const id of pair)
        assert.ok((await alert.locator("li").nth(i).innerText()).includes(id));
      await panel.getByText("Lương dealer bán thời gian đã trả · 213.003 ₫",{exact:true}).waitFor();
      assert.equal((await local.read("assistant_tour_expense_groups",args,true)).status,403);
      assert.equal(await alert.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      for(const receipt of await alert.locator("li p").all()) {
        await receipt.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.ok(await receipt.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return [r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
        }),"PT receipt obscured");
      }
      await alert.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await page.screenshot({path:join(out,"pt-pairs-"+width+".png")});
      const monthly=panel.getByRole("region",{name:"Phiếu bán thời gian cần đối chiếu với lương tháng"});
      await monthly.waitFor();
      assert.equal(journal.ptMonths.length,1);
      assert.deepEqual(journal.ptMonths[0].receipts,journal.ptReceipts.map(r=>r.id).sort());
      const detail=await monthly.innerText();
      for(const value of ["Đã khóa",journal.ptMonths[0].id,...journal.ptMonths[0].receipts])
        assert.ok(detail.includes(value));
      assert.equal(await monthly.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await monthly.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await page.screenshot({path:join(out,"pt-month-"+width+".png")});
      const split=panel.getByText("Tổng bổ sung lương · 71.000 ₫ · 1 phiếu cùng số tiền",{exact:true});
      await split.click();
      const comparison=split.locator("..");
      const entries=await comparison.locator("li").allInnerTexts();
      const supplements=journal.rows.filter(r=>r.category==="salary_topup" && r.paid);
      assert.equal(supplements.length,2);
      assert.equal(entries.length,3);
      for (const id of [base,...supplements.map(r=>r.id)])
        assert.equal(entries.filter(line=>line.includes(id)).length,1);
      assert.equal(await comparison.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await comparison.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await page.screenshot({path:join(out,"pt-split-"+width+".png")});
      assert.deepEqual(calls.slice(1),[["assistant_tour_expense_groups",args]]);
      console.log("PASS split supplement total vs one of three PT receipts",width);
      console.log("PASS monthly PT evidence, paid pairs and gross total, foreign denied",width);
      return;
    }
    if(v2) {
      const invalid=changedTotal;
      if(invalid) {
        await page.getByText("Không đọc được báo cáo",{exact:true}).waitFor();
        assert.equal(await page.locator("dd").filter({hasText:/^129$/}).count(),0);
      } else {
        await page.locator("dd").filter({hasText:/^128$/}).waitFor();
      }
      const status=page.getByText(invalid?"Chưa có nguồn tài chính và vận hành để đối chiếu":
        stale?"CRM và Digest V2 khác phiên bản":"Cùng kỳ và thời điểm đọc",{exact:true});
      await status.click();
      const sources=status.locator("xpath=ancestor::details[1]");
      await sources.getByText(club+"/"+day+"/"+revision,{exact:true}).waitFor();
      assert.equal(await sources.getByText(v2.artifact_id,{exact:true}).count(),invalid?0:1);
      assert.equal(await sources.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await sources.screenshot({path:join(out,"generated-v2-"+(scenario==="matching"?"":scenario+"-")+width+".png")});
      await status.click();
      console.log("PASS generated V2 with simulated RPC",width,scenario);
    }
    if(local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="basepay"){
      const section=page.getByRole("region",{name:"Lương cơ bản dealer"});
      await section.getByText("Xem phân bổ lương cơ bản dealer",{exact:true}).click();
      await section.getByText("Trong ngày · 120.001 ₫",{exact:true}).click();
      const args={p_club:club,p_day:reportDay,p_revision:revision};
      assert.deepEqual(calls[1],["assistant_day_base_pay",args]);
      const [row]=responses[1].data.rows;
      assert.equal(row.items.length,1);
      assert.equal(row.items[0].tour,local.feeReceipts[0].tour);
      for(const label of ["Tổng lương cơ bản trong ngày · 120.001 ₫","Bàn giải · 30.000 ₫ · 30 phút",
        "Bàn ngoài giải · 0 ₫ · 0 phút","Ngoài bàn, giữ ở cấp ngày · 90.001 ₫ · 90 phút",
        "Giữ ở cấp ngày · 90.001 ₫","30.000 ₫ · 30 phút","Phân công · "+row.items[0].assignment,
        "Phiên · "+row.items[0].session,"Giải · "+row.items[0].tour,"Dòng lương · "+row.payroll]){
        await section.getByText(label,{exact:true}).waitFor();
      }
      assert.equal((await local.read("assistant_day_base_pay",args,true)).status,403);
      assert.equal(await section.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await section.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await section.screenshot({path:join(out,"base-pay-"+width+".png")});
      const tour=row.items[0].tour;
      const summary=page.getByText("Giải "+tour+" · 2 lượt qua bot",{exact:true});
      await summary.click();
      const panel=summary.locator("..");
      await panel.getByText("Xem sổ chi theo giải trong ngày",{exact:true}).click();
      await panel.getByText("Đối chiếu lương cơ bản của giải",{exact:true}).click();
      const review=panel.getByRole("region",{name:"Lương cơ bản theo giải"});
      await review.getByText("Tổng phân bổ · 30.000 ₫",{exact:true}).waitFor();
      await review.getByText("Cùng số tiền với một dòng lương phân bổ.",{exact:true}).first().waitFor();
      assert.deepEqual(calls.slice(2),[["assistant_tour_expense_groups",{...args,p_tour:tour}],["assistant_day_base_pay",args]]);
      const entries=responses[2].data.rows.filter(x=>x.category==="salary_topup");
      assert.equal(entries.length,6);
      assert.deepEqual(responses[2].data.categories.salary_topup,{paid:59000,unpaid:5000,count:6});
      const root=entries.find(x=>x.amount===41000);
      const other=entries.find(x=>x.amount===30000);
      const correction=entries.find(x=>x.amount===-13000);
      assert.equal(correction.adjusts,root.id);
      assert.equal(entries.find(x=>x.amount===2000).adjusts,correction.id);
      assert.equal(entries.find(x=>x.amount===-1000).adjusts,other.id);
      assert.equal(entries.find(x=>!x.paid).adjusts,root.id);
      const hint="Cùng số tiền với một dòng lương phân bổ.";
      assert.equal(await review.getByText(hint,{exact:true}).count(),1);
      const candidate=await review.getByText(hint,{exact:true}).locator("..").innerText();
      assert.ok(candidate.includes(root.id) && candidate.includes("Sau điều chỉnh đã trả trong ngày · 30.000 ₫"));
      const body=await review.innerText();
      assert.ok(body.includes("Sau điều chỉnh đã trả trong ngày · 29.000 ₫") && body.includes("Chưa trả · 5.000 ₫"));
      for(const key of [row.payroll,row.items[0].assignment,...entries.map(x=>x.id)])assert.ok(body.includes(key));
      assert.ok(!body.includes("90.001 ₫"));
      assert.equal(await review.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await review.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await review.screenshot({path:join(out,"tour-base-"+width+".png")});
      console.log("PASS tour salary 41000 - 13000 + 2000 matches once, 30000 - 1000 does not, unpaid 5000 and idle excluded",width);
      console.log("PASS base pay source, assigned and day-only costs, foreign refusal",width);
      if(process.env.VINPOKER_WAGE_REVIEW==="1"){
        const decisions=panel.getByRole("region",{name:"Quyết định của chủ CLB"});
        await decisions.getByText("Xem quyết định của chủ CLB").click();
        const receipt=decisions.getByText("Phiếu "+root.id,{exact:true}).locator("..");
        await receipt.waitFor();
        assert.equal(await decisions.getByText("Phiếu "+entries.find(x=>!x.paid).id,{exact:true}).count(),0);
        const version=[390,820,1440].indexOf(width);
        const selected=width!==820;
        const label=selected?"Đã nằm trong lương":"Ngoài lương";
        const scope={...args,p_tour:tour};
        assert.deepEqual(calls[4],["assistant_wage_review",scope]);
        await receipt.getByRole("button",{name:label,exact:true}).click();
        await receipt.getByRole("button",{name:"Quay lại"}).click();
        assert.equal(calls.length,5);
        await receipt.getByRole("button",{name:label,exact:true}).click();
        await receipt.getByRole("button",{name:"Xác nhận và lưu"}).click();
        if(width===390){
          await decisions.getByText(/Chưa xác minh được kết quả/).waitFor();
          await decisions.getByRole("button",{name:"Đọc lại quyết định",exact:true}).click();
        }
        await receipt.getByText(new RegExp(label+" · Lần "+(version+1))).waitFor();
        assert.deepEqual(calls[5],["assistant_wage_review",{...scope,p_expense:root.id,p_in_salary:selected,
          p_expected:version,p_basis:responses[4].data.basis}]);
        assert.equal(calls.length,width===390?7:6);
        assert.equal((await local.read("assistant_wage_review",calls[5][1],true)).status,403);
        assert.equal(await decisions.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await receipt.screenshot({path:join(out,"wage-choice-"+width+".png")});
        const costs=decisions.getByRole("region",{name:"Chi phí theo quyết định"});
        const paidCount=responses[2].data.rows.filter(x=>x.paid).length;
        await costs.getByText("Lương cơ bản đứng bàn · 30.000 ₫",{exact:true}).waitFor();
        await costs.getByText("Còn "+(paidCount-1)+" phiếu đã trả cần quyết định",{exact:true}).waitFor();
        await costs.getByText((selected?"Trong lương, không cộng lại":"Đã xác nhận ngoài lương")+" · 41.000 ₫",{exact:true}).waitFor();
        await costs.getByText("Chưa đủ căn cứ cộng chi phí.",{exact:true}).waitFor();
        assert.equal(await costs.getByText(/Chi phí đã đối chiếu/).count(),0);
        assert.equal(await costs.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await costs.screenshot({path:join(out,"tour-costs-"+width+".png")});
        console.log("PASS wage allocation, Owner decision, pending receipts and withheld subtotal",width);
        console.log("PASS paid receipt decision, cancel, scope, version, foreign refusal",width,version+1);
        if(process.env.VINPOKER_TOUR_FUNDING==="1"){
          const region=panel.getByRole("region",{name:"Quỹ thưởng toàn giải"});
          await region.getByRole("button",{name:"Đối chiếu quỹ thưởng toàn giải"}).click();
          await region.getByText("Bù quỹ tạm tính · 50.000 ₫",{exact:true}).waitFor();
          await region.getByText("Người chơi góp vào quỹ · 400.000 ₫",{exact:true}).waitFor();
          assert.deepEqual(calls.at(-1),["assistant_tour_funding",{...args,p_tour:tour}]);
          await region.getByText("3 người chơi · 4 lượt đã thu · Đã loại 1 lượt hoàn",{exact:true}).waitFor();
          await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
          await region.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          await region.screenshot({path:join(out,"funding-net-"+width+".png")});
          for(const text of ["Doanh thu phí toàn giải · 68.000 ₫","Trong đó qua bot · 3 lượt · 51.000 ₫","Phí sau bù quỹ · 18.000 ₫"]){
            await region.getByText(text,{exact:true}).waitFor();
          }
          await region.getByText("Chứng từ Cashier (5 đăng ký)").click();
          for(const [i,reg] of local.feeReceipts.entries()){
            const receipt=region.getByText("Đã thu · "+reg.order,{exact:true}).locator("..");
            await receipt.getByText(i===3?/Chưa quy cho bot/:i===2?/Re-entry qua bot/:/Đăng ký qua bot/).waitFor();
            if(i!==3)assert.equal(Date.parse(await receipt.locator("time").getAttribute("datetime")),Date.parse(reg.at));
            assert.ok((await receipt.innerText()).includes("Phí 17.000 ₫"));
          }
          console.log("PASS fee revenue, bot subset, prior day, reentry, manual and signed fee balance",width);
          const refunds=responses.at(-1).data.receipts.filter(x=>x.refunded);
          assert.equal(refunds.length,1);
          assert.equal(refunds[0].movements.length,3);
          await region.getByText("Đã hoàn · "+refunds[0].id,{exact:true}).waitFor();
          const refs=responses.at(-1).data.receipts.flatMap(x=>x.movements);
          assert.equal(refs.length,7);
          assert.equal(new Set(refs).size,7);
          for(const key of refs){
            const entry=region.getByText(key,{exact:true});
            await entry.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
            assert.ok(await entry.evaluate(el=>{
              const b=el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
            }));
          }
          assert.equal(await region.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          await region.screenshot({path:join(out,"tour-funding-"+width+".png")});
          assert.equal((await local.read("assistant_tour_funding",calls.at(-1)[1],true)).status,403);
          console.log("PASS native net funding, one split refund, seven visible movements",width);
        }
        if(process.env.VINPOKER_FOOD_SUPPORT==="1"){
          const trigger=page.getByText("Xem đăng ký, chấm công và F&B",{exact:true});
          const disclosure=trigger.locator("xpath=ancestor::details[1]");
          await disclosure.locator("summary").first().click();
          await trigger.click();
          const supported=disclosure.getByRole("region",{name:"Món tặng và đơn bán dưới giá vốn"});
          await supported.getByText("Giá vốn món tặng và đơn bán dưới giá vốn · 57.000 ₫",{exact:true}).waitFor();
          await supported.getByText("Đơn bán dưới giá vốn · 50.000 ₫",{exact:true}).waitFor();
          await supported.getByText(/Chỉ tính ở cấp ngày, không phân bổ vào giải/).waitFor();
          assert.equal(await page.getByText(/chỉ tính ở cấp ngày của CLB/).count(),1);
          await supported.getByText("Xem 2 đơn và giá bán ban đầu",{exact:true}).click();
          const frozen=responses[0].data;
          const {foodSupport,foodCosts}=frozen;
          assert.equal(foodSupport.artifact,foodCosts.artifact);
          assert.equal(foodSupport.rows.length,2);
          for(const item of foodSupport.rows){
            const order=foodCosts.rows.find(x=>x.id===item.id);
            const comp=item.kind==="comp";
            assert.equal(order.comp,comp);
            assert.equal(order.cost,item.net);
            assert.equal(order.lines.length,1);
            await supported.getByText((comp?"Tặng":"Bán dưới giá vốn")+" · "+order.id,{exact:true}).waitFor();
          }
          await supported.getByText("Giá bán 45.000 ₫ · Giá vốn trong ngày 50.000 ₫",{exact:true}).waitFor();
          assert.ok(!(await supported.innerText()).includes(frozen.foodSales.sources[0].order));
          await supported.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          assert.equal(await supported.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
          await supported.screenshot({path:join(out,"food-support-"+width+".png")});
          console.log("PASS club-level food support, gift and under-cost sale, prior regular cancellation excluded",width);
        }
      }
      return;
    }
    if (local?.prizeRun || local?.multiProof) {
      const trigger=page.getByText("Xem đăng ký, chấm công và F&B",{exact:true});
      const scope=trigger.locator("xpath=ancestor::details[1]");
      await scope.locator("summary").first().click();
      await scope.getByText("Kiểm tra các nguồn cùng phiên bản",{exact:true}).click();
      const linked=scope.getByRole("region",{name:"Phí và nghĩa vụ theo mã giải"});
      const multi=local.multiProof;
      const final=multi && revision===2;
      if(!multi) await linked.getByText("Mã chia thưởng · "+local.prizeRun,{exact:true}).waitFor();
      else if(final){
        await linked.getByText("Sự kiện · "+multi.event,{exact:true}).waitFor();
        await linked.getByText("Bù quỹ toàn sự kiện · 50.000 ₫",{exact:true}).waitFor();
        assert.ok((await linked.innerText()).includes(multi.global));
        assert.ok(!(await linked.textContent()).includes(multi.individual));
      }else{
        await linked.getByText("Xem 1 biên nhận thưởng",{exact:true}).click();
        await linked.getByText("Biên nhận · "+multi.individual,{exact:true}).waitFor();
        await linked.getByText("Chưa chi",{exact:true}).waitFor();
        assert.ok((await linked.innerText()).includes(multi.event));
        assert.ok(!(await linked.textContent()).includes(multi.global));
      }
      const [,initial,reentry]=local.feeReceipts;
      if(multi) assert.notEqual(initial.tour,reentry.tour);
      else assert.equal(initial.tour,reentry.tour);
      await linked.getByText((multi?"Vòng loại · ":"Mã giải · ")+reentry.tour,{exact:true}).waitFor();
      if(multi){
        assert.notEqual(multi.final,reentry.tour);
        await linked.getByText("Chung kết · "+multi.final,{exact:true}).waitFor();
        await linked.getByText("Vòng loại · "+initial.tour,{exact:true}).waitFor();
        const regs=responses[0].data.registrations;
        assert.deepEqual(regs.botTours,{[initial.order]:initial.tour,[reentry.order]:reentry.tour});
        const target={event:multi.event,final:multi.final};
        assert.deepEqual(regs.flightFinals,{[initial.tour]:target,[reentry.tour]:target});
        const proof=scope.getByRole("region",{name:"Đối chiếu đăng ký bot tạo trong ngày"});
        await proof.getByText("Xem chứng từ đã khớp và 0 đăng ký cần kiểm tra",{exact:true}).click();
        for(const r of [initial,reentry]){
          const source=proof.getByText("Chứng từ thu · "+r.payment,{exact:true}).locator("..");
          await source.getByText("Giải · "+r.tour,{exact:true}).waitFor();
          assert.ok((await source.innerText()).includes(r.order));
        }
        await proof.getByText("Xem chứng từ đã khớp và 0 đăng ký cần kiểm tra",{exact:true}).click();
        await linked.locator(":scope > ul").evaluate(el=>el.scrollTop=0);
        await linked.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await linked.screenshot({path:join(out,"flight-links-"+revision+"-"+width+".png")});
      }
      await linked.getByText("2 đăng ký · Rake 24.000 ₫ · Dịch vụ 10.000 ₫",{exact:true}).waitFor();
      const due=!multi?400000:final?750000:250000;
      const total=!multi?3300000:final?3400000:2900000;
      await linked.getByText("Thưởng còn phải trả · "+due.toLocaleString("vi-VN")+" ₫",{exact:true}).waitFor();
      assert.equal(await linked.locator(":scope > ul > li").count(),1);
      await scope.getByText("Còn phải trả · "+total.toLocaleString("vi-VN")+" ₫",{exact:true}).waitFor();
      const args={p_club_id:club,p_business_date:reportDay,p_revision:revision};
      const read=()=>local.read("assistant_owner_payout_sources",args);
      const reply=await read();
      assert.equal(reply.status,200);
      assert.equal(reply.data.artifact,artifactReads[0].data.artifact_id);
      assert.equal(reply.data.total,total);
      const same=reply.data.rows.filter(r=>r.due===due);
      assert.equal(same.length,!multi?2:final?4:1);
      const row=same.find(r=>r.tour===(multi?.final??reentry.tour));
      if(!multi) assert.deepEqual(row,{tour:reentry.tour,basis:"ordinary",run:local.prizeRun,due});
      else {
        assert.equal(row.event,multi.event);
        assert.equal(row.basis,final?"global":"individual");
        assert.equal(final?row.receipt:row.awards[0].receipt,final?multi.global:multi.individual);
      }
      for(const other of same.filter(r=>r.tour!==row.tour))
        assert.ok(!(await linked.innerText()).includes(other.run??other.receipt));
      assert.deepEqual(await read(),reply);
      assert.equal((await local.read("assistant_owner_payout_sources",args,true)).status,403);
      assert.equal(await linked.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      const at=await linked.getByText(/^Nghĩa vụ ghi nhận lúc/).locator("time").getAttribute("datetime");
      assert.equal(Date.parse(at),Date.parse(responses[0].data.generatedAt));
      await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
      await linked.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      for(const line of await linked.locator("p").all()){
        await line.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.ok(await line.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return [r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
        }),"prize evidence obscured");
      }
      await linked.screenshot({path:join(out,(multi?"multi-"+revision+"-":"matched-prize-")+width+".png")});
      if(multi && process.env.VINPOKER_TOUR_FUNDING==="1"){
        for(const flight of [initial,reentry]){
          const summary=page.getByText("Giải "+flight.tour+" · 1 lượt qua bot",{exact:true});
          await summary.click();
          const region=summary.locator("..").getByRole("region",{name:"Quỹ thưởng toàn giải"});
          await region.getByRole("button",{name:"Đối chiếu quỹ thưởng toàn giải"}).click();
          await region.getByText(/Bù quỹ tính ở cấp sự kiện/).waitFor();
          assert.deepEqual(calls.at(-1),["assistant_tour_funding",{p_club:club,p_day:reportDay,p_revision:revision,p_tour:flight.tour}]);
          const {asOf,...proof}=responses.at(-1).data;
          assert.ok(Number.isFinite(Date.parse(asOf)));
          assert.deepEqual(proof,{club,day:reportDay,revision,tour:flight.tour,state:"event"});
          assert.equal(await region.getByText(/Bù quỹ tạm tính/).count(),0);
          await region.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          await region.screenshot({path:join(out,"event-only-"+flight.kind+"-"+revision+"-"+width+".png")});
        }
        console.log("PASS both flight readers defer to event without duplicate subsidy",revision,width);
      }
      console.log(multi?"PASS two flights, distinct Cashier receipts, one final, replay and foreign denial":"PASS same-tour payout, replay and foreign denial",row.basis,revision,width);
      return;
    }
    if (local?.supportOnly) {
      const block = page.getByRole("region", {name:"Phản hồi CSKH qua Telegram"});
      await block.getByText("Telegram đã nhận phản hồi CSKH cho 1 tài khoản", {exact:true}).waitFor();
      await block.getByText("Mã phản hồi đại diện").click();
      assert.deepEqual(calls, [["assistant_support_version", {
        p_club:club, p_day:reportDay, p_revision:revision,
      }]]);
      const report = responses[0].data;
      assert.equal(responses[0].status, 200);
      assert.equal(report.day, reportDay);
      assert.equal(report.revision, revision);
      const late = ["422:71","731:1","731:2","731:3"];
      assert.deepEqual(report.activity.contacts, ["422:1",...late]);
      assert.deepEqual(report.activity.unconfirmed, late);
      assert.deepEqual(report.supportAccepted, ["422:1"]);
      assert.equal(report.telegramServed, undefined);
      assert.ok(!JSON.stringify(report).includes("423:72"));
      assert.deepEqual(await block.locator("li:visible").allTextContents(), report.supportAccepted);
      assert.equal(await block.evaluate(el => el.scrollWidth > el.clientWidth), false);
      await block.screenshot({path:join(out,"support-only-"+width+".png")});
      const receipts=local.feeReceipts;
      assert.equal(receipts.length,4);
      const [prior,initial,reentry,manual]=receipts;
      assert.equal(prior.kind,"initial");
      assert.ok(Date.parse(prior.at)<Date.parse(report.start));
      assert.ok(Date.parse(reentry.at)>=Date.parse(report.start));
      assert.equal(initial.kind,"initial");
      assert.equal(reentry.kind,"reentry");
      assert.equal(manual.at,null);
      assert.equal(new Set(receipts.map(r=>r.tour)).size,1);
      assert.deepEqual(report.registrations.bot,[initial.order,reentry.order].sort());
      assert.deepEqual(report.registrations.reentries,[reentry.order]);
      assert.deepEqual(report.registrations.created,receipts.slice(1).map(r=>r.order));
      assert.deepEqual(report.registrations.movements,receipts.slice(1).map(r=>r.payment).sort());
      assert.equal(report.registrations.players.length,3);
      assert.equal(report.privateCampaigns.accepted.length,3);
      assert.equal(report.privateCampaigns.responded.length,2);
      assert.equal(report.campaignRegistrations.length,1);
      const [match]=report.campaignRegistrations;
      assert.ok(report.privateCampaigns.responded.includes(match.response));
      assert.deepEqual(match.orders,[reentry.order]);
      const conversion=page.getByRole("region",{name:"Đăng ký sau phản hồi chiến dịch"});
      await conversion.getByText("Có đăng ký sau phản hồi · 1/2 tài khoản · 50%",{exact:true}).waitFor();
      await conversion.getByText("1 lượt đăng ký · 0 lần đầu · 1 đăng ký lại",{exact:true}).waitFor();
      await conversion.getByText("Xem phản hồi và đăng ký liên quan",{exact:true}).click();
      await conversion.getByText("Lượt gửi có phản hồi · "+match.response,{exact:true}).waitFor();
      await conversion.getByText("Đăng ký lại · "+reentry.order,{exact:true}).waitFor();
      await conversion.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      assert.equal(await conversion.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await conversion.screenshot({path:join(out,"campaign-registration-"+width+".png")});
      console.log("PASS same-day response then registration, duplicate responses and simultaneous booking excluded",width);
      if(pgV2){
        const trigger=page.getByText("Xem đăng ký, chấm công và F&B",{exact:true});
        const scope=trigger.locator("xpath=ancestor::details[1]");
        await scope.locator("summary").first().click();
        await trigger.click();
        const checkProgress=scope.getByRole("region",{name:"Tiến độ đối chiếu nguồn"});
        await checkProgress.getByText("Tổng F&B toàn CLB sau hủy · Đã khớp",{exact:true}).waitFor();
        await checkProgress.getByText("Payout · Chưa kiểm tra",{exact:true}).waitFor();
        const ledger=scope.getByText("F&B sau hủy · -25.000 ₫",{exact:true});
        assert.equal(await ledger.evaluate(el=>el.closest("details").open),false);
        const origin=scope.getByRole("region",{name:"Nguồn đơn F&B"});
        await origin.getByText("Khớp từng khoản thu và hủy · 1/1 đơn",{exact:true}).waitFor();
        await origin.getByText("Ngoài hai nhóm · 1 đơn",{exact:true}).waitFor();
        await origin.getByText("Xem mã đơn và chứng từ theo nguồn").click();
        const [meal]=report.foodSales.sources;
        assert.equal(meal.sale,false);assert.equal(meal.amount,70000);
        const costs=origin.getByRole("region",{name:"Giá vốn F&B"});
        await costs.getByText("Giá vốn đơn bán sau hoàn · -2.000 ₫",{exact:true}).waitFor();
        await costs.getByText("Giá vốn món tặng sau hoàn · 7.000 ₫",{exact:true}).waitFor();
        const margins=costs.getByRole("region",{name:"Chênh lệch F&B theo nguồn"});
        await margins.getByText("Bot tạo · 1 đơn · Chênh lệch -60.000 ₫",{exact:true}).waitFor();
        await margins.getByText("Thu sau hủy -70.000 ₫ · Giá vốn sau hoàn -10.000 ₫",{exact:true}).waitFor();
        await margins.getByText("Nhân viên tạo có AI hỗ trợ · 0 đơn · Chênh lệch 0 ₫",{exact:true}).waitFor();
        assert.deepEqual(report.foodMargins.bot.ids,[meal.order]);
        assert.deepEqual(report.foodMargins.assisted.ids,[]);
        await margins.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.equal(await margins.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        assert.equal((await margins.textContent()).split("\u00a0₫").length-1,6);
        await margins.screenshot({path:join(out,"food-margin-"+width+".png")});
        console.log("PASS same frozen bot order, signed cancellation and returned cost, counter and gift excluded",width);
        const showCosts=costs.getByText("Xem giá vốn theo 3 đơn",{exact:true});
        await showCosts.click();
        const returnedMeal=report.foodCosts.rows.find(x=>x.id===meal.order);
        assert.equal(returnedMeal.lines.length,2);
        await costs.getByText("Đơn bot tạo · "+meal.order,{exact:true}).waitFor();
        await costs.getByText("Ghi nhận 0 ₫ · Hoàn giá vốn 10.000 ₫",{exact:true}).waitFor();
        for(const line of returnedMeal.lines)await costs.getByText("Dòng hàng · "+line,{exact:true}).waitFor();
        await costs.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.equal(await costs.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await costs.screenshot({path:join(out,"food-costs-"+width+".png")});
        await showCosts.click();
        console.log("PASS frozen line costs, partial return, counter and separate comps",width);
        await origin.getByText("Bot tạo · "+meal.order,{exact:true}).waitFor();
        await origin.getByText("Thu kỳ trước · "+meal.payment,{exact:true}).waitFor();
        await origin.getByText("Hủy · "+meal.cancel,{exact:true}).waitFor();
        await origin.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.equal(await origin.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await origin.screenshot({path:join(out,"food-origin-"+width+".png")});
        console.log("PASS CRM and Digest V2 paid and cancelled amounts by order, counter excluded",width);
        await ledger.click();
        await scope.getByText("Đơn · "+meal.order,{exact:true}).waitFor();
        console.log("PASS Owner sees AI margins before expanding club ledger",width);
        const dailyFees=scope.getByRole("region",{name:"Đối chiếu đăng ký bot tạo trong ngày"});
        await dailyFees.getByText("Đã khớp 2/2 đăng ký · 2 khách · 1 đăng ký lại",{exact:true}).waitFor();
        await dailyFees.getByText("Phí của nhóm đã khớp · Rake 24.000 ₫ · Dịch vụ 10.000 ₫",{exact:true}).waitFor();
        const showMatched=dailyFees.getByText("Xem chứng từ đã khớp và 0 đăng ký cần kiểm tra",{exact:true});
        await showMatched.click();
        for(const [row,label] of [[initial,"Đăng ký mới"],[reentry,"Đăng ký lại"]]){
          await dailyFees.getByText(label+" · "+row.order).waitFor();
          await dailyFees.getByText("Chứng từ thu · "+row.payment,{exact:true}).waitFor();
        }
        const dailyText=await dailyFees.innerText();
        for(const row of [prior,manual])assert.ok(!dailyText.includes(row.order)&&!dailyText.includes(row.payment));
        await dailyFees.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        assert.equal(await dailyFees.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        await dailyFees.screenshot({path:join(out,"daily-receipts-"+width+".png")});
        await showMatched.click();
        console.log("PASS same-day bot registrations match both Cashier movements, excluding prior and manual",width);
        await scope.getByText("Đối chiếu phí với Tài chính & Đối soát",{exact:true}).click();
        await scope.getByText("Mọi kênh · Rake 48.000 ₫ · Phí dịch vụ 20.000 ₫",{exact:true}).waitFor();
        await scope.getByText("Bot tạo 3 đăng ký · Rake 36.000 ₫ · Phí dịch vụ 15.000 ₫",{exact:true}).waitFor();
        const cohort=scope.getByRole("region",{name:"Phí qua bot theo ngày bắt đầu giải"});
        await cohort.getByText("2 khách · 3 đăng ký · 1 khách đã đến",{exact:true}).waitFor();
        await cohort.getByText("Rake tạm tính 36.000 ₫ · Phí dịch vụ 15.000 ₫",{exact:true}).waitFor();
        const reveal=cohort.getByText("Xem đăng ký và bút toán theo khách",{exact:true});
        await reveal.click();
        for(const r of [prior,initial,reentry]){
          await cohort.getByText("Mã đăng ký · "+r.order,{exact:true}).waitFor();
          const movement=cohort.getByText("Mã bút toán · "+r.payment,{exact:true});
          await movement.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          await movement.click({trial:true});
        }
        assert.ok(!(await cohort.innerText()).includes(manual.order));
        assert.ok(!(await cohort.innerText()).includes(manual.payment));
        await reveal.click();
        await cohort.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await cohort.screenshot({path:join(out,"bot-fees-"+width+".png")});
        console.log("PASS two bot guests, one attended, three registrations and distinct Cashier receipts",width);
        await scope.getByText("Trùng mã với đơn bot trong ngày · 2/3",{exact:true}).waitFor();
        await scope.getByText("Xem mã khác nhau · 1",{exact:true}).click();
        await scope.getByText("Chỉ có trong nhóm phí · "+prior.order,{exact:true}).waitFor();
        await scope.getByText("Chỉ có trong nhóm phí · "+prior.order,{exact:true}).locator("../..").screenshot({path:join(out,"multiday-"+width+".png")});
        for(const r of [prior,initial,reentry]) await scope.getByText("Đăng ký qua bot · "+r.order,{exact:true}).waitFor();
        assert.equal(await scope.getByText("Đăng ký qua bot · "+manual.order,{exact:true}).count(),0);
        await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
        await scope.getByText("3 khách đăng ký · 1 khách đã đến · 1 lượt",{exact:true}).click();
        await scope.getByText("Rake · 48.000 ₫ · Phí dịch vụ · 20.000 ₫",{exact:true}).waitFor();
        for(const r of receipts){
          await scope.getByText("Đăng ký · "+r.order,{exact:true}).waitFor();
          await scope.getByText("Bút toán · "+r.payment,{exact:true}).waitFor();
        }
        await scope.getByText(/^Hồ sơ có chấm công · /).click();
        assert.ok(await scope.getByText(/^Ca · /).count()>=2);
        assert.equal(await scope.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await scope.screenshot({path:join(out,"operating-"+width+".png")});
        await scope.getByText("Xem payout theo giải",{exact:true}).click();
        await scope.getByText("Còn phải trả · 2.900.000 ₫",{exact:true}).waitFor();
        await scope.getByText("Có giải mới chốt thưởng từng người. Tổng này chưa gồm các hạng chưa chốt.",{exact:true}).waitFor();
        await scope.getByText("Thưởng cá nhân còn phải trả · 250.000 ₫",{exact:true}).waitFor();
        const linked=dailyFees.getByRole("region",{name:"Phí và nghĩa vụ theo mã giải"});
        await linked.getByText("Mã giải · "+initial.tour,{exact:true}).waitFor();
        await linked.getByText("2 đăng ký · Rake 24.000 ₫ · Dịch vụ 10.000 ₫",{exact:true}).waitFor();
        await linked.getByText("Chưa có chứng từ payout cùng mã giải",{exact:true}).waitFor();
        assert.equal(await linked.locator("li").count(),1);
        assert.doesNotMatch(await linked.innerText(),/750\.000|250\.000|400\.000|50\.000|2\.900\.000/);
        assert.equal(await linked.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await linked.screenshot({path:join(out,"bot-payout-"+width+".png")});
        console.log("PASS unrelated multi-day and ordinary payout excluded from bot fees",width);
        const payout=scope.getByText("Còn phải trả · 2.900.000 ₫",{exact:true}).locator("..");
        await payout.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        for(const label of ["Thưởng cá nhân còn phải trả · 250.000 ₫","Payout còn lại · 400.000 ₫"]){
          const row=payout.getByText(label,{exact:true});
          await row.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          await row.click({trial:true});
        }
        await payout.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        await payout.screenshot({path:join(out,"payout-scope-"+width+".png")});
        for (const [i,label] of ["Chốt trước ngày nghiệp vụ","Chốt trong ngày nghiệp vụ","Chốt sau ngày nghiệp vụ"].entries()) {
          const row=payout.getByText(label,{exact:true}).locator("..");
          await row.getByText("Bù quỹ ghi nhận khi chốt · 50.000 ₫",{exact:true}).waitFor();
          await row.getByText("Payout còn lại · 750.000 ₫",{exact:true}).waitFor();
          await row.getByText(/^Biên nhận chốt · /).waitFor();
          await row.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
          assert.equal(await row.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          await row.screenshot({path:join(out,"overlay-"+i+"-"+width+".png")});
        }
        console.log("PASS global overlay before, inside and at end of business day",width);
        await scope.getByText("Xem 1 biên nhận cá nhân",{exact:true}).click();
        const award=scope.getByText(/^Chốt cá nhân · /);
        await award.waitFor();
        await award.locator("xpath=ancestor::li[1]").screenshot({path:join(out,"individual-"+width+".png")});
        console.log("PASS early individual award and ordinary payout in one frozen revision",width);
        await scope.locator("summary").first().click();
        console.log("PASS all-channel sources, four Cashier receipts across two business days, reentry, attendance and shifts",width);
      }
      const orders=page.getByRole("region",{name:"Đơn bot tạo trong ngày"});
      await orders.getByText("2 đơn",{exact:true}).waitFor();
      const morning=page.getByRole("navigation",{name:"Tóm tắt đầu ngày"});
      const salesButton=morning.getByRole("button",{name:"Đơn bot tạo · -70.000 ₫",exact:true});
      await salesButton.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await morning.getByRole("button",{name:"Nhân viên tạo có AI hỗ trợ · 0 ₫",exact:true}).waitFor();
      await morning.screenshot({path:join(out,"food-morning-"+width+".png")});
      await salesButton.click();
      const botFood=page.locator('[data-morning="food-bot"]');
      await botFood.getByText("Hủy trong kỳ · "+report.foodSales.sources[0].cancel,{exact:true}).waitFor();
      assert.equal(await botFood.evaluate(el=>document.activeElement===el),true);
      await morning.getByRole("button",{name:"Đơn bot tạo 2",exact:true}).click();
      await orders.locator("li").first().waitFor();
      assert.deepEqual(await orders.locator("li").allTextContents(),report.registrations.bot);
      const summary=page.getByText("Giải "+initial.tour+" · 2 lượt qua bot",{exact:true});
      await summary.click();
      const group=summary.locator("..");
      await group.getByText("Đối soát phí đăng ký qua bot",{exact:true}).click();
      await group.getByText("Rake qua bot · 24.000 ₫ · Phí dịch vụ · 10.000 ₫",{exact:true}).waitFor();
      const args={p_club:club,p_day:reportDay,p_revision:revision,p_tour:initial.tour};
      assert.deepEqual(calls.slice(1),[["assistant_bot_fees",args]]);
      const fees=responses[1];
      assert.equal(fees.status,200);
      assert.equal(fees.data.orders.length,2);
      for (const source of [initial,reentry]) {
        const row=fees.data.orders.find(o=>o.id===source.order);
        assert.deepEqual(row,{id:source.order,state:"verified",movements:[source.payment],
          rake:12000,serviceFee:5000,confirmation:{kind:source.kind,at:source.at}});
        const item=group.getByText("Đã đối soát · "+source.order,{exact:true}).locator("..");
        const kind=source.kind==="initial"?"Đăng ký mới":"Đăng ký lại";
        const stamp=item.locator("time");
        assert.equal(await stamp.getAttribute("datetime"),source.at);
        const [year,month,dayOfMonth]=reportDay.split("-");
        const expected=(source.kind==="initial"?"00":"01")+":00:01 ";
        const next=new Date(Date.UTC(+year,+month-1,+dayOfMonth+1)).toISOString().slice(0,10);
        await item.getByText(kind+" · Xác nhận báo giá lúc "+expected+next.split("-").reverse().join("/"),{exact:true}).waitFor();
        await item.getByText("Chứng từ · "+source.payment,{exact:true}).waitFor();
        await item.getByText("Rake từng lượt · 12.000 ₫ · Phí dịch vụ · 5.000 ₫",{exact:true}).waitFor();
      }
      const body=await group.innerText();
      assert.ok(!body.includes(manual.order) && !body.includes(manual.payment));
      const closeMethod="get_tour_revenue_buy_close_v1";
      const closeArgs={p_tournament_id:initial.tour};
      await group.getByText("Xem phí khi đóng đăng ký",{exact:true}).click();
      await group.getByText("3 người chơi · 4 lượt đã thu",{exact:true}).waitFor();
      assert.deepEqual(calls.slice(2),[[closeMethod,closeArgs]]);
      assert.equal(responses[2].status,200);
      const closed=responses[2].data;
      assert.equal(closed.status,"final");
      assert.equal(closed.snapshot.tournamentId,initial.tour);
      assert.equal(closed.snapshot.collected,468000);
      assert.equal(closed.snapshot.registrationClosedAt,closed.registrationClosedAt);
      assert.equal(await group.getByText(/Đóng đăng ký lúc/).locator("time").getAttribute("datetime"),closed.registrationClosedAt);
      assert.equal(await group.getByText(/Ghi nhận lúc/).locator("time").getAttribute("datetime"),closed.capturedAt);
      await group.getByText("Rake toàn giải · 48.000 ₫",{exact:true}).waitFor();
      await group.getByText("Phí dịch vụ toàn giải · 20.000 ₫",{exact:true}).waitFor();
      await group.getByText("Rake qua bot · 24.000 ₫ · Phí dịch vụ · 10.000 ₫",{exact:true}).waitFor();
      assert.ok(!(await group.innerText()).includes("468.000"));
      const foreignClose=await local.read(closeMethod,closeArgs,true);
      assert.equal(foreignClose.status,403);
      assert.equal(foreignClose.data.code,"42501");
      console.log("PASS native buy close, replay, separate all-channel and bot fees, foreign denied",width);
      await group.getByText("Xem sổ chi theo giải trong ngày",{exact:true}).click();
      await group.getByText("Đã trả · 210.000 ₫",{exact:true}).waitFor();
      await group.getByText("Lương dealer bán thời gian đã trả · 71.000 ₫",{exact:true}).waitFor();
      await group.getByText("Xem 1 phiếu lương",{exact:true}).click();
      await group.getByText(/^Phiếu lương · /).waitFor();
      await group.getByText("Chưa trả · 12.000 ₫",{exact:true}).waitFor();
      assert.deepEqual(calls.slice(3),[["assistant_tour_expense_groups",args]]);
      const journal=responses[3];
      assert.equal(journal.status,200);
      assert.equal(journal.data.rows.length,7);
      assert.equal(journal.data.ptReceipts.length,1);
      assert.deepEqual(journal.data.categories,{
        marketing:{count:3,paid:142000,unpaid:0},salary_topup:{count:2,paid:71000,unpaid:0},
        supplies:{count:2,paid:-3000,unpaid:12000},
      });
      const breakdown=group.getByRole("region",{name:"Chi theo loại"});
      await breakdown.getByText("Marketing · 3 chứng từ",{exact:true}).click();
      await breakdown.getByText("Đã trả 142.000 ₫ · Chưa trả 0 ₫",{exact:true}).waitFor();
      await breakdown.getByText("Đã trả 71.000 ₫ · Chưa trả 0 ₫",{exact:true}).waitFor();
      await breakdown.getByText("Đã trả -3.000 ₫ · Chưa trả 12.000 ₫",{exact:true}).waitFor();
      await breakdown.getByText("Điều chỉnh · -5.000 ₫ · "+journal.data.rows[1].id,{exact:true}).waitFor();
      await breakdown.getByText("Tham chiếu · "+journal.data.rows[0].id,{exact:true}).waitFor();
      assert.equal(await breakdown.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await breakdown.screenshot({path:join(out,"expense-categories-"+width+".png")});
      await breakdown.getByText("Marketing · 3 chứng từ",{exact:true}).click();
      console.log("PASS signed expense categories, separate wages and references",width);
      const pending=group.getByRole("region",{name:"Điều chỉnh cần kiểm tra"});
      const correction=journal.data.rows[5];
      await pending.getByText("Cần kiểm tra 1 điều chỉnh đã trả",{exact:true}).waitFor();
      await pending.getByText("Điều chỉnh · "+correction.id,{exact:true}).waitFor();
      await pending.getByText("Chứng từ liên quan · "+correction.adjusts,{exact:true}).waitFor();
      await pending.getByText(/Không thấy chứng từ được điều chỉnh trong ngày/).waitFor();
      assert.ok(!journal.data.rows.some(r=>r.id===correction.adjusts));
      assert.equal(await pending.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await pending.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await pending.screenshot({path:join(out,"expense-prior-"+width+".png")});
      console.log("PASS prior-day expense reference without importing the original amount",width);
      const review=group.getByRole("region",{name:"Đối chiếu sổ chi và lương dealer"});
      const batch=review.getByText("Tổng bổ sung lương bằng tổng lương dealer · 71.000 ₫",{exact:true});
      await batch.click();
      await review.getByText("Bổ sung lương · 41.000 ₫ · "+journal.data.rows[3].id,{exact:true}).waitFor();
      await review.getByText("Bổ sung lương · 30.000 ₫ · "+journal.data.rows[4].id,{exact:true}).waitFor();
      await review.getByText("Phiếu dealer · 71.000 ₫ · "+journal.data.ptReceipts[0].id,{exact:true}).waitFor();
      assert.equal(await review.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await review.screenshot({path:join(out,"expense-batch-"+width+".png")});
      console.log("PASS split salary supplements against one PT receipt",width);
      await batch.click();
      await review.getByText("71.000 ₫ · 2 chứng từ chi · 1 phiếu lương",{exact:true}).click();
      await review.getByText("Gốc 76.000 ₫ · Sau điều chỉnh đã trả trong ngày 71.000 ₫",{exact:true}).waitFor();
      await review.getByText("Sổ chi · Marketing · "+journal.data.rows[2].id,{exact:true}).waitFor();
      await review.getByText("Lương dealer · "+journal.data.ptReceipts[0].id,{exact:true}).waitFor();
      assert.equal(await review.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await review.screenshot({path:join(out,"expense-review-"+width+".png")});
      console.log("PASS independent journal and PT receipts with equal amounts",width);
      const sessions=journal.data.ptReceipts[0].sessions;
      assert.equal(new Set(sessions).size,2);
      for (const session of sessions) await group.getByText("Phiên bàn · "+session,{exact:true}).waitFor();
      assert.deepEqual(journal.data.rows.map(r=>r.amount),[76000,-5000,71000,41000,30000,-3000,12000]);
      assert.equal(journal.data.rows[1].adjusts,journal.data.rows[0].id);
      assert.ok(!JSON.stringify(journal.data).includes("TEST private"));
      await group.getByText("Xem 7 chứng từ chi",{exact:true}).click();
      for (const row of journal.data.rows) await group.getByText("Chứng từ chi · "+row.id,{exact:true}).waitFor();
      await group.getByText("Điều chỉnh cho · "+journal.data.rows[0].id,{exact:true}).waitFor();
      const foreignJournal=await local.read("assistant_tour_expense_groups",args,true);
      assert.equal(foreignJournal.status,403);
      assert.equal(foreignJournal.data.code,"42501");
      console.log("PASS scoped expenses, adjustments, paid and unpaid, excluded rent and cutoff, foreign denied",width);
      await group.getByRole("button",{name:"Đối chiếu giờ bàn và ca dealer",exact:true}).click();
      const hours=group.getByRole("region",{name:"Giờ bàn theo giải"});
      for(const label of ["Thời gian mở bàn · 55 phút","Có phân công dealer · 55 phút","Chưa có phân công khớp · 0 phút"])
        await hours.getByText(label,{exact:true}).waitFor();
      assert.deepEqual(calls[4],["assistant_tour_table_hours",args]);
      assert.equal(responses[4].status,200);
      await hours.getByText("Ca chỉ phục vụ giải trong ngày · 55 phút",{exact:true}).waitFor();
      await hours.getByText("Ca cần đối chiếu thêm · 0 phút",{exact:true}).waitFor();
      const timed=responses[4].data.sessions;
      for(const row of timed)assert.deepEqual(row.basis.map(b=>b.assignment),row.assignments);
      assert.deepEqual(new Set(timed.map(x=>x.session)),new Set(sessions));
      assert.equal(timed.flatMap(x=>x.assignments).length,3);
      await hours.getByText("Xem 2 phiên bàn",{exact:true}).click();
      for(const id of sessions)await hours.getByText("Mã phiên · "+id,{exact:true}).waitFor();
      for(const minutes of [30,10,15])await hours.getByText("Chỉ giải này · "+minutes+" phút",{exact:true}).waitFor();
      const deniedHours=await local.read("assistant_tour_table_hours",args,true);
      assert.equal(deniedHours.status,403);
      assert.equal(deniedHours.data.code,"42501");
      assert.equal(await hours.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await hours.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await hours.screenshot({path:join(out,"table-hours-"+width+".png")});
      console.log("PASS two sessions match PT evidence, three assignments and foreign denied",width);
      const priorMethod="assistant_tour_expense_chain";
      const priorArgs={...args,p_correction:correction.id};
      await pending.getByRole("button",{name:"Tra chứng từ trước kỳ"}).click();
      await pending.getByText("Vật tư · Đã trả · 85.000 ₫",{exact:true}).waitFor();
      await pending.getByText("Vật tư · Chưa trả · 92.000 ₫",{exact:true}).waitFor();
      await pending.getByText(/Các khoản trước kỳ không tính vào tổng ngày đang xem/).waitFor();
      await group.getByText("Đã trả · 210.000 ₫",{exact:true}).waitFor();
      assert.deepEqual(calls[5],[priorMethod,priorArgs]);
      const chain=responses[5].data;
      assert.equal(chain.length,2);
      const [priorReceipt,rootReceipt]=chain;
      assert.equal(priorReceipt.adjusts,rootReceipt.id);
      assert.equal(rootReceipt.correction,priorReceipt.id);
      assert.equal(rootReceipt.adjusts,null);
      assert.equal(rootReceipt.amount,92000);
      assert.equal(rootReceipt.paid,false);
      assert.ok(!JSON.stringify(chain).includes("TEST private"));
      await pending.getByText("Chứng từ gốc · "+rootReceipt.id,{exact:true}).waitFor();
      const direct=await local.read("assistant_tour_prior_expense",priorArgs,false);
      assert.equal(direct.data.id,priorReceipt.id);
      assert.equal(direct.data.amount,85000);
      assert.deepEqual((await local.read(priorMethod,priorArgs,false)).data,chain);
      assert.equal(priorReceipt.id,correction.adjusts);
      assert.equal(priorReceipt.correction,correction.id);
      assert.equal(priorReceipt.amount,85000);
      assert.ok(!JSON.stringify(priorReceipt).includes("TEST private"));
      assert.equal((await local.read(priorMethod,priorArgs,true)).status,403);
      for (const bad of [journal.data.rows[0].id,journal.data.rows[1].id,correction.adjusts]) {
        const missing=await local.read(priorMethod,{...args,p_correction:bad},false);
        assert.equal(missing.data.code,"P0002");
      }
      assert.equal(await pending.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await pending.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      assert.equal(await pending.locator("ul").evaluate(el=>el.scrollHeight>el.clientHeight+1),false);
      await pending.screenshot({path:join(out,"expense-chain-"+width+".png")});
      console.log("PASS expense chain to unpaid root, replay and direct reference, same-day, unrelated and foreign denied",width);
      assert.equal(await group.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
      await page.setViewportSize({width,height:Math.max(900,Math.ceil((await group.boundingBox()).height)+300)});
      await group.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await group.screenshot({path:join(out,"fees-"+width+".png")});
      const deniedFees=await local.read("assistant_bot_fees",args,true);
      assert.equal(deniedFees.status,403);
      assert.equal(deniedFees.data.code,"42501");
      console.log("PASS PostgREST owner fees, initial and reentry receipts, manual excluded, foreign denied",width);
      const forbidden = await local.read("assistant_support_version", calls[0][1], true);
      assert.equal(forbidden.status, 403);
      assert.equal(forbidden.data.code, "42501");
      assert.deepEqual(errors, []);
      console.log("PASS prior support day, cutoff, representative source and foreign owner denial",width);
      return;
    }
    if (local?.seatRefresh) {
      const panel = page.getByRole("region",{name:"Kiểm tra lại ghế",exact:true});
      const refresh = panel.getByRole("button",{name:"Kiểm tra lại ghế",exact:true});
      await refresh.waitFor();
      const snapshot = responses[0].data;
      const orders = page.getByRole("region", {name:"Đơn bot tạo trong ngày"});
      await orders.getByText("8 đơn", {exact:true}).waitFor();
      assert.deepEqual(await orders.locator("dd").allTextContents(), ["3","1","1","3"]);
      await orders.getByText("Xem mã đơn theo dịch vụ").click();
      await orders.locator("li").first().waitFor();
      const sources = [snapshot.registrations.bot, Object.keys(snapshot.bookings.rooms),
        snapshot.bookings.rides, snapshot.food.created];
      assert.equal(await orders.locator("ul").count(), sources.length);
      for (const [i, ids] of sources.entries()) {
        assert.deepEqual(await orders.locator("ul").nth(i).locator("li").allTextContents(), ids);
      }
      assert.equal(await orders.evaluate(el => el.scrollWidth > el.clientWidth), false);
      await orders.evaluate(el => el.scrollIntoView({block:"center",behavior:"instant"}));
      for (const item of await orders.locator("li").all()) {
        assert.ok(await item.evaluate(el => {
          const r = el.getBoundingClientRect();
          return [r.top+1, r.bottom-1].every(y => el.contains(document.elementFromPoint(r.left+r.width/2, y)));
        }), "order ID obscured");
      }
      await orders.screenshot({path:join(out,"orders-"+width+".png")});
      await orders.getByText("Xem mã đơn theo dịch vụ").click();
      await orders.locator("li").first().waitFor({state:"detached"});
      console.log("PASS booking revision bot orders and exact sources",width);
      const original = snapshot.registrations.seatCheck.states;
      const registration = state=>Object.keys(original).find(key=>original[key]===state);
      assert.deepEqual(Object.values(original).sort(),["closed","refunded","review","seated","waiting"]);
      assert.equal(page.url().split("#")[0],origin+scoped);
      assert.equal(logins,1);
      await refresh.click();
      const totals=panel.getByRole("status");
      await totals.waitFor();
      assert.deepEqual(await totals.locator(":scope > div").allTextContents(),["Chờ ghế 1","Cần kiểm tra 1","Thay đổi 0"]);
      assert.deepEqual(responses[1].data.states,original);
      local.closeSession();
      try {
        await refresh.click();
        await totals.getByText("0",{exact:true}).waitFor();
        assert.deepEqual(await totals.locator(":scope > div").allTextContents(),["Chờ ghế 0","Cần kiểm tra 2","Thay đổi 2"]);
        assert.deepEqual(responses[2].data.states,{
          ...original,[registration("seated")]:"review",[registration("waiting")]:"closed",
        });
        await panel.getByText("Đã thay đổi · 2 lượt",{exact:true}).click();
        const changed=await panel.locator("li:visible").allTextContents();
        assert.equal(changed.length,2);
        for (const [state,transition] of [["waiting","Chờ ghế → Đã kết thúc hoặc hủy"],["seated","Có ghế → Cần kiểm tra"]]) {
          assert.ok(changed.some(line=>line.includes(registration(state)) && line.includes(transition)));
        }
        await page.getByText("Đã thu đủ, đang chờ ghế · 1",{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await panel.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
        const codes=panel.locator("li:visible code");
        assert.deepEqual((await codes.allTextContents()).sort(),[registration("seated"),registration("waiting")].sort());
        for(const row of await codes.all()){
          assert.ok(await row.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return [r.top+1,r.bottom-1].every(y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)));
          }),"registration obscured");
        }
        await panel.screenshot({path:join(out,"live-seats-"+width+".png")});
        denied=true;
        await refresh.click();
        await page.getByText("Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.").waitFor();
        await page.locator("#support-day").waitFor({state:"detached"});
        assert.equal(await panel.count(),0);
        for(const key of Object.keys(original)) assert.ok(!(await page.locator("body").innerText()).includes(key));
        const args={p_club:club,p_day:reportDay,p_revision:revision};
        assert.deepEqual(calls,[["assistant_support_version",args],
          ...Array.from({length:3},()=>["assistant_owner_paid_seats",args])]);
        assert.deepEqual(responses.map(r=>r.status),[200,200,200,403]);
        assert.equal(responses.at(-1).data.code,"42501");
        assert.deepEqual(errors,[]);
        console.log("PASS compiled booking link, live paid seats, two transitions and owner denial",width);
      } finally { local.restoreSession(); }
      return;
    }
    if (local?.archivedOwner) {
      if(pgV2) await page.getByText(/^V2 · Bản /).first().waitFor();
      else await page.locator("dd").filter({ hasText: /^137$/ }).waitFor();
      assert.equal(await page.locator("dd").filter({ hasText: /^283$/ }).count(), 0);
    }
    if (local) {
      if(local.archivedOwner){
        const morning=page.getByRole("navigation",{name:"Tóm tắt đầu ngày"});
        await page.getByText("Đăng nhập thành công!",{exact:true}).waitFor({state:"hidden"});
        await morning.getByRole("button",{name:"Tài khoản nhận phản hồi 14",exact:true}).click();
        assert.equal(await page.locator('[data-morning="served"]').evaluate(el=>document.activeElement===el),true);
        await morning.getByText("Xem thời gian tiết kiệm",{exact:true}).click();
        await morning.getByText(/Ước tính lúc lập bản tin/).waitFor();
        assert.equal(await morning.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await morning.screenshot({path:join(out,"morning-"+width+".png")});
        await morning.getByRole("button",{name:"AI giải quyết 0/12",exact:true}).click();
        const transferred=page.locator('[data-morning="case-staff"]');
        await transferred.locator("li").first().waitFor();
        assert.equal(await transferred.locator("li").count(),12);
        await transferred.locator("summary").click();
        await morning.getByRole("button",{name:"Phiếu nhân viên còn mở 3",exact:true}).click();
        console.log("PASS morning receipt, 14 peers, 3 open tickets and effort",width);
      } else await page.getByText("3 phiếu còn tồn lúc 06:00", { exact: true }).click();
      await page.getByText("Từ ngày trước · 1 · Mở trong ngày · 2").waitFor();
      assert.equal(responses[0].status, 200);
      const report = responses[0].data;
      assert.equal(report.day, reportDay);
      assert.equal(report.revision, revision);
      if(local.archivedOwner) {
        assert.deepEqual(report.crmSource,{club,day:reportDay,revision,readAt:report.generatedAt});
        const status=page.getByText(pgV2?"Digest V2 thiếu một phần dữ liệu":"Digest V1 thiếu mốc thời gian đối chiếu",{exact:true});
        await status.click();
        const sources=status.locator("xpath=ancestor::details[1]");
        await sources.getByText(club+"/"+reportDay+"/"+revision,{exact:true}).waitFor();
        await sources.getByText(artifactReads[0].data.artifact_id,{exact:true}).waitFor();
        if(pgV2) {
          const checks=sources.getByRole("region",{name:"Tiến độ đối chiếu nguồn"});
          await checks.getByText("Payout · Chưa kiểm tra",{exact:true}).waitFor();
          await checks.getByText("Tổng F&B toàn CLB sau hủy · Thiếu nguồn",{exact:true}).waitFor();
          await checks.getByRole("button",{name:"Kiểm tra các nguồn cùng phiên bản"}).click();
          for (const metric of ["Đăng ký, tham dự và chấm công","Rake và phí dịch vụ","Payout","Lương dealer"]) {
            await checks.getByText(metric+" · Đã khớp",{exact:true}).waitFor();
          }
          await checks.getByText("Tổng F&B toàn CLB sau hủy · Thiếu nguồn",{exact:true}).waitFor();
          assert.equal(await checks.evaluate(el=>el.scrollWidth>el.clientWidth),false);
          await checks.screenshot({path:join(out,"joint-checks-"+width+".png")});
          console.log("PASS same revision CRM, operations, fees, payout and payroll, F&B unavailable",width);
          await sources.getByText("0 khách đăng ký · 0 khách đã đến · 0 lượt",{exact:true}).click();
          await sources.getByText("Rake · 0 ₫ · Phí dịch vụ · 0 ₫",{exact:true}).waitFor();
          await sources.getByText("Chưa có nguồn F&B để đối chiếu.",{exact:true}).waitFor();
          const ops=await local.read("assistant_owner_operating_sources",artifactReads[0].payload,true);
          assert.equal(ops.status,403);
          await sources.getByText("Payout còn lại · 400.000 ₫",{exact:true}).waitFor();
          assert.equal(await sources.getByText(/Có giải mới chốt thưởng từng người/).count(),0);
          await page.getByText("Thưởng đã chốt, chưa chi",{exact:true}).waitFor();
          await page.getByText(/Giải nhiều ngày có thể còn hạng chưa chốt/).waitFor();
          await sources.getByText(/^Bản chia thưởng · /).waitFor();
          await sources.getByText("Lương dealer chờ chi · 450.000 ₫",{exact:true}).waitFor();
          await sources.getByText("2026-11-01 – 2026-11-30 · Đã lập chứng từ",{exact:true}).waitFor();
          await sources.getByText(/^Chứng từ thanh toán · /).waitFor();
          const wages=await local.read("assistant_owner_payroll_sources",artifactReads[0].payload,true);
          assert.equal(wages.status,403);
          const foreign=await local.read("assistant_owner_payout_sources",artifactReads[0].payload,true);
          assert.equal(foreign.status,403);
        }
        assert.equal(await sources.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await sources.screenshot({path:join(out,"sources-"+width+".png")});
        await status.click();
        if(pgV2) {
          const artifact=artifactReads[0].data;
          assert.equal(artifact.source_as_of,report.crmSource.readAt);
          assert.equal(artifact.snapshot_version,report.revision);
          assert.equal(artifact.content_payload.window_start_utc,report.start);
          assert.equal(artifact.content_payload.window_end_utc,report.endExclusive);
          const foreign=await local.read("assistant_owner_digest_v2",artifactReads[0].payload,true);
          assert.equal(foreign.status,403);
          assert.equal(foreign.data.code,"42501");
          console.log("PASS PostgREST V2 matching CRM, partial financials and foreign denial",width);
        } else console.log("PASS CRM source identity and V1 comparison withheld",width);
      }
      assert.deepEqual([
        report.opened,
        report.closed,
        report.waiting,
        report.assigned,
      ], [12, 10, 2, 1]);
      assert.ok(report.sources.waiting.includes(expectedTicket));
    } else {await page.getByText(/Asia\/Ho_Chi_Minh · Bản 2 · Lịch sử/)
        .waitFor();}
    assert.equal(page.url().split("#")[0], origin + scoped);
    assert.equal(logins, 1);
    await page.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00").click();
    await page.getByRole("button", {
      name: local
        ? /Chờ phản hồi lâu nhất · CSKH/
        : /Quá hạn lâu nhất · Thu ngân · 30 phút/,
    }).click();
    assert.ok(
      await page.evaluate(
        (t) => document.activeElement.textContent.includes(t),
        expectedTicket,
      ),
    );
    assert.equal(
      await page.evaluate(() =>
        document.documentElement.scrollWidth > innerWidth
      ),
      false,
    );
    if (local) {
      await page.getByText(
        "Còn chờ phản hồi đầu tiên · 1/3 phiếu tồn lúc 06:00 · Bản 1",
      ).waitFor();
      assert.deepEqual(responses[1].data.pending.map((item) => item.id), [
        expectedTicket,
      ]);
    } else {assert.ok(
        (await page.locator("body").innerText()).includes(
          "Chờ nhận phiếu lâu nhất lúc 06:00 · 1 giờ 0 phút",
        ),
      );}
    await page.getByText("Đăng nhập thành công!", { exact: true }).waitFor({
      state: "hidden",
    });
    await page.screenshot({ path: join(out, "queue-" + width + ".png") });
    const botGroup = page.getByRole("region", { name: "Đăng ký do bot tạo" });
    if (!local) {
      await page.getByText("Xem thời gian tiết kiệm",{exact:true}).click();
      const note=page.getByText("1 phiếu tiếp nối chỉ trừ thời gian xử lý và sửa lại.",{exact:true});
      await note.waitFor();
      await note.locator("..").getByText("Tốn thêm 20 giây",{exact:true}).waitFor();
      await note.locator("..").screenshot({path:join(out,"followup-"+width+".png")});
      await page.getByText("Xem cách tính và mã phiếu",{exact:true}).click();
      const frozen=page.getByRole("region",{name:"Số đo đã lưu · Bản 2"});
      await frozen.getByText("Thủ công ước tính 100 giây · Tổng xử lý 100 giây · Sửa lại 20 giây",{exact:true}).waitFor();
      const detail=frozen.getByText("Tiếp nối phiếu "+previous+" · Chỉ trừ thời gian xử lý và sửa lại.",{exact:true});
      await detail.waitFor();
      const card=detail.locator("..");
      await card.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      assert.equal(await card.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.scrollWidth<=el.clientWidth && el.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-4));
      }),true);
      await card.screenshot({path:join(out,"previous-"+width+".png")});
      const scope={p_club:club,p_day:day,p_revision:2};
      assert.deepEqual(workReads,[["assistant_effort_receipt",scope]]);
      const updated=page.locator('details[data-morning="work"]');
      await updated.locator(":scope > summary").click();
      await updated.getByText("Đối chiếu thời gian",{exact:true}).click();
      await updated.getByText("Tiết kiệm 30 giây",{exact:true}).waitFor();
      await note.locator("..").getByText("Tốn thêm 20 giây",{exact:true}).waitFor();
      await frozen.getByText(/Thủ công ước tính 100 giây/).waitFor();
      assert.deepEqual(workReads,[["assistant_effort_receipt",scope],
        ["assistant_work_report",{...scope,p_from:"2026-11-01",p_until:"2026-11-30"}]]);
      console.log("PASS follow-up cost, previous case and morning estimate",width);
      const linked=page.getByRole("region",{name:"Chi phí gồm lượt hỏi tiếp"});
      await linked.getByText("Bình quân trên 2 yêu cầu · 0,000005 USD",{exact:true}).waitFor();
      await linked.getByText("Bình quân trên 1 yêu cầu khách xác nhận AI đã giải quyết · 0,000009 USD",{exact:true}).waitFor();
      await linked.getByText("Không gọi model trong cả yêu cầu · 1/2 (50%)",{exact:true}).waitFor();
      const chats=linked.getByRole("region",{name:"Chi phí theo hội thoại Telegram"});
      await chats.getByText("Bình quân trên 1 hội thoại Telegram · 0,000009 USD",{exact:true}).waitFor();
      await chats.getByText("Đối chiếu theo hội thoại · 2 yêu cầu").click();
      for(const ref of [opening,other])await chats.getByText("Yêu cầu · "+ref,{exact:true}).waitFor();
      console.log("PASS two requests in one Telegram conversation",width);
      await linked.getByText("Xem các lượt hỏi tiếp").click();
      await linked.getByText("Mã yêu cầu · "+opening,{exact:true}).waitFor();
      for(const n of [3,4]) await linked.getByText("Mã đối soát · "+charge(n),{exact:true}).waitFor();
      assert.equal(await linked.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await linked.screenshot({path:join(out,"linked-costs-"+width+".png")});
      console.log("PASS linked verified request costs and no-model share",width);
      await page.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
      await page.getByLabel("Từ ngày",{exact:true}).fill(day);
      await page.getByText("Xem kỳ đã chọn",{exact:true}).click();
      const cohort=page.getByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
      for (const text of ["1 lượt hội thoại theo ngày · 0,000009 USD/lượt","2 yêu cầu · 0,000005 USD/yêu cầu",
        "1 yêu cầu khách xác nhận AI giải quyết · 0,000009 USD/yêu cầu","Không gọi model · 1/2 (50%)"])
        await cohort.getByText(text,{exact:true}).waitFor();
      await cohort.getByText("Đối chiếu chi phí theo yêu cầu").click();
      assert.equal(await cohort.getByRole("link").getAttribute("href"),target+"#support-day");
      assert.equal(await cohort.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await cohort.screenshot({path:join(out,"period-intake-"+width+".png")});
      console.log("PASS mock period intake costs match daily group and revision",width);
      await botGroup.getByText("Thu đủ trước 06:00 · 5/6 lượt (83,3%)").waitFor();
      await botGroup.getByText("Chờ ghế 1 · Cần kiểm tra 1").waitFor();
      await botGroup.getByText("Thu đủ qua bot · 5").click();
      assert.deepEqual(await botGroup.locator("li").allTextContents(), registrations.slice(0, 5));
      await botGroup.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await botGroup.locator('li').last().click({ trial: true });
      await botGroup.screenshot({ path: join(out, "bot-" + width + ".png") });
    }
    if (local?.archivedOwner) {
      const open=page.getByRole("region",{name:"Phiếu còn mở theo bộ phận"});
      await open.getByText("Còn mở 3/3 phiếu tồn lúc 06:00 · Bản 1").waitFor();
      await open.getByText("CSKH · 3 phiếu · 1 chờ nhận").click();
      const rows=responses[1].data.openCases;
      assert.deepEqual(rows.map(r=>r.id).sort(),[...responses[0].data.sources.waiting,...responses[0].data.sources.assigned].sort());
      assert.deepEqual(rows.filter(r=>r.first_at===null).map(r=>r.id),[expectedTicket]);
      assert.deepEqual((await open.locator("code").allTextContents()).sort(),rows.map(r=>r.id).sort());
      for (const line of ["Chưa có biên nhận · Đang xử lý","Đã phản hồi · Chờ nhận","Đã phản hồi · Đang xử lý"]) {
        await open.getByText(line,{exact:true}).waitFor();
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await open.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await open.screenshot({path:join(out,"open-cases-"+width+".png")});
      console.log("PASS three open cases, two answered, one pending, cutoff and current assignment",width);
      if(local.inboxTarget){
        const waiting=rows.find(row=>row.state==="waiting");
        assert.ok(waiting);
        await open.locator("li").filter({hasText:waiting.id}).getByRole("button",{name:"Tìm trong hộp thư CSKH"}).click();
        await page.waitForURL(origin+"/cashier?tab=support");
        const inbox=page.getByRole("region",{name:"Hộp thư CSKH"});
        const search=inbox.getByRole("searchbox");
        assert.equal(await search.inputValue(),waiting.id);
        assert.equal(await inbox.getByRole("combobox").inputValue(),club);
        await inbox.getByText("1 / 3 phiếu khớp mã").waitFor();
        assert.equal(await inbox.locator("button[aria-pressed]").count(),1);
        const match=inbox.locator("button[aria-pressed]");
        assert.ok((await match.innerText()).includes("#"+waiting.id.slice(0,8)));
        await match.click();
        await inbox.getByText(waiting.id,{exact:true}).waitFor();
        await inbox.getByRole("button",{name:"Nhận phiếu",exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await inbox.screenshot({path:join(out,"inbox-target-"+width+".png")});
        await inbox.getByRole("button",{name:"Xóa lọc"}).click();
        assert.equal(await inbox.locator("button[aria-pressed]").count(),3);
        assert.ok(calls.slice(2).length>0);
        for(const [name,args] of calls.slice(2)){
          assert.equal(name,"assistant_inbox");
          assert.deepEqual(args,{p_club:club});
        }
        assert.deepEqual(errors,[]);
        console.log("PASS report to scoped waiting case, exact selection, no claim or thread read",width);
        // Only mutate the disposable ticket after all three read-only viewport checks.
        if(local.retry && width===1440){
          await page.setViewportSize({width:390,height:900});
          await inbox.getByRole("button",{name:"Nhận phiếu",exact:true}).click();
          const box=inbox.getByRole("textbox");
          const submit=inbox.getByRole("button",{name:"Gửi",exact:true});
          await box.fill(local.retry.text);
          await submit.click();
          await inbox.getByText(/Mất kết nối/).waitFor();
          assert.equal(await box.count(),0);
          assert.equal(await inbox.getByRole("log").count(),0);
          assert.equal(await inbox.getByText(waiting.id,{exact:true}).count(),0);
          assert.equal(attempts.length,1);
          const expected=[{ticket:waiting.id,request:attempts[0].args.p_request,actor:id,state:"queued",club}];
          assert.deepEqual(local.retry.queued(),expected);
          await inbox.screenshot({path:join(out,"lost-receipt.png")});
          disconnected=false;
          await inbox.getByRole("button",{name:"Làm mới",exact:true}).click();
          await inbox.getByText(/Chưa xác định kết quả/).waitFor();
          const reply=inbox.getByRole("log").getByText(local.retry.text,{exact:true});
          await reply.waitFor();
          assert.equal(await box.inputValue(),local.retry.text);
          assert.equal(attempts.length,1);
          await submit.click();
          await page.waitForFunction(()=>document.querySelector('textarea[aria-label="Tin nhắn trả lời"]')?.value==="");
          await submit.waitFor();
          assert.equal(attempts.length,2);
          assert.deepEqual(attempts[0],attempts[1]);
          assert.deepEqual(local.retry.queued(),expected);
          assert.equal(await reply.count(),1);
          assert.deepEqual(errors,[]);
          await inbox.screenshot({path:join(out,"replayed-receipt.png")});
          console.log("PASS compiled inbox lost commit response, offline refresh, same request replay, one PG outbox row");
          const accepted={request:expected[0].request,state:"accepted",message:801,finished:true,claimed:true};
          assert.deepEqual(local.retry.dispatch("accepted"),[accepted]);
          const reload=inbox.getByRole("button",{name:"Làm mới",exact:true});
          await reload.click();
          const log=inbox.getByRole("log");
          await log.locator("div.rounded-xl").filter({hasText:local.retry.text}).getByText(/Telegram đã nhận/).waitFor();
          await box.fill(local.retry.uncertainText);
          await submit.click();
          await log.getByText(local.retry.uncertainText,{exact:true}).waitFor();
          assert.equal(attempts.length,3);
          const uncertain=attempts[2].args;
          assert.notEqual(uncertain.p_request,accepted.request);
          assert.equal(uncertain.p_assignment,attempts[0].args.p_assignment);
          assert.equal(uncertain.p_case,waiting.id);
          const receipts=local.retry.dispatch("unknown");
          assert.equal(receipts.length,2);
          assert.deepEqual(receipts.find(r=>r.request===accepted.request),accepted);
          assert.deepEqual(receipts.find(r=>r.request===uncertain.p_request),
            {request:uncertain.p_request,state:"unknown",message:null,finished:true,claimed:true});
          await reload.click();
          await log.getByText(/Chưa rõ kết quả · cần kiểm tra/).waitFor();
          assert.equal(await log.getByText(local.retry.uncertainText,{exact:true}).count(),1);
          await inbox.screenshot({path:join(out,"staff-receipts.png")});
          for(const [args,state] of [[attempts[0].args,"accepted"],[uncertain,"unknown"]]){
            assert.deepEqual(await local.read("assistant_staff_send",args,false),{status:200,data:state});
          }
          const queue=await local.read("assistant_sla_queue",{p_club:club},false);
          assert.equal(queue.status,200);
          assert.ok(waiting.first_at);
          assert.deepEqual(queue.data.openCases.find(r=>r.id===waiting.id),{...waiting,state:"assigned"});
          assert.deepEqual(queue.data.pending.map(r=>r.id),[expectedTicket]);
          assert.deepEqual(await local.read("assistant_support_version",calls[0][1],false),responses[0]);
          assert.deepEqual(errors,[]);
          console.log("PASS accepted and unknown receipts, replay, unchanged first response and immutable Owner revision");
          assert.deepEqual(responses[1].data.unknownStaff,[]);
          assert.equal(queue.data.unknownStaff.length,1);
          const [issue]=queue.data.unknownStaff;
          assert.deepEqual(issue,{ticket:waiting.id,request:uncertain.p_request,at:issue.at});
          assert.ok(Date.parse(issue.at)<=Date.parse(queue.data.asOf));
          await page.goBack();
          await page.getByText("Xem báo cáo CSKH · Bản "+revision,{exact:true}).click();
          await page.getByText("Kiểm tra phản hồi của phiếu tồn lúc 06:00").click();
          const issues=page.getByRole("region",{name:"Tin nhân viên chưa rõ kết quả"});
          await issues.getByText(/1 tin trên 1 phiếu/).waitFor();
          await issues.locator("summary").click();
          await issues.getByText(issue.request,{exact:true}).waitFor();
          assert.ok((await issues.innerText()).includes(waiting.id));
          assert.ok(!(await issues.innerText()).includes(local.retry.uncertainText));
          for(const size of [390,820,1440]){
            await page.setViewportSize({width:size,height:900});
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
            await issues.screenshot({path:join(out,"owner-unknown-"+size+".png")});
          }
          const livePanel=page.getByRole("region",{name:"Tồn CSKH toàn CLB"});
          assert.equal(await livePanel.count(),0);
          await page.getByRole("button",{name:"Xem hạn phản hồi hiện tại",exact:true}).click();
          const live=queue.data.live;
          assert.equal(live.staff,3);
          await livePanel.getByText("Toàn CLB · "+live.total+" yêu cầu còn mở",{exact:true}).waitFor();
          for(const summary of await livePanel.locator("summary").all()) await summary.click();
          assert.deepEqual((await livePanel.locator("code").allTextContents()).sort(),live.requests.map(row=>row.id).sort());
          for(const source of ["731:1","731:2"]) assert.ok((await livePanel.innerText()).includes(source));
          for(const size of [390,820,1440]){
            await page.setViewportSize({width:size,height:900});
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
            await livePanel.screenshot({path:join(out,"live-backlog-"+size+".png")});
          }
          console.log("PASS owner live backlog, prior intake, review and staff counts",live.total,live.ai,live.review,live.staff);
          await issues.locator("summary").click();
          await issues.getByRole("button",{name:"Tìm trong hộp thư CSKH"}).click();
          assert.equal(await search.inputValue(),waiting.id);
          assert.equal(attempts.length,3);
          assert.deepEqual(errors,[]);
          console.log("PASS Owner unknown staff request, exact open ticket link, 390/820/1440");
        }
        return;
      }
      const source = responses[0].data.privateLookups;
      const { activity, telegramServed: peers } = responses[0].data;
      assert.equal(activity.contacts.length, 15);
      assert.deepEqual(activity.unconfirmed, ["422:11","422:12","422:13"]);
      assert.ok(!JSON.stringify(peers).includes("423:14"));
      assert.deepEqual(peers.both, [{support:"721:1489",lookup:source.ticket[0]}]);
      assert.deepEqual(new Set(peers.lookupOnly), new Set([...source.food,...source.journey]));
      // Each accepted conversation has both an offer and a decision. The
      // representative is the lexically first event key, not a second peer.
      const onlySupport = Array.from({length:11},(_,i) => "721:" + (1490+i));
      assert.deepEqual(peers.supportOnly, onlySupport);
      assert.equal(source.ticket.length, 1);
      assert.equal(source.food.length, 1);
      assert.equal(source.journey.length, 1);
      assert.equal(new Set([...source.ticket, ...source.food, ...source.journey]).size, 3);
      const panel = page.getByRole("region", { name: "Tài khoản Telegram đã có phản hồi", exact: true });
      await panel.getByText("Telegram đã nhận phản hồi cho 14 tài khoản").waitFor();
      const expectedGroups = [
        ["Chỉ CSKH", onlySupport],
        ["Chỉ tra cứu riêng", [...source.food,...source.journey].sort()],
        ["Cả hai", ["721:1489 · " + source.ticket[0]]],
      ];
      assert.equal(await panel.locator("details").count(), expectedGroups.length);
      for (const [label, ids] of expectedGroups) {
        const toggle = panel.locator("summary").filter({hasText:label});
        assert.equal(await toggle.locator("strong").innerText(),String(ids.length));
        await toggle.click();
        assert.deepEqual(await panel.locator("li:visible").allTextContents(),ids);
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        if (label !== "Cả hai") await toggle.click();
      }
      await panel.screenshot({path:join(out,"served-"+width+".png")});
      console.log("PASS 14 distinct Telegram peers and exact shared receipt", width);
      assert.equal(source.accounts.length, 2);
      assert.deepEqual(new Set(source.accounts), new Set([...source.ticket, ...source.journey]));
      const lookups = page.getByRole("region", { name: "Tra cứu riêng", exact: true });
      await lookups.getByText("Tài khoản VinPoker đã liên kết",{exact:false}).waitFor();
      for (const [i, key] of ["accounts", "ticket", "food", "journey"].entries()) {
        const row = lookups.locator("details").nth(i);
        await row.locator("summary").click();
        assert.equal(await row.locator("summary strong").innerText(),String(source[key].length));
        assert.deepEqual(await row.locator("li:visible").allTextContents(), source[key]);
        await row.locator("summary").click();
      }
      await lookups.locator("summary").first().click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await lookups.screenshot({ path: join(out, "lookups-" + width + ".png") });
      console.log("PASS private lookup receipt sources", width);
      await page.getByText("Tổng hợp CSKH theo kỳ", {exact:true}).click();
      await page.getByLabel("Từ ngày", {exact:true}).fill(reportDay);
      await page.getByText("Xem kỳ đã chọn", {exact:true}).click();
      await page.getByText("14 tài khoản Telegram đã có phản hồi", {exact:true}).waitFor();
      assert.deepEqual(responses[2].data.served, {
        total:14,supportOnly:11,lookupOnly:2,both:1,days:1,
        ticket:source.ticket.length,food:source.food.length,journey:source.journey.length,
      });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      console.log("PASS period deduplication matches daily receipts",width);
      const dailyUsage=responses[0].data.intakeUsage;
      const group=responses[2].data.intakeCosts;
      if (dailyUsage && responses[0].data.chatDay && responses[2].data.intake) {
        assert.equal(group.cases,Object.keys(dailyUsage).length);
        assert.equal(group.chatDays,new Set(Object.values(responses[0].data.chatDay.roots)).size);
        assert.equal(group.turns,responses[0].data.chatDay.turns);
        assert.deepEqual(group.days,[reportDay]);
        const cohort=page.getByRole("region",{name:"Chi phí theo yêu cầu trong kỳ"});
        await cohort.getByText("Đối chiếu chi phí theo yêu cầu").click();
        assert.equal(await cohort.getByRole("link").getAttribute("href"),scoped+"#support-day");
        await cohort.screenshot({path:join(out,"period-intake-live-"+width+".png")});
        console.log("PASS local PostgREST intake costs",group.cases,group.chatDays,width);
      } else {
        assert.equal(group?.cases??0,0);
        console.log("PASS no unsupported intake costs",width);
      }
      const revenuePanel=page.getByRole("region",{name:"Doanh thu F&B theo kỳ"});
      await revenuePanel.waitFor();
      assert.equal(await revenuePanel.getByText("Sau giảm trừ · 0 ₫",{exact:true}).count(),2);
      assert.equal(await revenuePanel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      console.log("PASS compiled zero F&B period and scoped receipts",width);
      const effortPanel=page.getByRole("region",{name:"Thời gian tiết kiệm theo kỳ"});
      await effortPanel.getByText("Đủ số đo 1/10 phiếu",{exact:true}).first().waitFor();
      await effortPanel.getByText("Thiếu thời gian xử lý và sửa lại · 8 phiếu",{exact:true}).waitFor();
      await effortPanel.getByText("Thiếu mẫu thủ công phù hợp · 1 phiếu",{exact:true}).waitFor();
      await effortPanel.getByText("Đối chiếu theo ngày có phiếu",{exact:true}).click();
      assert.equal(responses[2].data.effort.savedSeconds,null);
      assert.equal(responses[2].data.effort.days[0].revision,revision);
      assert.equal(await effortPanel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await effortPanel.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await effortPanel.screenshot({path:join(out,"period-work-"+width+".png")});
      console.log("PASS incomplete period effort and pinned daily revision",width);
      const costsPanel=page.getByRole("region",{name:"Chi phí model theo kỳ"});
      await costsPanel.getByText("3/4 lượt đã đối soát",{exact:true}).waitFor();
      assert.equal(responses[2].data.modelCosts.groups.length,3);
      assert.equal(responses[2].data.modelCosts.overruns,1);
      assert.equal(responses[2].data.modelCosts.actual,"32");
      assert.equal(responses[2].data.modelCosts.held,"18");
      for (const [label,actual,held] of [
        ["CSKH","0,000032 USD","0,000000 USD"],["Marketing","0,000000 USD","0,000000 USD"],
        ["Nhân viên","Chưa có lượt đối soát","0,000018 USD"],
      ]) {
        const summary=costsPanel.getByText(label+" · test-model",{exact:true});
        await summary.click();
        const detail=summary.locator("..");
        await detail.getByText("Đã đối soát · "+actual,{exact:true}).waitFor();
        await detail.getByText("Đang giữ · "+held,{exact:true}).waitFor();
        assert.equal(await detail.getByRole("link").getAttribute("href"),
          "/club/admin/daily-digest?club="+club+"&date="+reportDay+"&supportRevision="+revision+"#support-day");
        if(label!=="Nhân viên") await summary.click();
      }
      assert.equal(await costsPanel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      await costsPanel.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await costsPanel.screenshot({path:join(out,"period-costs-"+width+".png")});
      console.log("PASS frozen period model costs by department, paid zero, hold, overrun and sources",width);
    }
    denied = true;
    await page.getByRole("button",{name:"Xem hạn phản hồi hiện tại",exact:true}).click();
    await page.getByText(
      "Quyền xem báo cáo đã thay đổi. Vui lòng kiểm tra tài khoản.",
    ).waitFor();
    await page.locator("#support-day").waitFor({ state: "detached" });
    if(approvalTest)assert.equal(await page.getByRole("heading",{name:/Phê duyệt hiện tại/}).count(),0);
    assert.equal(await page.locator("[data-owner-digest-report]").count(), 0);
    assert.equal(await page.locator("#daily-digest-club").count(), 0);
    assert.equal(await botGroup.count(), 0);
    assert.equal(
      await page.getByText(expectedTicket, { exact: false }).count(),
      0,
    );
    if (local) {
      assert.deepEqual(responses.map((r) => r.status), local.archivedOwner ? [200,200,200,403] : [200,200,403]);
      assert.equal(responses.at(-1).data.code, "42501");
      if (local.archivedOwner) {
        const { ticket, food, journey } = responses[0].data.privateLookups;
        const body = await page.locator("body").textContent();
        for (const key of [...ticket,...food,...journey,"721:1489","14 tài khoản Telegram đã có phản hồi"])
          assert.ok(!body.includes(key),"stale receipt retained after owner denial");
        console.log("PASS all three peer groups, linked accounts, receipt removal after denial",width);
      }
    }
    assert.deepEqual(calls, [
      ["assistant_support_version", {
        p_club: club,
        p_day: reportDay,
        p_revision: revision,
      }],
      ["assistant_sla_queue", { p_club: club }],
      ...(!local || local.archivedOwner ? [["assistant_owner_period", {p_club:club,p_day:reportDay,p_period:"from:"+reportDay}]] : []),
      ["assistant_sla_queue", { p_club: club }],
    ]);
    if (local?.archivedOwner) {
      assert.deepEqual(scopeReads.map((r) => r.data.map((c) => c.club_id)), [[
        club,
      ]]);
      await page.screenshot({ path: join(out, "denied-" + width + ".png") });
      await page.getByRole("button", { name: "Thử lại", exact: true }).click();
      await page.getByText("Bạn không có quyền xem CLB này").waitFor();
      await page.screenshot({ path: join(out, "retry-" + width + ".png") });
      assert.equal(scopeReads.length, 2);
      assert.deepEqual(scopeReads[1].data.map((c) => c.club_id), [club.slice(0, -1) + "2"]);
      assert.equal(await page.locator("[data-owner-digest-report], #support-day").count(), 0);
      assert.equal(calls.length, 4);
      const artifact = artifactReads[0].data;
      assert.equal(artifact.club_id, club);
      assert.equal(artifact.schema_version, pgV2?2:1);
      if(pgV2){
        assert.deepEqual(artifact.content_payload.metrics.registered_players,{state:"AVAILABLE",value:0});
        assert.deepEqual(artifact.content_payload.metrics.payout_outstanding_vnd,{state:"AVAILABLE",value:400000});
        assert.deepEqual(artifact.content_payload.metrics.dealer_payroll_outstanding_vnd,{state:"AVAILABLE",value:450000});
        assert.deepEqual(artifact.content_payload.metrics.rake_paid_vnd,{state:"AVAILABLE",value:0});
        assert.deepEqual(artifact.content_payload.metrics.fnb_net_revenue_vnd,{state:"UNAVAILABLE",value:null});
      } else assert.equal(artifact.content_payload.metrics.registrations, 137);
      assert.equal(artifact.content_payload.money_state, "PROVISIONAL");
      assert.deepEqual(artifactReads, [{
        payload: { p_club_id: club, p_business_date: reportDay, ...(pgV2?{p_revision:revision}:{}) },
        status: 200,
        data: artifact,
      }]);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS compiled digest link, sign-in, revision, queue and 403 clearing",
      width,
    );
  } catch (e) {
    console.log(
      "failed stage",
      new URL(page.url()).pathname,
      logins,
      calls.map((c) => c[0]),
      errors,
    );
    await page.screenshot({ path: join(out, "failed.png") });
    throw e;
  } finally {
    gate?.resolve();
    await context.close();
  }
}
async function checkRoute(directory, local) {
  if (typeof directory==="string" && directory.endsWith(".gz")) {
    // Only a trusted local test bundle with a separately supplied build checksum.
    const archive=readFileSync(directory);
    assert.equal(require("node:crypto").createHash("sha256").update(archive).digest("hex"),
      process.env.VINPOKER_OWNER_BUILD_SHA256);
    directory=require("node:v8").deserialize(require("node:zlib").gunzipSync(archive));
    assert.ok(directory instanceof Map);
  }
  const root = directory instanceof Map ? directory : resolve(directory);
  assert.match(
    root instanceof Map ? root.get("index.html").toString() : readFileSync(join(root, "index.html"), "utf8"),
    /assets\/player-/,
  );
  const browser = await chromium.launch({ headless: true });
  try {
    if(local?.morningPaths){
      for(const width of [390,820,1440]) for(const group of ["guests","club-open","club-review","reopen-7","invitations","ratings"]) {
        await run(browser,width,root,{...local,destination:local.morningPaths[group]},"owner",group);
      }
      return;
    }
    if (!local && process.env.VINPOKER_TEST_SHORTCUTS==="reopen-7") {
      const report={...snap,staffReopen7:{eligible:[opening,other],reopened:{[opening]:charge(1)},unobserved:[charge(2)]}};
      for(const width of [390,820,1440]) await run(browser,width,root,{
        destination:target+"&supportGroup=reopen-7#support-day",
        read:async method=>{
          assert.equal(method,"assistant_support_version");
          return {status:200,data:report};
        },
      },"owner","reopen-7");
      return;
    }
    if (!local && ["morning","reconcile"].includes(process.env.VINPOKER_TEST_SHORTCUTS)) {
      const report={...snap,supportAccepted:["882:1"],
        guestReach:{linked:[["882:1","882:3","882:4"]],unlinked:[["882:2"]]},
        aiBacklog:{[other]:{source:"882:2",carried:false,status:"open"},
          ["97000000-0000-4000-8000-000000000009"]:{source:"882:10",carried:true,status:"review"}}};
      await run(browser,390,root,null,"unconfirmed","guests");
      await run(browser,390,root,null,"foreign","club-open");
      for(const width of [390,820,1440]) {
        for(const group of ["guests","club-open"]) await run(browser,width,root,{
          destination:target+"&supportGroup="+group+"#support-day",
          read:async method=>{
            assert.equal(method,"assistant_support_version");
            return {status:200,data:report};
          },
        },"owner",group);
        if(process.env.VINPOKER_TEST_SHORTCUTS==="reconcile"){
          const mismatch={...report,guestReach:{linked:[["882:1","882:3"]],unlinked:[["882:2"],["882:4"]]},
            aiBacklog:{[other]:{source:"882:9",carried:false,status:"open"}}};
          await run(browser,width,root,{checkMismatch:true,destination:target+"&supportGroup=club-open#support-day",
            read:async method=>{
              assert.equal(method,"assistant_support_version");
              return {status:200,data:mismatch};
            },
          },"owner","club-open");
        }else await run(browser,width,root,null);
      }
      return;
    }
    if ((!local || local.intake) && process.env.VINPOKER_TEST_SHORTCUTS==="model-costs") {
      for (const width of [390,820,1440]) await run(browser,width,root,local ?? {
        day,revision:1,destination:path+"?club="+club+"&date="+day+"&supportRevision=1&supportGroup=model-costs#support-day",
        read:async method=>method==="assistant_support_version"?{status:200,data:{...snap,revision:1}}:{status:400,data:null},
      },"owner","model-costs");
      return;
    }
    if (!local && process.env.VINPOKER_TEST_SHORTCUTS==="net-pay") {
      const tour=charge(8);
      const scope={club,day,revision:snap.revision,asOf:snap.generatedAt};
      const original={id:charge(1),category:"supplies",amount:37000,paid:true,at:snap.start};
      const rows=[{...original,id:charge(3),amount:2000,adjusts:charge(2)},
        {...original,id:charge(2),amount:-9000,adjusts:original.id},original,
        {...original,id:charge(4),amount:5000,paid:false,adjusts:original.id}];
      const item={assignment:charge(5),session:charge(6),tour,us:1800000000,amount:30000};
      const reports={
        assistant_support_version:{...snap,registrations:{created:[ticket],bot:[ticket],players:[ticket],paid:[],reentries:[],movements:[],botTours:{[ticket]:tour}}},
        assistant_tour_expense_groups:{...scope,tour,paid:30000,unpaid:5000,ptPaid:null,ptReceipts:[],rows},
        assistant_day_base_pay:{...scope,pending:0,rows:[{payroll:charge(7),period:charge(9),from:day,to:"2026-12-31",
          base:180001,periodUs:10800000000,dayUs:7200000000,dayAmount:120001,unassignedUs:5400000000,
          unassigned:90001,items:[item]}]},
      };
      for(const width of [390,820,1440]) await run(browser,width,root,{
        day,revision:snap.revision,destination:target+"#support-day",netPayTest:{tour,rows},
        read:async method=>Object.hasOwn(reports,method)?{status:200,data:reports[method]}:{status:400,data:null},
      });
      return;
    }
    if (!local && process.env.VINPOKER_TEST_SHORTCUTS==="late-lookups") {
      const v1={
        artifact_id:charge(9),club_id:club,artifact_type:"OWNER_DAILY_DIGEST",schema_version:1,generated_at:snap.generatedAt,
        content_payload:{business_date:day,freshness_state:"FRESH",money_state:"PROVISIONAL",
          metrics:{registrations:17,attendance:12,entries:12,staff:2,rake_retained_vnd:1200000,
            fnb_net_revenue_vnd:300000,pending_liabilities_vnd:3000000,payroll_provisional_vnd:1500000},
          warning_codes:["MONEY_PROVISIONAL","LIABILITY_PENDING"],action_codes:["REVIEW_DAILY_CLOSE","REVIEW_PENDING_LIABILITIES"]},
      };
      const variants=[{kind:"missing",v2:null,v1},{kind:"stale",v2:await generatedDigest(snap.revision-1)},
        {kind:"matching",v2:await generatedDigest(snap.revision)}];
      const privateLookups={accounts:[charge(5),charge(7)],ticket:[charge(5)],food:[charge(6)],journey:[charge(7)]};
      const report={...snap,privateLookups,crmSource:{club,day,revision:snap.revision,readAt:snap.generatedAt}};
      for (const delayedLookup of variants) for(const width of [390,820,1440]) await run(browser,width,root,{
        delayedLookup,day,revision:snap.revision,destination:target+"&supportGroup=lookups#support-day",
        read:async method=>method==="assistant_support_version"?{status:200,data:report}:{status:400,data:null},
      },"owner","lookups");
      return;
    }
    if(local?.periodOrders){
      const date="2024-07-02";
      const queries=[
        ["assistant_owner_period",{p_club:club,p_day:date,p_period:"from:2024-07-01"}],
        ["assistant_support_version",{p_club:club,p_day:"2024-07-01",p_revision:2}],
      ];
      for(const [method,args] of queries){
        assert.equal((await local.read(method,args,true)).status,403);
        assert.equal((await local.read(method,{...args,p_club:club.slice(0,-1)+"2"},false)).status,403);
      }
      const other=club.slice(0,-1)+"2";
      const ownPeriod=await local.read("assistant_owner_period",{...queries[0][1],p_club:other},true);
      assert.equal(ownPeriod.status,200);
      assert.equal(ownPeriod.data.club,other);
      assert.deepEqual(ownPeriod.data.orderDays.map(d=>[d.registrations,d.rooms,d.rides,d.meals]),[[0,0,0,0],[0,0,0,0]]);
      const ownDay=await local.read("assistant_support_version",{...queries[1][1],p_club:other,p_revision:1},true);
      assert.equal(ownDay.status,200);
      assert.deepEqual(ownDay.data.registrations.bot,[]);
      const prior=await local.read("assistant_support_version",{...queries[1][1],p_revision:1},false);
      assert.equal(prior.status,200);
      assert.equal(prior.data.registrations.bot.length,2);
      console.log("PASS non-owner and other club denied on both reads, original day remains at two entries");
      for(const width of [390,820,1440]) await run(browser,width,root,{...local,periodPeers:true,
        day:date,revision:1,destination:path+"?club="+club+"&date="+date+"&supportRevision=1#support-day"});
      for(const width of [390,820,1440]) for(const orderIndex of [0,1]){
        await run(browser,width,root,{...local,orderIndex,day:date,revision:1,
          destination:path+"?club="+club+"&date="+date+"&supportRevision=1#support-day"});
      }
      return;
    }
    if(!local && process.env.VINPOKER_TEST_PERIOD_ORDERS){
      const report=JSON.parse(readFileSync(process.env.VINPOKER_TEST_PERIOD_ORDERS,"utf8"));
      assert.equal(report.club,club);
      for(const width of [390,820,1440]) await run(browser,width,root,{
        day:report.until,revision:1,periodOrders:true,
        destination:path+"?club="+club+"&date="+report.until+"&supportRevision=1#support-day",
        read:async method=>method==="assistant_owner_period"?{status:200,data:report}:{status:400,data:null},
      });
      return;
    }
    if(backlogFixture){
      const report=backlogFixture.report;
      assert.equal(report.revision,1);
      for(const width of [390,820,1440]) await run(browser,width,root,{
        day:report.day,revision:report.revision,
        destination:path+"?club="+club+"&date="+report.day+"&supportRevision=1&supportGroup=backlog#support-day",
        read:async method=>method==="assistant_support_version"?{status:200,data:report}:{status:400,data:null},
      },"owner","backlog");
      return;
    }
    if(!local && process.env.VINPOKER_OWNER_WINDOWS){
      const shortcut=process.env.VINPOKER_TEST_SHORTCUTS==="invitations"?"invitations":"ratings";
      await require("./owner-window-route.local.cjs")(process.env.VINPOKER_OWNER_WINDOWS,
        (width,report,windowCheck)=>run(browser,width,root,{
          day:report.day,revision:report.revision,windowCheck,
          destination:path+"?club="+club+"&date="+report.day+"&supportRevision="+report.revision+"&supportGroup="+shortcut+"#support-day",
          read:async method=>method==="assistant_support_version"?{status:200,data:report}:{status:400,data:null},
        },"owner",shortcut),out,shortcut);
      return;
    }
    if (local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="reach") {
      for(const width of [390,820,1440]) await run(browser,width,root,{...local,day:local.supportDay,revision:1,supportOnly:true,
        destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1&supportGroup=campaign#support-day"},"owner","campaign");
      return;
    }
    if (local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="entries") {
      for (const width of [390,820,1440]) await run(browser,width,root,{...local,day:local.supportDay,revision:1,supportOnly:true,
        destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1&supportGroup=bot-entries#support-day"},"owner","bot-entries");
      return;
    }
    if (local?.seatRefresh && process.env.VINPOKER_TEST_SHORTCUTS==="reach") {
      for(const group of ["campaign","ratings"]){
        const destination=local.reachPaths[group];
        assert.ok(destination.endsWith("&supportRevision=4&supportGroup="+group+"#support-day"));
        for(const width of [390,820,1440]) await run(browser,width,root,{...local,destination},"owner",group);
      }
      return;
    }
    if (local?.seatRefresh && process.env.VINPOKER_TEST_SHORTCUTS==="entries") {
      assert.ok(local.entryPath?.endsWith("&supportRevision=4&supportGroup=bot-entries#support-day"));
      for (const width of [390,820,1440]) await run(browser,width,root,{...local,destination:local.entryPath},"owner","bot-entries");
      return;
    }
    if (local?.seatRefresh && process.env.VINPOKER_TEST_SHORTCUTS==="paidlinks") {
      for(const group of ["seat-paid","seat-bot","seat-seated","seat-history","seat-refunded","seat-closed"]) {
        const destination=local.seatPaths[group];
        assert.ok(destination && destination.endsWith("&supportRevision=4&supportGroup="+group+"#support-day"));
        for(const width of [390,820,1440]) await run(browser,width,root,{...local,destination},"owner",group);
      }
      return;
    }
    if (local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="foodreceipts") {
      for(const width of [390,820,1440]) await run(browser,width,root,{...local,day:local.supportDay,revision:1,supportOnly:true,
        destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1&supportGroup=food-bot#support-day"},"owner","food-bot");
      return;
    }
    if (local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="lookups") {
      assert.ok(local.lookupPath);
      for (const width of [390,820,1440]) {
        await run(browser,width,root,{...local,destination:local.lookupPath},"owner","lookups");
      }
      return;
    }
    if (local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="peers") {
      assert.ok(local.servedPath && local.supportDay);
      for (const width of [390,820,1440]) {
        await run(browser,width,root,{...local,destination:local.servedPath},"owner","served");
        await run(browser,width,root,{...local,day:local.supportDay,revision:1,
          destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1&supportGroup=support#support-day"},"owner","support");
      }
      return;
    }
    if(local?.archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="period-work"){
      for(const width of [390,820,1440]) await run(browser,width,root,{...local,periodWork:true});
      return;
    }
    if (local && process.env.VINPOKER_TEST_SHORTCUTS==="work") {
      assert.ok(local.workPath);
      for (const width of [390,820,1440]) await run(browser,width,root,
        {...local,destination:local.workPath},"owner","work");
      return;
    }
    if (local?.staffLinks) {
      assert.deepEqual(Object.keys(local.staffLinks).sort(),["backlog","case-staff"]);
      assert.deepEqual(local.staffRows.map(row=>row.probe),Array.from({length:12},(_,i)=>489+i));
      for (const [group,destination] of Object.entries(local.staffLinks)) {
        for (const width of [390,820,1440]) await run(browser,width,root,{...local,destination},"owner",group);
      }
      return;
    }
    if(local?.archivedOwner && (local.prizeRun || local.multiProof || ["finance","basepay","correction"].includes(process.env.VINPOKER_TEST_SHORTCUTS))) {
      assert.equal(process.env.VINPOKER_PG_DIGEST_V2,"1");
      for(const revision of local.multiProof?[1,2]:[1]) for(const width of [390,820,1440]) await run(browser,width,root,{
        ...local,day:local.supportDay,revision,supportOnly:true,
        destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision="+revision+"#support-day"});
      return;
    }
    if(local?.archivedOwner && process.env.VINPOKER_PT_OVERLAP==="1") {
      for(const width of [390,820,1440]) await run(browser,width,root,{
        ...local,ptOverlap:true,day:local.supportDay,revision:1,
        destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1#support-day"});
      return;
    }
    if (local?.seatRefresh && process.env.VINPOKER_TEST_SHORTCUTS==="1") {
      assert.deepEqual(Object.keys(local.casePaths).sort(),["case-open","case-unknown","case-verified"]);
      for (const [group,destination] of Object.entries(local.casePaths)) {
        for (const width of [390,820,1440]) await run(browser,width,root,
          {...local,destination},"owner",group);
      }
      for(const [group,destination] of [["seat-review",local.reviewPath],["orders",local.ordersPath]]) {
        assert.ok(destination);
        for (const width of [390,820,1440]) await run(browser,width,root,
          {...local,destination},"owner",group);
      }
      assert.ok(local.waitingPath);
      for (const width of [390,820,1440]) await run(browser,width,root,
        {...local,destination:local.waitingPath},"owner","seat-waiting");
      return;
    }
    if (!local && process.env.VINPOKER_TEST_SHORTCUTS==="staff") {
      // The booking fixture has no handoffs. Keep this separate from PostgREST evidence.
      const data = {...snap,
        activity:{...snap.activity,answers:["882:1","882:3","882:4"],offers:["882:2"]},
        standaloneCases:{...snap.standaloneCases,[other]:{source:"882:2",outcome:"staff"}},
        staffRequestRoots:{[ticket]:ticket},intakeHandoffs:{[other]:ticket},
      };
      for (const width of [390,820,1440]) await run(browser,width,root,{
        destination:target+"&supportGroup=case-staff#support-day",
        read:async method=>{
          assert.equal(method,"assistant_support_version");
          return {status:200,data};
        },
      },"owner","case-staff");
      return;
    }
    if (!local && process.env.VINPOKER_TEST_SHORTCUTS==="1") {
      await run(browser,390,root,null,"foreign","seat-waiting");
      await run(browser,390,root,null,"unconfirmed","backlog");
      for(const width of [390,820,1440]) for(const group of ["backlog","seat-waiting"]) {
        await run(browser,width,root,null,"owner",group);
      }
      return;
    }
    if (!local) {
      await run(browser, 390, root, null, "unconfirmed");
      await run(browser, 390, root, null, "foreign");
    }
    if (local?.archivedOwner) await run(browser, 390, root, local, "foreign");
    for (const width of [390, 820, 1440]) {
      await run(browser, width, root, local);
      if(!local && process.env.VINPOKER_TEST_DIGEST_V2==="1") {
        await run(browser,width,root,null,"owner","changed");
        await run(browser,width,root,null,"owner","stale");
      }
      if (local?.supportDay) {
        await run(browser,width,root,{...local,day:local.supportDay,revision:1,supportOnly:true,
          destination:path+"?club="+club+"&date="+local.supportDay+"&supportRevision=1#support-day"});
      }
      if(local?.archivedOwner && process.env.VINPOKER_INBOX_TARGET==="1"){
        await run(browser,width,root,{...local,inboxTarget:true});
      }
    }
  } finally {
    await browser.close();
  }
}
module.exports = checkRoute;
if (require.main === module) void checkRoute(process.argv[2]);
