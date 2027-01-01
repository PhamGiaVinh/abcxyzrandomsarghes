import { createHmac, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export async function httpFixture(
  { root, password, port, sql, owner: ownerMode = false, cronDay, staff: shiftMode = false, registration, reentryHttp = false, reentryBundle = false, journey = false, journeyRace, recoveryRows, bookingReport = false, food, mealFlow=false, keepBundle, trip, ticketMode, tripHelp, usage=false, staffFoodDir, foodLedger=false, tourBrowser=false, privateCampaign=false, cost=false, shutdown=false, archivedOwner=false, agendaBrowser, crmBrowser, periodOrders=false, wageEvidence, topicSwitch=false },
) {
  const realCron = ownerMode && (Boolean(cronDay) || (bookingReport && process.env.VP_TEST_OWNER_CRON === "1"));
  const secret = randomBytes(32).toString("hex");
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  function sign(role, sub) {
    const body = encode({ alg: "HS256", typ: "JWT" }) + "." +
      encode({ role, sub, exp: Math.floor(Date.now() / 1000) + (realCron ? 420 : 120) });
    return body + "." +
      createHmac("sha256", secret).update(body).digest("base64url");
  }
  const token = sign("service_role");
  const player = sign("authenticated", "91000000-0000-4000-8000-000000000001");
  const env = Object.fromEntries(
    [
      "Path",
      "PATH",
      "SystemRoot",
      "TEMP",
      "TMP",
      "DENO_DIR",
      "USERPROFILE",
      "HOME",
    ]
      .filter((key) => process.env[key]).map((key) => [key, process.env[key]]),
  );
  if (ticketMode === "service") {
    // Resume real reply workers against the same database as Cashier and Floor.
    sql(String.raw`\i supabase/pending-migrations/20270129000001_assistant_public_knowledge.sql
\i supabase/pending-migrations/20270129000002_assistant_faq_visibility.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000010_assistant_staff_replies.sql
\i supabase/pending-migrations/20270129000039_assistant_journey_reply_binding.sql
\i supabase/pending-migrations/20270130000034_assistant_reply_recovery.sql`);
  }
  if(trip===true || trip==="loss" || registration || mealFlow || ticketMode==="scope" || ticketMode==="service"){
    // Load the snapshot table without the unrelated support inbox dependencies.
    const schema=readFileSync(join(root,"supabase/pending-migrations/20270129000013_assistant_owner_support.sql"),"utf8");
    const table=schema.match(/CREATE TABLE public\.assistant_owner_support_days\([\s\S]*?\);/);
    if(!table) throw Error("missing owner snapshot schema");
    const setup = registration || mealFlow || ticketMode==="scope" || ticketMode==="service" ? String.raw`\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270130000015_assistant_lookup_receipts.sql` : String.raw`\i tests/assistant/trip-owner-schema.pg17.sql`;
    sql(table[0]+"\n"+setup);
  }
  if (!archivedOwner && (ownerMode || topicSwitch || trip === true)) {
    sql(String.raw`\i supabase/pending-migrations/20270130000018_assistant_owner_authorize.sql`);
  }
  if (!archivedOwner && topicSwitch === "quality") sql(String.raw`\i supabase/pending-migrations/20270130000035_assistant_owner_recovery.sql
\i supabase/pending-migrations/20270130000036_assistant_case_revision_order.sql`);
  if (ownerMode && !cronDay && !bookingReport && !shiftMode) console.log(sql(String.raw`\i tests/assistant/owner-authorize.pg17.sql`));
  if (!archivedOwner && !staffFoodDir && !ownerMode && !crmBrowser && !periodOrders) {
    // Some single-service fixtures omit the inbox. Install just the empty
    // handoff relation for those fixtures. --http uses the full inbox and grants.
    if (sql("SELECT to_regclass('public.assistant_support_cases') IS NULL").trim()==="t") {
      sql("CREATE TABLE public.assistant_support_cases(club_id uuid,bot_id bigint,chat_id bigint,state text)");
    }
    sql(String.raw`\i supabase/pending-migrations/20270130000030_assistant_direct_turn.sql`);
    if (privateCampaign) console.log(sql(String.raw`\i supabase/pending-migrations/20270130000025_assistant_reminders.sql
\i supabase/pending-migrations/20270130000031_assistant_outbound_handoff.sql
\i tests/assistant/campaign-take.pg17.sql`));
  }
  const start = () => spawn("postgrest", [], {
    cwd: root,
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env,
      // Bound the isolated PostgREST worker on memory-constrained Windows hosts.
      ...(process.env.GHCRTS === "-N1" ? { GHCRTS: "-N1" } : {}),
      PGRST_DB_URI: staffFoodDir || archivedOwner
        ? "postgres://postgres:" + password + "@127.0.0.1:" + port + "/vinpoker_ops_ai_archive"
        : "postgres://vp_fixture:" + password + "@127.0.0.1:" + port +
        "/vp_ai_00",
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: "56484",
      PGRST_JWT_SECRET: secret,
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_DB_SCHEMAS: "public",
      PGRST_DB_POOL: "4",
    },
  });
  const onClose = server => new Promise((resolve) => {
    server.on("close", resolve);
    server.on("error", () => resolve(-1));
  });
  let server = start();
  let closed = onClose(server);
  try {
    let ready = false;
    let restarted = false;
    for (let i = 0; i < 80; i++) {
      // Intermittent Windows exit 3 before the first anonymous probe completes.
      // Never repeat fixture setup, a signed request or a delivery attempt.
      if (!restarted && process.platform === "win32" && server.exitCode === 3) {
        await closed;
        restarted = true;
        console.log("PostgREST startup exit 3, retrying local server once before tests");
        server = start();
        closed = onClose(server);
        continue;
      }
      if (server.exitCode !== null) throw Error("PostgREST stopped during startup (" + server.exitCode + ")");
      try {
        const r = await fetch(
          "http://127.0.0.1:56484/rpc/" +
            (agendaBrowser ? "assistant_tour_agenda" : food ? "assistant_fnb_menu" : registration
              ? "assistant_register_confirm"
              : "assistant_read_faq"),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(food ? {p_chat:81,p_bot:111,p_reference:food,p_sent:Math.floor(Date.now()/1000)} : registration
                ? { p_chat: 81, p_bot: 12, p_quote: registration }
                : {}),
              p_club: "92000000-0000-4000-8000-000000000001",
            }),
            redirect: "error",
            signal: AbortSignal.timeout(500),
          },
        );
        await r.text();
        if (r.status === 401 || r.status === 403) {
          ready = true;
          break;
        }
        if (r.ok) throw Error("unexpected anonymous access");
      } catch (e) {
        if (e.message === "unexpected anonymous access") throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!ready) throw Error("PostgREST not ready or anonymous grant mismatch");
    if(periodOrders){
      const {default:checkRoute}=await import("./owner-route.local.cjs");
      const before=()=>sql("SELECT jsonb_agg(report ORDER BY club_id,business_day,revision) FROM public.assistant_owner_support_days");
      const frozen=before();
      await checkRoute(process.env.VINPOKER_OWNER_BUILD,{periodOrders:true,read:async(method,payload,denied)=>{
        if(!["assistant_owner_period","assistant_support_version"].includes(method)) throw Error("Unexpected period method");
        const response=await fetch("http://127.0.0.1:56484/rpc/"+method,{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+(denied?sign("authenticated","91000000-0000-4000-8000-000000000002"):player)},
          body:JSON.stringify(payload),
        });
        return {status:response.status,data:await response.json()};
      }});
      if(before()!==frozen) throw Error("Report changed after period reads");
      console.log("PASS period and daily snapshots unchanged after navigation");
      return;
    }
    if (crmBrowser) {
      const {crmTest}=await import("./crm-browser.mjs");
      return await crmTest({root,sql,dir:crmBrowser,asUser:id=>sign("authenticated",id)});
    }
    if (agendaBrowser) {
      if (!archivedOwner) throw Error("agenda requires local archive");
      return await agendaBrowser(async (viewer,method,args)=>{
        if (!["assistant_tour_agenda","assistant_propose_agenda","assistant_decide_agenda"].includes(method))
          throw Error("Unexpected agenda method");
        const response=await fetch("http://127.0.0.1:56484/rpc/"+method,{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated",viewer)},
          body:JSON.stringify(args),
        });
        return {status:response.status,data:await response.json()};
      });
    }
    if (staffFoodDir) {
      const { staffFood } = await import("./staff-food-http.mjs");
      await staffFood({root,sql,dir:staffFoodDir,foodLedger,asUser:id=>sign("authenticated",id)});
      return;
    }
    if (shutdown) {
      const {VP_TEST_PYTHON, VP_TEST_DENO} = process.env;
      if (!VP_TEST_PYTHON || !VP_TEST_DENO) throw Error("test executables required");
      const child = spawnSync(VP_TEST_PYTHON, ["-B", "tests/assistant/stop-process.py", VP_TEST_DENO], {
        cwd: root, windowsHide: true, timeout: 50000, encoding: "utf8",
        env: {...env, VP_STOP_LOCAL_TOKEN: token},
      });
      if (child.error || child.status !== 0 || !["customer","owner"].every(lane =>
        child.stdout.includes("PASS " + lane + " CTRL_BREAK_EVENT, receipt drain, exit 0"))) {
        throw Error((child.stdout + child.stderr).replaceAll(token, "[hidden]").slice(-900));
      }
      console.log(child.stdout.trim());
      return;
    }
    if (bookingReport && (process.env.VINPOKER_NATIVE_BROWSER === "1" || process.env.VINPOKER_OWNER_BUILD)) {
      // Match the test auth shim in http.pg17.sql for PostgREST and direct SQL.
      sql(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
          nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
      $$;`);
    }
    if (bookingReport && process.env.VINPOKER_NATIVE_BROWSER === "1") {
      const { tourBrowserTest } = await import("./tour-browser.mjs");
      await tourBrowserTest({sql,root,owner:player,other:sign("authenticated","91000000-0000-4000-8000-000000000002"),bundles:true});
    }
    if (tourBrowser) {
      const { tourBrowserTest } = await import("./tour-browser.mjs");
      await tourBrowserTest({ sql, root, owner: player, other: sign("authenticated","91000000-0000-4000-8000-000000000002") });
      return;
    }
    if (usage) {
      const { usageHttp } = await import("./usage-http.mjs");
      await usageHttp({ sql, root, owner: player, other: sign("authenticated","91000000-0000-4000-8000-000000000002") });
      return;
    }
    const runWebhook = (...args) =>
      spawnSync("deno", [
        "run",
        ...(realCron ? ["--unstable-cron"] : []),
        "--cached-only",
        "--frozen",
        "--allow-env",
        "--allow-net=127.0.0.1:56484,127.0.0.1:56485",
        topicSwitch ? "localTopicSwitch.ts" : args[0]==="--trip-owner" ? "localOwnerHttp.ts" : privateCampaign ? "localPrivateCampaign.ts" : cost ? "localCost.ts" : tripHelp ? "localJourneyHelp.ts" : food ? "localFood.ts" : journey
          ? "localJourney.ts"
          : registration
          ? "localRegistration.ts"
          : ownerMode
          ? "localOwnerHttp.ts"
          : "localHttp.ts",
        ...args,
      ], {
        cwd: join(root, "supabase/functions/telegram-player-assistant"),
        windowsHide: true,
        timeout: realCron ? 350000 : topicSwitch ? 210000 : 30000,
        env: {
          ...env,
          FIXTURE_TOKEN: token,
          ...(privateCampaign && args[1]==="send" ? {
            FIXTURE_RECIPIENT: sign("authenticated","91000000-0000-4000-8000-000000000086"),
          } : {}),
          FIXTURE_PLAYER: journey && args[0]==="--pages" && args[2]
            ? sign("authenticated","91000000-0000-4000-8000-000000000002")
            : args.includes("--pair") || tripHelp || cost || privateCampaign ? player : "",
        },
        encoding: "utf8",
      });
    if(journeyRace) return await journeyRace(runWebhook,player);
    if(recoveryRows){
      const { recoveryHttp }=await import("./recovery-http.mjs");
      recoveryHttp(sql,runWebhook,recoveryRows);
      return;
    }
    if(topicSwitch==="selector"){
      for(const phase of ["offer","decision"]){
        const run=runWebhook("selector",phase);
        if(run.error) throw Error("selector "+phase+" process "+run.error.code);
        if(run.status!==0) throw Error((run.stderr||"selector stopped").replaceAll(token,"[hidden]").slice(-900));
        console.log(run.stdout.trim());
      }
      return;
    }
    if(topicSwitch==="service"){
      const {serviceMatrix}=await import("./service-http.mjs");
      serviceMatrix(sql,(...args)=>{
        const result=runWebhook("service",...args);
        if(result.status!==0) throw Error((result.stderr||"service runtime").replaceAll(token,"[hidden]").slice(-800));
        console.log(result.stdout.trim());
      });
      console.log(sql(String.raw`\i supabase/pending-migrations/20270130000015_assistant_lookup_receipts.sql
\i supabase/pending-migrations/20270130000016_assistant_telegram_served.sql
\i supabase/pending-migrations/20270130000032_assistant_support_accepted.sql
\i supabase/pending-migrations/20270130000110_assistant_guest_reach.sql
\i tests/assistant/service-handoff-owner.pg17.sql`).trim());
      const report = runWebhook("service-owner");
      if(report.status!==0) throw Error((report.stderr||"service owner").replaceAll(token,"[hidden]").slice(-800));
      if(sql("SELECT count(*) FROM public.assistant_owner_deliveries WHERE bot=717 AND state='accepted' AND message_id>0").trim()!=="1")
        throw Error("service owner receipt");
      if(process.env.VINPOKER_TEST_SHORTCUTS==="service-morning"){
        const paths=JSON.parse(report.stdout.split(/\r?\n/).find(line=>line.startsWith("MORNING_PATHS "))?.slice(14)??"{}");
        if(!paths.invitations || !paths.ratings || !paths.guests || !paths["club-open"] || !paths["club-review"] || !paths["reopen-7"] || !process.env.VINPOKER_OWNER_BUILD) throw Error("Missing service paths or build");
        const evidence=()=>sql(`SELECT jsonb_build_object('report',s.report,'delivery',to_jsonb(d))
          FROM public.assistant_owner_support_days s JOIN public.assistant_owner_deliveries d
            ON s.club_id=d.club_id AND s.business_day=d.business_day AND s.revision=d.revision
          WHERE d.bot=717 AND d.state='accepted' AND s.revision=1`).trim();
        const before=evidence();
        const {report:snapshot}=JSON.parse(before);
        const {default:checkRoute}=await import("./owner-route.local.cjs");
        await checkRoute(process.env.VINPOKER_OWNER_BUILD,{
          morningPaths:paths,snapshot,day:snapshot.day,revision:snapshot.revision,
          read:async(method,payload)=>{
            if(method!=="assistant_support_version") throw Error("unexpected morning RPC");
            const result=await fetch("http://127.0.0.1:56484/rpc/"+method,{
              method:"POST",redirect:"error",body:JSON.stringify(payload),
              headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated","91000000-0000-4000-8000-000000000001")},
            });
            return {status:result.status,data:await result.json()};
          },
        });
        if(evidence()!==before) throw Error("Morning shortcuts changed stored report or delivery");
        console.log("PASS unchanged service report and delivery after eighteen signed-in PostgREST reads including invitation and rating cohorts");
      }
      console.log(report.stdout.trim());
      return;
    }
    if(topicSwitch==="calendar"){
      const {calendarMatrix}=await import("./calendar-http.mjs");
      calendarMatrix(sql,(...args)=>{
        const result=runWebhook("calendar",...args);
        if(result.status!==0) throw Error((result.stderr||"calendar runtime").replaceAll(token,"[hidden]").slice(-800));
        console.log(result.stdout.trim());
      });
      return;
    }
    if(topicSwitch==="conversation"){
      const {conversationMatrix}=await import("./conversation-http.mjs");
      await conversationMatrix(sql,phase=>{
        const result=runWebhook("conversation",phase);
        if(result.status!==0) throw Error((result.stderr||"conversation runtime").replaceAll(token,"[hidden]").slice(-800));
        console.log(result.stdout.trim());
      });
      return;
    }
    if(topicSwitch==="reminder"){
      const [club,reference]=sql("SELECT club_id,upper(reference_code) FROM public.tournament_registrations").trim().split("|");
      const result=runWebhook("reminder",club,reference);
      if(result.status!==0)throw Error((result.stderr||"reminder runtime").replaceAll(token,"[hidden]").slice(-800));
      console.log(result.stdout.trim());
      if(sql("SELECT string_agg(state,',' ORDER BY command) FROM public.assistant_reminders").trim()!=="suppressed,off,accepted" ||
        sql("SELECT count(*) FROM public.cashier_buyin_movements").trim()!=="0" ||
        sql("SELECT count(*) FROM public.tournament_registrations").trim()!=="1") throw Error("reminder side effect or history");
      return;
    }
    if(topicSwitch==="owner-margin"){
      if(!archivedOwner)throw Error("margin requires archived owner fixture");
      const result=runWebhook("owner-margin");
      if(result.status!==0)throw Error((result.stderr||"margin delivery failed").replaceAll(token,"[hidden]").slice(-900));
      console.log(result.stdout.trim());
      const {wageRead}=await import("./wage-read.mjs");
      await wageRead(sql,wageEvidence,async(method,args)=>{
        const response=await fetch("http://127.0.0.1:56484/rpc/"+method,{
          method:"POST",redirect:"error",body:JSON.stringify(args),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
        });
        if(!response.ok)throw Error(method+" returned "+response.status);
        return response.json();
      });
      return;
    }
    if(topicSwitch){
      for(const phase of topicSwitch==="quality" ? ["offer","decision","staff","staff-owner"] : ["customer","owner"]){
        const run = runWebhook(phase, ...(archivedOwner && phase === "staff-owner" ? ["--partial-effort"] : []));
        if (run.error) throw Error("topic " + phase + " process " + run.error.code);
        if (run.status !== 0) throw Error((run.stderr || "topic switch stopped").replaceAll(token,"[hidden]").slice(-1000));
        console.log(run.stdout.trim());
        if (phase==="owner" && process.env.VINPOKER_TEST_SHORTCUTS==="model-costs") {
          const destination=run.stdout.split(/\r?\n/).find(line=>line.startsWith("COST_PATH "))?.slice(10);
          if(!destination || !process.env.VINPOKER_OWNER_BUILD) throw Error("missing model cost link or build");
          const intake=JSON.parse(sql("SELECT report FROM public.assistant_owner_support_days WHERE report ? 'intakeUsage' AND revision=1"));
          const {default:checkRoute}=await import("./owner-route.local.cjs");
          await checkRoute(process.env.VINPOKER_OWNER_BUILD,{
            destination,intake,day:intake.day,revision:1,club:"92000000-0000-4000-8000-000000000002",
            read:async(method,payload)=>{
              if(method!=="assistant_support_version") throw Error("unexpected cost RPC");
              const result=await fetch("http://127.0.0.1:56484/rpc/"+method,{
                method:"POST",redirect:"error",body:JSON.stringify(payload),
                headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated","91000000-0000-4000-8000-000000000001")},
              });
              return {status:result.status,data:await result.json()};
            },
          });
        }
        if (phase==="staff-owner" && process.env.VINPOKER_OWNER_BUILD) {
          const destination = run.stdout.split(/\r?\n/).find(line=>line.startsWith("FIXTURE_PATH "))?.slice(13);
          const staffLinks = process.env.VINPOKER_TEST_SHORTCUTS === "handoffs"
            ? Object.fromEntries(run.stdout.split(/\r?\n/).filter(line=>line.startsWith("STAFF_PATH "))
                .map(line=>line.split(" ").slice(1))) : null;
          const staffRows = staffLinks && JSON.parse(sql(`SELECT json_agg(json_build_object(
            'ticket',id,'source',offer_key,'probe',chat_id-9000) ORDER BY chat_id)
            FROM public.assistant_support_cases WHERE bot_id=721 AND club_id='92000000-0000-4000-8000-000000000001'`));
          const receipt = JSON.parse(sql(`SELECT json_build_object('day',d.business_day,'revision',d.revision,
            'ticket',c.id) FROM public.assistant_owner_deliveries d
            JOIN public.assistant_support_cases c ON c.club_id=d.club_id AND c.decision_key='422:2'
            WHERE d.bot=723 AND d.state='accepted' AND d.message_id>0`));
          if (archivedOwner) {
            const { default: assert } = await import("node:assert/strict");
            const { createContractValidator } = await import("../../automation-platform/src/contracts/validator.js");
            const { loadOwnerDailyDigestReport } = await import("../../src/ops/digest/ownerDailyDigestReadAdapter.ts");
            const clubId = "92000000-0000-4000-8000-000000000001";
            const checks = sql(String.raw`\i tests/assistant/digest-v2.pg17.sql`).trim().split(/\r?\n/);
            for (const line of checks) if (line.startsWith("PASS ")) console.log(line);
            const corrected = JSON.parse(checks.find(line=>line.startsWith("{")));
            createContractValidator().validateDigestArtifact(corrected);
            const complete = await loadOwnerDailyDigestReport({getLatest:async()=>corrected},{clubId,reportDate:receipt.day});
            assert.equal(complete.snapshot.revision,2);
            assert.equal(complete.freshnessState,"FRESH");
            assert.equal(complete.fnbAmount,-25000);
            assert.equal(complete.moneyState,"PROVISIONAL");
            console.log("PASS signed F&B correction through automation contract and web reader");
            const read = async revision => {
              const response = await fetch("http://127.0.0.1:56484/rpc/assistant_owner_digest_v2", {
                method:"POST",redirect:"error",
                headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
                body:JSON.stringify({p_club_id:clubId,p_business_date:receipt.day,p_revision:revision}),
              });
              assert.equal(response.status,200);
              return response.json();
            };
            const artifact = await read(receipt.revision);
            createContractValidator().validateDigestArtifact(artifact);
            const report = await loadOwnerDailyDigestReport({getLatest:async()=>artifact},{clubId,reportDate:receipt.day});
            assert.equal(report.snapshot.revision,receipt.revision);
            assert.equal(report.rakeAmount,0);
            assert.equal(report.fnbAmount,null);
            assert.deepEqual(await read(undefined),artifact);
            assert.equal(await read(receipt.revision+1),null);
            console.log("PASS PostgreSQL V2 through PostgREST, automation contract, web reader, latest and missing revision");
          }
          const { default: checkRoute } = await import("./owner-route.local.cjs");
          const retry = archivedOwner && process.env.VINPOKER_INBOX_RETRY==="1";
          const retryText = "Offline receipt TEST 500", uncertainText = "Unknown receipt TEST 500";
          const dispatch = state => {
            const result = runWebhook("browser-reply",state);
            if (result.status!==0) throw Error((result.stderr || "browser delivery failed").replaceAll(token,"[hidden]").slice(-800));
            console.log(result.stdout.trim());
            return JSON.parse(sql(`SELECT json_agg(json_build_object('request',o.request_id,'state',o.state,
              'message',o.message_id,'finished',o.finished_at IS NOT NULL,'claimed',o.attempt IS NOT NULL))
              FROM public.assistant_staff_outbox o JOIN public.assistant_staff_content m USING(request_id)
              WHERE m.body IN ('Offline receipt TEST 500','Unknown receipt TEST 500')`));
          };
          const queued = () => JSON.parse(sql(`SELECT coalesce(json_agg(json_build_object(
            'ticket',o.case_id,'request',o.request_id,'actor',o.actor,'state',o.state,'club',c.club_id)), '[]')
            FROM public.assistant_staff_outbox o JOIN public.assistant_staff_content m USING(request_id)
            JOIN public.assistant_support_cases c ON c.id=o.case_id WHERE m.body='Offline receipt TEST 500'`));
          if (retry && queued().length) throw Error("expected clean retry fixture");
          // Replay an earlier service day through the owner RPC. The same peer
          // has two accepted replies, another misses cutoff and B shares a chat.
          const prize=archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="prize";
          const multi=archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="multi";
          const foodSupport=archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="basepay" && process.env.VINPOKER_FOOD_SUPPORT==="1";
          const supportDay = archivedOwner ? sql((foodSupport?"SET vinpoker.test_food_support='on';\n":"")+(multi?"SET vinpoker.test_prize='multi';\n":prize?"SET vinpoker.test_prize='on';\n":process.env.VINPOKER_TEST_SHORTCUTS==="basepay"?"SET vinpoker.test_refund='on';\n":"")+String.raw`\i tests/assistant/support-accepted.pg17.sql`).trim() : null;
          if (archivedOwner && !/^\d{4}-\d\d-\d\d$/.test(supportDay)) throw Error("missing support day");
          if(archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="basepay"){
            if(foodSupport){
              sql(String.raw`\i tests/assistant/food-support.pg17.sql`);
              console.log("PASS frozen gift, below cost, exact cost, prior partial return, invalid references, ACL and replay");
            }
            sql(String.raw`\i tests/assistant/base-pay.pg17.sql`);
            sql(String.raw`\i tests/assistant/tour-funding.pg17.sql`);
            console.log("PASS native Finance and four paid receipts, three confirmed quotes, signed balance after GTD");
            console.log("PASS split refund and five invalid refund states, missing/covered/short GTD, Cashier drift, ACL and replay");
            console.log("PASS base salary, day cutoff, rounding, assignment, idle, hours drift and replay");
          }
          const multiProof=multi ? JSON.parse(sql(String.raw`\i tests/assistant/multi-prize.pg17.sql`)) : null;
          if(multi) console.log("PASS individual award replaced by global obligation once, prior snapshot and correction replay intact");
          const prizeRun=prize ? sql(`SELECT r.id FROM public.tournament_payout_runs r
            JOIN public.tournament_registrations tr ON tr.tournament_id=r.tournament_id
            WHERE tr.club_id='92000000-0000-4000-8000-000000000001' AND tr.reference_code='TESTFEE2'
              AND r.status='applied'`).trim() : null;
          if(prize && !/^[a-f0-9-]{36}$/.test(prizeRun)) throw Error("missing TEST prize run");
          if(prize) console.log("PASS post-snapshot payment reduced live obligations by 400000 while frozen total stayed 3300000");
          const approvals=archivedOwner && process.env.VINPOKER_APPROVAL_TEST==="1";
          const feeReceipts = archivedOwner ? JSON.parse(sql(`SELECT json_agg(json_build_object(
            'order',r.id,'tour',r.tournament_id,'payment',m.id,'at',q.confirmed_at,
            'kind',CASE WHEN r.source_entry_id IS NULL THEN 'initial' ELSE 'reentry' END)
            ORDER BY r.reference_code)
            FROM public.tournament_registrations r
            JOIN public.cashier_buyin_movements m ON m.registration_id=r.id AND m.club_id=r.club_id
              AND m.tournament_id=r.tournament_id AND m.applied_amount=117000 AND m.purpose='buyin'
            LEFT JOIN public.assistant_registration_quotes q ON q.registration_id=r.id
            WHERE r.club_id='92000000-0000-4000-8000-000000000001'
              AND r.reference_code IN ('TESTFEE0','TESTFEE1','TESTFEE2','TESTFEE3')`)) : null;
          if(archivedOwner && process.env.VINPOKER_PT_OVERLAP==="1") {
            sql(String.raw`\i tests/assistant/pt-overlap.pg17.sql`);
            console.log("PASS two overlapping PT pairs, adjacent shifts excluded, unchanged receipt sum and replay");
          }
          if(approvals) sql(String.raw`\i tests/assistant/approval-browser.pg17.sql`);
          const corrections=archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="correction";
          const correctionRows=()=>sql(`SELECT count(*),count(correction_request),count(DISTINCT correction_request)
            FROM public.assistant_owner_support_days WHERE club_id='92000000-0000-4000-8000-000000000001'
              AND business_day='${supportDay}'`).trim();
          if(archivedOwner && process.env.VINPOKER_TEST_SHORTCUTS==="entries"){
            const split=JSON.parse(sql(`SELECT public.assistant_bot_entries(report->'registrations')
              FROM public.assistant_owner_support_days WHERE club_id='92000000-0000-4000-8000-000000000001'
              AND business_day='${supportDay}' AND revision=1`));
            (await import("node:assert/strict")).default.deepEqual(split,{initial:1,repeat:1,initialPaid:1,repeatPaid:1});
            console.log("PASS registration split on mixed archived day");
          }
          const deliveries=()=>sql("SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY attempt),'[]') FROM public.assistant_owner_deliveries d");
          const beforeDelivery=corrections?deliveries():null;
          if(corrections && correctionRows()!=="1|0|0")throw Error("correction baseline");
          await checkRoute(process.env.VINPOKER_OWNER_BUILD, {
            renewMarketing:approvals?()=>sql(String.raw`\i tests/assistant/approval-marketing.pg17.sql`):null,
            changeAudience:approvals ? ()=>sql("UPDATE public.club_channel_integrations SET target_ref='TEST_B' WHERE club_id='92000000-0000-4000-8000-000000000001' AND channel='telegram' AND target_ref='TEST_A'") : null,
            destination, ...receipt, archivedOwner, supportDay, prizeRun, multiProof, feeReceipts, staffLinks, staffRows,
            workPath:run.stdout.split(/\r?\n/).find(line=>line.startsWith("WORK_PATH "))?.slice(10),
            lookupPath:run.stdout.split(/\r?\n/).find(line=>line.startsWith("LOOKUP_PATH "))?.slice(12),
            servedPath:run.stdout.split(/\r?\n/).find(line=>line.startsWith("SERVED_PATH "))?.slice(12),
            retry: retry ? {queued,text:retryText,uncertainText,dispatch} : null,
            read: async (method, payload, denied) => {
              const replyCall = retry && ["assistant_case_messages","assistant_staff_send","assistant_case_action"].includes(method);
              if (approvals && ["assistant_marketing_review_detail","assistant_campaign_decide","assistant_private_approve"].includes(method)) {
                if(payload.p_club!=="92000000-0000-4000-8000-000000000001" ||
                  (method!=="assistant_marketing_review_detail" && denied) ||
                  (method==="assistant_campaign_decide" && payload.p_accept!==true))throw Error("unexpected marketing scope");
              } else if (approvals && ["assistant_shift_review_state","assistant_review_shifts","assistant_publish_shifts"].includes(method)) {
                const scope=method==="assistant_publish_shifts"?payload.p_club_id:payload.p_club;
                if (denied || scope!=="92000000-0000-4000-8000-000000000001" ||
                  (method!=="assistant_shift_review_state" && payload.p_revision!==1) ||
                  (method==="assistant_review_shifts" && payload.p_decision!=="approved"))throw Error("unexpected roster scope");
              } else if (approvals && ["assistant_tour_agenda","assistant_decide_agenda"].includes(method)) {
                if (denied || payload.p_club!=="92000000-0000-4000-8000-000000000001" ||
                  (method==="assistant_decide_agenda" && (payload.p_revision!==1 || !["approve","publish"].includes(payload.p_action))))
                  throw Error("unexpected agenda scope");
              } else if (corrections && ["assistant_owner_support","assistant_correct_support_day","assistant_correction_receipt"].includes(method)){
                if(payload.p_club!=="92000000-0000-4000-8000-000000000001" || payload.p_day!==supportDay)
                  throw Error("correction scope");
              } else if (replyCall) {
                if (denied || payload.p_club!=="92000000-0000-4000-8000-000000000001" ||
                  (method==="assistant_case_action" && payload.p_action!=="take") ||
                  (method==="assistant_staff_send" && ![retryText,uncertainText].includes(payload.p_text))) throw Error("unexpected reply scope");
              } else if (archivedOwner && method==="assistant_wage_review" && process.env.VINPOKER_TEST_SHORTCUTS==="basepay") {
                if(payload.p_club!=="92000000-0000-4000-8000-000000000001" || payload.p_day!==supportDay ||
                  payload.p_revision!==1 || !feeReceipts?.length || payload.p_tour!==feeReceipts[0].tour)
                  throw Error("unexpected wage decision scope");
              } else if (archivedOwner && ["assistant_tour_funding","assistant_tour_expense_groups","assistant_tour_table_hours","assistant_tour_prior_expense","assistant_tour_expense_chain"].includes(method)) {
                if (!feeReceipts?.length || (payload.p_tour!==feeReceipts[0].tour &&
                  !(multi && method==="assistant_tour_funding" && payload.p_tour===feeReceipts[1].tour))) throw Error("unexpected expense scope");
              } else if (archivedOwner && method==="get_tour_revenue_buy_close_v1") {
                if (!feeReceipts?.length || payload.p_tournament_id!==feeReceipts[0].tour) throw Error("unexpected tour scope");
              } else if (!["assistant_support_version","assistant_sla_queue",...(approvals?["assistant_approval_inbox"]:[]),...(archivedOwner?["assistant_work_report","assistant_day_base_pay","assistant_bot_fees","assistant_inbox","cashier_club_ids","assistant_owner_period","list_owner_daily_digest_clubs","get_latest_owner_daily_digest_artifact","assistant_owner_digest_v2","assistant_owner_payout_sources","assistant_owner_payroll_sources","assistant_owner_operating_sources","assistant_effort_receipt"]:[])].includes(method)) throw Error("unexpected RPC");
              const actor = denied ? "91000000-0000-4000-8000-000000000003" : "91000000-0000-4000-8000-000000000001";
              const result = await fetch("http://127.0.0.1:56484/rpc/"+method,{
                method:"POST",redirect:"error",body:JSON.stringify(payload),
                headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated",actor)},
              });
              return {status:result.status, data:result.status===204 ? null : await result.json()};
            },
          });
          if(corrections){
            if(correctionRows()!=="5|4|4" || deliveries()!==beforeDelivery)throw Error("correction history or delivery drift");
            console.log("PASS five report versions, four correction requests, unchanged delivery history");
          }
          if (approvals && sql(`SELECT count(*) FROM public.assistant_agenda_publications p
            JOIN public.assistant_agenda_reviews r ON r.proposal=p.proposal AND r.reviewer=p.publisher AND r.decision='approve'
            JOIN public.assistant_agenda_versions v ON v.id=p.proposal AND v.actor<>r.reviewer AND v.revision=1
            JOIN public.tournaments t ON t.id=(p.receipt#>>'{tournaments,0,tournament_id}')::uuid
              AND t.club_id=v.club_id AND t.name='TEST event'
            WHERE v.club_id='92000000-0000-4000-8000-000000000001'`).trim()!=="1") throw Error("missing Owner agenda publication");
          if (approvals && sql(`SELECT count(*) FROM public.assistant_shift_publications p
            JOIN public.assistant_shift_reviews v ON v.proposal_id=p.proposal_id AND v.reviewer=p.publisher AND v.decision='approved'
            JOIN public.assistant_shift_proposals s ON s.id=v.proposal_id AND s.actor<>v.reviewer AND s.revision=1
            JOIN public.dealer_schedule_runs r ON r.id=p.run_id AND r.club_id=s.club_id AND r.work_date=s.work_date
              AND r.generated_by=p.publisher AND r.status='published'
            JOIN public.dealer_shift_assignments a ON a.run_id=r.id AND a.club_id=s.club_id AND a.work_date=s.work_date
              AND a.dealer_id=(s.roster#>>'{0,id}')::uuid AND a.status='published'
              AND a.scheduled_start_at=(s.roster#>>'{0,starts}')::timestamptz AND a.scheduled_end_at=(s.roster#>>'{0,ends}')::timestamptz
            JOIN public.dealer_shift_events e ON e.assignment_id=a.id AND e.club_id=s.club_id
              AND e.dealer_id=a.dealer_id AND e.event_type='shift_published'
            WHERE s.club_id='92000000-0000-4000-8000-000000000001'`).trim()!=="1") throw Error("missing or duplicate Owner shift");
          if (approvals && sql(`SELECT count(*) FROM public.marketing_posts m JOIN public.assistant_campaign_reviews r
            ON r.post_id=m.id AND r.club_id=m.club_id AND r.approved_at=m.approved_at AND r.reviewer=m.approved_by
            WHERE m.club_id='92000000-0000-4000-8000-000000000001' AND m.status='scheduled'
              AND m.created_by<>r.reviewer AND m.scheduled_at=r.send_at AND r.snapshot#>>'{targets,telegram}'='TEST_B'
              AND ((m.body='TEST draft' AND NOT EXISTS(SELECT FROM public.assistant_private_batches WHERE post_id=m.id))
                OR (m.body='TEST private B' AND EXISTS(SELECT FROM public.assistant_private_batches b
                  JOIN public.assistant_private_recipients x ON x.batch=b.id AND x.state='queued' AND x.attempt IS NULL
                  WHERE b.review=r.id AND b.club_id=m.club_id AND b.owner_id=r.reviewer AND b.approved_at IS NOT NULL)))`).trim()!=="2")
            throw Error("wrong scheduled channel or pending private batch");
          if (retry && queued().length!==1) throw Error("missing or duplicate browser reply");
        }
        if(phase==="offer" && sql("SELECT count(*) FROM public.assistant_support_cases WHERE bot_id IN (721,722)").trim()!=="0")
          throw Error("case opened before consent");
        if(phase==="decision") console.log(sql(String.raw`\i tests/assistant/quality-inbox.pg17.sql`));
        if(phase==="staff") console.log(sql(String.raw`\i tests/assistant/quality-staff.pg17.sql`));
        if(phase==="customer") console.log(sql(String.raw`\i tests/assistant/topic-digest.pg17.sql`));
      }
      if(topicSwitch==="quality") return;
      if(process.env.VINPOKER_NATIVE_BROWSER==="1"){
        const intake=JSON.parse(sql("SELECT report FROM public.assistant_owner_support_days WHERE report ? 'intakeUsage' AND revision=1"));
        if(!/^\d{4}-\d\d-\d\d$/.test(intake.day))throw Error("missing intake day");
        sql(`SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
          SET ROLE authenticated;
          SELECT public.assistant_correct_support_day('92000000-0000-4000-8000-000000000002',
            '${intake.day}',1,gen_random_uuid(),'late_event');`);
        const {tourBrowserTest}=await import("./tour-browser.mjs");
        await tourBrowserTest({root,sql,intake,owner:sign("authenticated","91000000-0000-4000-8000-000000000001"),
          other:sign("authenticated","91000000-0000-4000-8000-000000000002")});
      }
      return;
    }
    if(privateCampaign){
      const batch = sql("SELECT id FROM public.assistant_private_batches WHERE bot=411").trim();
      if(!/^[a-f0-9-]{36}$/.test(batch)) throw Error("expected one private campaign");
      for(const mode of ["send","restart"]){
        const result=runWebhook(batch,mode);
        if(result.status!==0) throw Error((result.stderr||"private dispatch failed").replaceAll(token,"[hidden]").replaceAll(player,"[hidden]"));
        const states=sql(`SELECT l.chat,r.state,r.authorized_at IS NOT NULL,r.finished_at IS NOT NULL,
            coalesce(r.message_id,0),r.attempt IS NOT NULL
          FROM public.assistant_private_recipients r JOIN public.assistant_links l ON l.id=r.binding
          WHERE r.batch='${batch}' ORDER BY l.chat`).trim().split(/\r?\n/);
        if(states.join()!=="81|suppressed|f|t|0|t,82|accepted|t|t|701|t,83|unknown|t|t|0|t,84|failed|t|t|0|t,85|sending|t|f|0|t,86|suppressed|f|t|0|t") throw Error("private campaign receipt mismatch");
      }
      if(sql(`SELECT count(*) FROM public.assistant_private_recipients r
        JOIN public.assistant_links l ON l.id=r.binding
        JOIN public.assistant_marketing_choices c ON c.binding=l.id
        WHERE r.batch='${batch}' AND l.chat=86 AND l.revoked_at IS NOT NULL
          AND c.revision=r.revision AND c.enabled AND r.state='suppressed'
          AND r.authorized_at IS NULL AND r.message_id IS NULL`).trim()!=="1") throw Error("unlink outcome");
      const history=sql(`SELECT string_agg(c.revision::text || ':' || c.enabled::text,',' ORDER BY c.revision)
        FROM public.assistant_private_recipients r JOIN public.assistant_marketing_choices c ON c.binding=r.binding
        WHERE r.batch='${batch}' AND r.binding='93000000-0000-4000-8000-000000000001'
          AND r.revision=1 AND r.state='suppressed' AND r.authorized_at IS NULL`).trim();
      if(history!=="1:true,2:false,3:true") throw Error("consent history or original audience changed");
      sql(String.raw`\i tests/assistant/private-day.pg17.sql`);
      console.log("PASS unlink after claim blocks opted-in recipient before authorization, no delivery after restart");
      console.log("PASS withdrawal after claim, stale opt-in rejected, consent revision 3 cannot revive revision 1 after restart");
      console.log("PASS suppressed peer excluded, one accepted account and one direct response in Owner day");
      console.log("PASS opt-out, accepted, provider timeout, refusal, lost authorization response and no resend after restart");
      return;
    }
    if(cost){
      const day=sql("SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')-interval '6 hours')::date").trim();
      const result=runWebhook(day);
      if(result.status!==0) throw Error((result.stderr||"cost fixture failed").replaceAll(token,"[hidden]").replaceAll(player,"[hidden]"));
      if(sql("SELECT count(*),count(*) FILTER(WHERE actual=0),count(*) FILTER(WHERE actual=10),sum(actual),sum(reserved) FILTER(WHERE actual IS NULL) FROM public.assistant_model_calls").trim()!=="5|1|3|30|70")
        throw Error("unexpected cost ledger");
      if(cost==="browser"){
        const {tourBrowserTest}=await import("./tour-browser.mjs");
        await tourBrowserTest({sql,root,meterDay:day,owner:player,
          other:sign("authenticated","91000000-0000-4000-8000-000000000002")});
      }
      console.log("PASS concurrent model reservations, replay, four shutdown stages, unknown usage and owner evidence via PostgREST");
      return;
    }
    if(tripHelp){
      function check(...args){
        const r=runWebhook(tripHelp,...args);
        if(r.status!==0) throw Error((r.stderr||"handoff failed").replaceAll(token,"[hidden]").replaceAll(player,"[hidden]"));
      }
      check();
      if(sql("SELECT count(*) FROM public.assistant_journey_keeps k JOIN public.assistant_journeys j ON j.id=k.journey WHERE j.request_id=99 AND j.result->>'status'='PARTIALLY_CONFIRMED' AND k.offer='112:2110'").trim()!=="1") throw Error("keep receipt");
      const ticket=sql("SELECT id FROM public.assistant_support_cases WHERE bot_id=112").trim();
      if(!/^[a-f0-9-]{36}$/.test(ticket)) throw Error("expected one ticket");
      const orders=sql("SELECT value->>'id' FROM public.assistant_journeys, lateral jsonb_array_elements(result->'orders') WHERE request_id=99 ORDER BY value->>'kind'").trim().split(/\r?\n/);
      check(ticket,...orders);
      console.log("PASS partial journey consent, double-click, staff inbox and reply after restart");
      return;
    }
    if(food){
      const check=(...args)=>{
        const result=runWebhook(...args);
        if(result.status!==0) throw Error((result.stderr||"food fixture failed").replaceAll(token,"[hidden]"));
        if (args[0] === "--ticket" && ["partial","waiting","moved","refunded","cancelled","hold","cleared"].includes(args[2])) {
          const proof = "PASS receipt " + args[2] + " vi en zh-CN ja ko th";
          if (result.stdout.trim() !== proof) throw Error("missing multilingual receipt evidence");
          console.log(proof);
        }
        if (args[0] === "--ticket" && args[4]) console.log("PASS bundle matches ticket", args[2]);
        return result.stdout.trim();
      };
      if (mealFlow) {
        const { mealChecks } = await import("./meal-checks.mjs");
        await mealChecks({sql,check,ref:food,sign});
        return;
      }
      if (ticketMode === "scope") {
        const { ticketScope } = await import("./ticket-scope.mjs");
        await ticketScope(sql,check,food,sign);
        return;
      }
      if (ticketMode) {
        const web = process.env.VINPOKER_NATIVE_BROWSER === "1"
          ? (await import("./ticket-web.mjs")).webReceipt(sql) : null;
        const ticket = (state, n) => check("--ticket", food, state, String(n));
        sql(String.raw`\i tests/assistant/ticket-partial.pg17.sql`);
        if (ticketMode === true) {
          check("--ticket", "VINREGWAIT0001", "trip-unpaid", "897");
          console.log("PASS T181 ticket webhook unverified");
        }
        sql(String.raw`\i tests/assistant/ticket-first-payment.pg17.sql`);
        await web?.("VINREGWAIT0001", "partial", 400000, 600000);
        const pause = ticketMode === "service" ? ["", "paused"] : [];
        if (ticketMode === "service") {
          sql(`SET ROLE service_role;
            SELECT public.assistant_queue_reply('92000000-0000-4000-8000-000000000001',
              '111:887',83,'vi','[]'::jsonb,true) FROM generate_series(1,2);`);
        }
        check("--ticket", "VINREGWAIT0001", "partial", "898", ...pause);
        if (ticketMode === true) console.log("PASS T182 ticket webhook partial");
        sql(`INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
          direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
          SELECT club_id,tournament_id,registration_id,shift_id,'in','cash','buyin',600000,600000,actor_id,'ticket-balance'
          FROM public.cashier_buyin_movements WHERE idempotency_key='ticket-partial'`);
        check("--ticket", "VINREGWAIT0001", "waiting", "899", ...pause);
        if (ticketMode === "service") {
          const paymentReceipts = () => sql(`SELECT jsonb_agg(r.id ORDER BY r.update_id)
            FROM public.assistant_lookup_receipts r JOIN public.assistant_links l
              ON l.id=r.binding AND l.bot=r.bot AND l.club_id=r.club_id
            WHERE r.club_id='92000000-0000-4000-8000-000000000001' AND r.bot=111 AND l.chat=81
              AND r.kind='ticket' AND r.update_id BETWEEN 12100 AND 12111 AND r.message_id=5000+r.update_id
            HAVING count(DISTINCT r.update_id)=12 AND count(DISTINCT r.binding)=1`).trim();
          const receipts = paymentReceipts();
          if (!receipts) throw Error("missing paid waiting receipts");
          check("--ticket", "VINREGWAIT0001", "waiting", "899", ...pause);
          if (paymentReceipts() !== receipts) throw Error("paid waiting receipts changed on replay");
          console.log("PASS payment waiting 1,000,000 VND direct and reply vi en zh-CN ja ko th, 12 stable receipts");
        }
        if (ticketMode === true) console.log("PASS T184 ticket webhook waiting");
        await web?.("VINREGWAIT0001", "paid_waiting_seat", 1000000, 0);
        if (ticketMode === "service") {
          const ref = "VINREGWAIT0001";
          sql(String.raw`\i tests/assistant/service-seat.pg17.sql`);
          const oldTicket = check("--ticket", ref, "service", "901", ...pause);
          const { quote, replay, meal } = JSON.parse(check(ref, "--capture-food"));
          const repeatMeal = state => check("--meal-repeat", JSON.stringify(meal), state);
          if (!/^[a-f0-9-]{36}$/.test(quote)) throw Error("service quote");
          const kitchen = () => sql(`
            SELECT set_config('request.jwt.claim.sub',owner_id::text,false) FROM public.clubs
              WHERE id='92000000-0000-4000-8000-000000000001';
            SELECT o.club_id, o.id AS oid
            FROM public.fnb_orders o JOIN public.assistant_fnb_quotes q ON q.order_id=o.id
            JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=o.club_id
            WHERE r.reference_code='VINREGWAIT0001' AND q.id='${quote}' AND o.guest_seat=4
              AND o.subtotal_vnd=40000 AND (SELECT count(*) FROM public.fnb_orders)=1
              AND (SELECT sum(qty) FROM public.fnb_order_items WHERE order_id=o.id)=2 \\gset
            SET ROLE authenticated;
            SELECT public.assistant_kitchen_review(:'club_id',ARRAY[:'oid'::uuid])->>:'oid';`).trim().split(/\s+/).at(-1);
          sql("UPDATE public.fnb_orders SET status='paid' WHERE client_request_id='assistant:" + quote + "'");
          const foodEvidence = () => sql(`SELECT to_jsonb(o),to_jsonb(q),
            (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.menu_item_id) FROM public.fnb_order_items i WHERE i.order_id=o.id)
            FROM public.fnb_orders o JOIN public.assistant_fnb_quotes q ON q.order_id=o.id
            WHERE q.id='${quote}' AND o.status='paid'`).trim();
          const original = foodEvidence();
          check("--replay-food", JSON.stringify(replay), "current", "907");
          if (!original || original !== foodEvidence() || kitchen() !== "current") throw Error("kitchen before move");
          sql(String.raw`\i tests/assistant/service-move.pg17.sql`);
          const queued = (condition) => sql(`SELECT count(*) FROM public.assistant_replies
            WHERE event_key='111:887' AND chat_id=83 AND club_id='92000000-0000-4000-8000-000000000001'
            AND ${condition}`).trim();
          if (queued("state='queued' AND attempt IS NULL AND claimed_at IS NULL") !== "1") {
            throw Error("paused work claimed early");
          }
          check("--ticket", ref, "service-moved", "902", "", "resumed");
          if (queued("state='accepted' AND attempt IS NOT NULL AND message_id=887 AND finished_at IS NOT NULL") !== "1") {
            throw Error("missing resumed receipt");
          }
          console.log("PASS duplicate queued request stayed unclaimed, one protected reply on resume, next poll empty");
          console.log("PASS four paused queues through split payment, seat 4 and resumed support queues at seat 6");
          check("--service-status", quote, "moved", "903");
          check("--replay-food", JSON.stringify(replay), "moved", "908");
          if (original !== foodEvidence() || kitchen() !== "review") throw Error("kitchen after move");
          console.log("PASS duplicate lost responses recovered, paid replay before and after move, no changed order, quote or lines");
          const pending = check(ref, "--pending-food");
          const pendingId = JSON.parse(pending).callback_query.data.split(":")[1];
          if (pendingId === quote || !/^[a-f0-9-]{36}$/.test(pendingId)) throw Error("distinct quote");
          const oldBill = check("--bill-before-unlink", ref, quote);
          check("--bill-linked",oldBill);
          check("--ticket-repeat", oldTicket, "moved");
          const snapshot = revision => sql("SET fixture.service_revision='"+revision+"';\n\\i tests/assistant/service-owner.pg17.sql");
          repeatMeal("moved");
          snapshot(1);
          repeatMeal("moved");
          check("--bill-linked",oldBill);
          check("--ticket-repeat", oldTicket, "moved");
          const unlinked = sql(`SELECT set_config('request.jwt.claim.sub',actor::text,false),club_id,id
            FROM public.assistant_links WHERE bot=111 AND chat=81 AND revoked_at IS NULL \\gset
            SET ROLE authenticated;
            SELECT public.assistant_unlink(:'club_id',:'id');`).trim();
          if (unlinked !== "t") throw Error("unlink failed");
          check("--ticket", ref, "revoked", "904");
          check("--service-status", quote, "revoked", "905");
          check("--bill-after-unlink", oldBill);
          check("--ticket-repeat", oldTicket, "unlinked");
          repeatMeal("unlinked");
          console.log("PASS old meal after restart, paid order with location review, delivery and payment replies, replay and unlink");
          console.log("PASS seat 4 protected message after restart, seat 6 and split payment, reply, replay and unlink");
          console.log("PASS pre-unlink ticket and food buttons and typed replies refused after unlink");
          check("--stale-confirm", pending);
          if (sql(`SELECT count(*) FROM public.assistant_fnb_quotes WHERE id='${pendingId}' AND order_id IS NULL AND expires_at>now()`).trim() !== "1") throw Error("stale quote committed or expired");
          if (kitchen() !== "review" || original !== foodEvidence()) throw Error("lost kitchen review");
          snapshot(2);
          console.log("PASS service Owner snapshots before and after replay and unlink, one account, 45 ticket and 7 food receipts");
          console.log("PASS same ticket partial to paid waiting, seat, duplicate food confirmation, move, kitchen review and unlink");
          return;
        }
        await web?.(food, "confirmed", 1000000, null);
        check("--ticket", "REENTRY-12345678", "cancelled", "912");
        ticket("original", 901);
        console.log("PASS T185 ticket webhook original");
        const { ticketDrift } = await import("./ticket-drift.mjs");
        ticketDrift(sql,ticket);
        sql(String.raw`\i tests/assistant/ticket-move.pg17.sql`);
        ticket("review", 902);
        sql(String.raw`\i tests/assistant/ticket-proof.pg17.sql`);
        const prior = active => sql(`UPDATE public.tournament_seats SET is_active=${active}
          WHERE id=(SELECT seat_id FROM public.seat_draw_receipts WHERE receipt_code='TEST-SEAT')`);
        prior(true);
        ticket("review", 903);
        prior(false);
        ticket("moved", 904);
        sql(`INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
          direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
          SELECT m.club_id,m.tournament_id,m.registration_id,m.shift_id,'in','cash','buyin',1,1,m.actor_id,'ticket-excess'
          FROM public.cashier_buyin_movements m JOIN public.tournament_registrations r ON r.id=m.registration_id
          WHERE r.status='confirmed' AND m.club_id='92000000-0000-4000-8000-000000000001' LIMIT 1`);
        await web?.(food, "unverified", 1000001, null, true);
        ticket("excess-current", 905);
        sql("UPDATE public.table_sessions SET closed_at=now() WHERE closed_at IS NULL");
        ticket("excess", 907);
        ticket("other", 908);
        const refundStep = stage => sql("SET fixture.refund_step='" + stage +
          "';\n" + String.raw`\i tests/assistant/ticket-refund.pg17.sql`);
        refundStep("request");
        await web?.("VINREGWAIT0001", "unverified", 1000000, null, true);
        check("--ticket", "VINREGWAIT0001", "hold", "909");
        refundStep("clear");
        await web?.("VINREGWAIT0001", "unverified", 1000000, null, true);
        check("--ticket", "VINREGWAIT0001", "cleared", "911");
        refundStep("pay");
        await web?.("VINREGWAIT0001", "refunded", 1000000, null);
        check("--ticket", "VINREGWAIT0001", "refunded", "910");
        if (ticketMode === true) console.log("PASS T183 ticket webhook refunded");
        console.log("PASS protected Telegram ticket: partial, paid waiting, original seat, missing proof, dual active, moved seat, closed session, excess collection, unrelated chat, refund states");
        return;
      }
      if(trip){
        if(trip==="switch"){
          const callback=check("--trip","registration-preview");
          const quote=JSON.parse(callback).callback_query.data.split(":")[1];
          if(!/^[a-f0-9-]{36}$/.test(quote)) throw Error("missing registration preview");
          const rotate=(back)=>{
            const status=sql(`SELECT set_config('request.jwt.claim.sub',l.actor::text,false),l.club_id,l.id,
              ${back ? "original.actor" : "c.owner_id"} AS next_actor
              FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
              JOIN public.assistant_registration_quotes q ON q.id='${quote}'
              JOIN public.assistant_links original ON original.id=q.binding
              WHERE l.bot=111 AND l.chat=81 AND l.revoked_at IS NULL
              AND l.actor<>${back ? "original.actor" : "c.owner_id"} \\gset
              SET ROLE authenticated;
              SELECT public.assistant_unlink(:'club_id',:'id') AS removed \\gset
              SELECT set_config('request.jwt.claim.sub',:'next_actor',false) AS switched \\gset
              SELECT public.assistant_link_start(:'club_id') AS challenge \\gset
              RESET ROLE;
              SET ROLE service_role;
              SELECT public.assistant_pair(:'club_id',111,81,:'challenge') AS proof \\gset
              RESET ROLE;
              SET ROLE authenticated;
              SELECT :'removed'::boolean AND public.assistant_link_confirm(:'club_id',:'proof') IS NOT NULL;`).trim();
            if(status!=="t") throw Error("binding rotation failed");
          };
          for(const back of [false,true]){
            rotate(back);
            check("--trip","stale-registration",callback,back?"992":"991");
            if(sql(`SELECT q.registration_id IS NULL AND q.expires_at>now()
              AND NOT EXISTS(SELECT FROM public.tournament_registrations r WHERE r.tournament_id=q.tournament_id)
              FROM public.assistant_registration_quotes q WHERE q.id='${quote}'`).trim()!=="t"){
              throw Error("old preview committed or expired during account rotation");
            }
          }
          // Telegram records whole seconds. Start a new message after the binding instant.
          sql("SELECT pg_sleep(1)");
          const fresh=check("--trip","fresh-registration");
          if(!/^[a-f0-9-]{36}$/.test(fresh) || fresh===quote) throw Error("missing fresh quote");
          check("--trip","stale-registration",callback,"1004");
          if(sql(`SELECT count(*) FROM public.assistant_registration_quotes q
            JOIN public.assistant_links l ON l.id=q.binding AND l.revoked_at IS NULL
            JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.player_id=l.actor
            JOIN public.assistant_registration_quotes old ON old.id='${quote}' AND old.registration_id IS NULL
            JOIN public.assistant_links original ON original.id=old.binding AND original.actor=l.actor
            WHERE q.id='${fresh}' AND q.binding<>old.binding AND q.tournament_id=old.tournament_id
            AND r.tournament_id=q.tournament_id AND r.club_id=l.club_id AND r.status='pending'
            AND (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id=q.tournament_id)=1`).trim()!=="1"){
            throw Error("registration mismatch after relink");
          }
          console.log("PASS old preview denied after switch and return, only fresh binding registered");
          return;
        }
        const id=check("--trip",trip==="loss"?"preview":"full");
        if(!/^[a-f0-9-]{36}$/.test(id)) throw Error("missing journey");
        const receipt=()=>sql(`SELECT result FROM public.assistant_bundles WHERE journey='${id}'`).trim();
        if(trip==="loss"){
          if(sql("SELECT sum(reserved) FROM public.assistant_inventory").trim()!=="0") throw Error("preview reserved");
          sql("UPDATE public.assistant_inventory SET capacity=0 WHERE kind='ride'");
          const doubleLoss=process.env.VINPOKER_TEST_SHORTCUTS==="bundle-read";
          const tap=check("--confirm-trip",id,doubleLoss?"double":"single");
          if(sql("SELECT count(*) FROM public.assistant_lookup_receipts WHERE bot=111 AND update_id BETWEEN 851 AND 853").trim()!=="0")
            throw Error("automatic bundle recovery counted as customer lookup");
          if(!doubleLoss) console.log("PASS automatic partial receipt after response loss, one write, no extra lookup KPI");
          const original=receipt(), partial=JSON.parse(original);
          if(partial.status!=="PARTIALLY_CONFIRMED" || partial.registration.status!=="pending" ||
             partial.services.confirmed_total!==1000 || partial.services.orders.length!==2 ||
             !partial.services.orders.some(o=>o.kind==="ride" && o.status==="NEEDS_REVIEW" && o.reason==="SOLD_OUT")) throw Error("ride loss");
          if(doubleLoss){
            const read=phase=>check("--read-bundle",id,tap,phase,partial.registration.reference,...partial.services.orders.map(o=>o.id));
            const events=()=>sql(`SELECT r.id,r.message_id FROM public.assistant_lookup_receipts r
              JOIN public.assistant_journeys j ON j.binding=r.binding AND j.id='${id}'
              WHERE r.bot=111 AND r.kind='journey' AND r.update_id=854`).trim();
            if(events()) throw Error("unexpected prior receipt");
            read("first");
            const recorded=events();
            if(!/^[a-f0-9-]{36}\|754$/.test(recorded)) throw Error("missing customer lookup");
            read("retry");
            if(events()!==recorded || receipt()!==original) throw Error("replay changed partial receipt");
            console.log("PASS partial bundle double loss, exact order IDs after restart, one read-only lookup receipt");
          }
          sql(`INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
            SELECT club_id,gen_random_uuid(),'ride','Later TEST',now()+interval '25 hours',1,95
            FROM public.assistant_inventory WHERE kind='ride'`);
          const {ride,warning}=JSON.parse(check("--replace-ride"));
          if(!/^[a-f0-9-]{36}$/.test(ride) || ride===id) throw Error("replacement ID");
          const fresh=JSON.parse(sql(`SELECT result FROM public.assistant_journeys WHERE id='${ride}'`));
          if(fresh.status!=="CONFIRMED" || fresh.orders.length!==1 || fresh.orders[0].kind!=="ride" ||
             fresh.confirmed_total!==95) throw Error("replacement contents");
          const recoveryEvents=()=>sql(`SELECT r.id,r.update_id,r.message_id,j.id FROM public.assistant_lookup_receipts r
            LEFT JOIN public.assistant_journeys j ON j.binding=r.binding AND j.id='${ride}'
            WHERE r.bot=111 AND r.update_id BETWEEN 951 AND 978 ORDER BY r.update_id`).trim();
          if(recoveryEvents()) throw Error("automatic ride lookup counted");
          const readRide = retry=>check("--recover-ride",ride,fresh.orders[0].id,JSON.stringify(warning),retry);
          readRide("first");
          const acceptedRide=recoveryEvents();
          if(!/^[a-f0-9-]{36}$/.test(acceptedRide.split("|")[0]) || acceptedRide.split("|").slice(1).join("|")!=="978|778|"+ride)
            throw Error("missing ride lookup source");
          readRide("retry");
          if(recoveryEvents()!==acceptedRide) throw Error("ride replay changed receipt");
          console.log("PASS replacement ride lost manual lookup, private retry after restart without duplicate order or lookup");
          console.log("PASS replacement ride double loss, read-only button after restart and one original lookup receipt");
          check("--recover-trip",id,partial.registration.reference,...partial.services.orders.map(o=>o.id));
          const recoverBoth=()=>check("--recent-loss",id,ride,fresh.orders[0].id,partial.registration.reference,
            ...["room","ride"].map(kind=>partial.services.orders.find(o=>o.kind===kind).id));
          const evidence=()=>sql(`SELECT r.update_id,r.id,r.message_id FROM public.assistant_lookup_receipts r
            JOIN public.assistant_journeys j ON j.binding=r.binding AND j.id='${id}'
            JOIN public.assistant_journeys replacement ON replacement.binding=r.binding AND replacement.id='${ride}'
            JOIN public.assistant_links l ON l.id=r.binding AND l.club_id=r.club_id AND l.chat=81 AND l.bot=r.bot
            WHERE r.bot=111 AND r.kind='journey' AND r.update_id BETWEEN 1601 AND 1603 ORDER BY r.update_id`).trim();
          if(evidence()) throw Error("recent lookup collision");
          recoverBoth();
          const accepted=evidence();
          recoverBoth();
          const updates=accepted.split(/\r?\n/).map(line=>line.split("|")[0]);
          if(updates.join()!=="1601,1602,1603") throw Error("unexpected recent lookup updates "+updates.join());
          if(evidence()!==accepted ||
            JSON.stringify(JSON.parse(sql(`SELECT result FROM public.assistant_journeys WHERE id='${ride}'`)))!==JSON.stringify(fresh)){
            throw Error("replacement receipt or lookup count changed");
          }
          console.log("PASS recent partial bundle and standalone replacement after restart, three stable lookup receipts");
          if(receipt()!==original || sql(`SELECT count(*),(SELECT sum(reserved) FROM public.assistant_inventory),
            (SELECT sum(reserved) FROM public.assistant_inventory WHERE kind='room')
            FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
            WHERE t.name='Main TEST'`).trim()!=="1|3|2") throw Error("replacement changed bundle");
          console.log("PASS webhook partial trip, ride-only replacement, both receipts recovered after restart");
          return;
        }
        const before=receipt();
        const result=JSON.parse(before);
        if(result.status!=="CONFIRMED" || result.registration.status!=="pending" ||
          result.services.confirmed_total!==1080 || result.services.orders.length!==2) throw Error("partial trip");
        check("--recover-trip",id,result.registration.reference,...result.services.orders.map(o=>o.id));
        if(receipt()!==before || sql(`SELECT count(*),(SELECT sum(reserved) FROM public.assistant_inventory)
          FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
          WHERE t.name='Main TEST'`).trim()!=="1|3") throw Error("duplicated trip");
        const ref=result.registration.reference;
        if(!/^VINREG[A-Z0-9]{8}$/.test(ref)) throw Error("invalid registration reference");
        check("--ticket",ref,"trip-unpaid","1100",id);
        for(const amount of [400000,700000]){
          sql(`DO $$
          DECLARE rid uuid; cashier uuid; req uuid:=gen_random_uuid(); payment jsonb;
          BEGIN
            SELECT r.id,c.owner_id INTO STRICT rid,cashier FROM public.tournament_registrations r
              JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=r.club_id
              JOIN public.clubs c ON c.id=r.club_id
              JOIN public.assistant_links l ON l.actor=r.player_id AND l.club_id=r.club_id
              WHERE t.name='Main TEST' AND r.reference_code='${ref}' AND r.total_pay=1100000
                AND l.chat=81 AND l.bot=111 AND l.revoked_at IS NULL;
            PERFORM set_config('request.jwt.claim.role','authenticated',true);
            PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
            payment:=public.cashier_record_cash_buyin_v1(rid,${amount},req);
            IF ${amount===400000?"payment->>'payment_state' IS DISTINCT FROM 'partial'":"payment->>'seating_state' IS DISTINCT FROM 'waiting'"}
              THEN RAISE EXCEPTION 'unexpected installment %',payment; END IF;
            payment:=public.cashier_record_cash_buyin_v1(rid,${amount},req);
            IF payment->>'already_recorded' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'retry failed'; END IF;
          END $$;`);
          check("--ticket",ref,...(amount===400000?["trip-partial","1101"]:["waiting","1102"]),id);
        }
        // Replay both updates in a fresh process. Only the first delivery of each counts.
        const recentEvidence=()=>sql(`SELECT id,update_id,binding,message_id FROM public.assistant_lookup_receipts
          WHERE bot=111 AND update_id IN (1501,1502) ORDER BY update_id`).trim();
        if(recentEvidence()) throw Error("recent fixture update collision");
        const recoverRecent=()=>check("--recent-trip",id,ref,...result.services.orders.map(o=>o.id));
        recoverRecent();
        const accepted=recentEvidence();
        recoverRecent();
        if(accepted.split(/\r?\n/).length!==2 || recentEvidence()!==accepted || receipt()!==before)
          throw Error("recent bundle replay changed receipt or metrics");
        console.log("PASS recent bundle command and replay after restart, two accepted lookup receipts");
        const ownerTrip=(file)=>"SET fixture.trip_reference='"+ref+"';\n\\i tests/assistant/"+file+".pg17.sql";
        sql(ownerTrip("trip-owner-waiting"));
        check("--trip-owner","lost",ref);
        check("--trip-owner","restart",ref);
        const receipts=()=>sql(`SELECT revision,state,coalesce(message_id,0),finished_at IS NOT NULL
          FROM public.assistant_owner_deliveries ORDER BY revision`).trim().split(/\r?\n/).join(",");
        if(receipts()!=="1|unknown|0|t") throw Error("ambiguous owner receipt");
        sql(`SET fixture.service_reference='${ref}';\n\\i tests/assistant/service-seat.pg17.sql`);
        check("--ticket",ref,"service","1103",id);
        // Same paid registration as the room and ride. The kitchen order is after revision one's cutoff.
        const {quote,replay}=JSON.parse(check(ref,"--capture-food"));
        if(!/^[a-f0-9-]{36}$/.test(quote)) throw Error("trip meal quote");
        sql(`UPDATE public.fnb_orders SET status='paid',paid_at=clock_timestamp()
          WHERE client_request_id='assistant:${quote}' AND status='pending'`);
        const mealProof=()=>sql(`SELECT to_jsonb(o),to_jsonb(q),
          (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.menu_item_id) FROM public.fnb_order_items i WHERE i.order_id=o.id)
          FROM public.fnb_orders o JOIN public.assistant_fnb_quotes q ON q.order_id=o.id
          JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.club_id=o.club_id
          JOIN public.assistant_journeys j ON j.binding=q.binding AND j.id='${id}'
          WHERE r.reference_code='${ref}' AND q.id='${quote}' AND o.guest_seat=4 AND o.status='paid'
            AND o.subtotal_vnd=40000 AND (SELECT count(*) FROM public.fnb_orders)=1
            AND (SELECT sum(qty) FROM public.fnb_order_items WHERE order_id=o.id)=2`).trim();
        const kitchen=()=>sql(`SELECT set_config('request.jwt.claim.sub',owner_id::text,false) FROM public.clubs
            WHERE id='92000000-0000-4000-8000-000000000001';
          SELECT club_id, id AS oid FROM public.fnb_orders WHERE client_request_id='assistant:${quote}' \\gset
          SET ROLE authenticated;
          SELECT public.assistant_kitchen_review(:'club_id',ARRAY[:'oid'::uuid])->>:'oid';`).trim().split(/\s+/).at(-1);
        const originalMeal=mealProof();
        check("--replay-food",JSON.stringify(replay),"current","1601");
        if(!originalMeal || originalMeal!==mealProof() || kitchen()!=="current") throw Error("trip meal before move");
        sql(String.raw`\i tests/assistant/service-move.pg17.sql`);
        check("--ticket",ref,"service-moved","1104",id);
        check("--replay-food",JSON.stringify(replay),"moved","1602");
        check("--service-status",quote,"moved","1603");
        if(originalMeal!==mealProof() || kitchen()!=="review") throw Error("trip meal after move");
        console.log("PASS same trip registration and binding, one paid meal after two lost replies, seat 4 to 6, kitchen current to review");
        check("--ticket",ref,"other","1105");
        check("--recover-trip",id,ref,...result.services.orders.map(o=>o.id),"--ask-seat");
        if(receipt()!==before || sql(`SELECT count(*),sum(m.amount)::bigint,sum(m.applied_amount)::bigint,
          (SELECT sum(reserved) FROM public.assistant_inventory)
          FROM public.cashier_buyin_movements m JOIN public.tournament_registrations r ON r.id=m.registration_id
          WHERE r.reference_code='${ref}'`).trim()!=="2|1100000|1100000|3") throw Error("trip reconciliation");
        sql(ownerTrip("trip-owner"));
        check("--trip-owner","send",ref);
        check("--trip-owner","restart",ref);
        if(receipts()!=="1|unknown|0|t,2|accepted|42|t") throw Error("owner receipt mismatch");
        console.log(sql(ownerTrip("lookup-receipts")));
        console.log("PASS three original bot orders in both Owner deliveries, one later meal in expanded TEST window, four order IDs and two Cashier receipts");
        console.log("PASS protected trip revisions, lost response, correction and no replay after both restarts");
        console.log("PASS Owner trip sources, cutoff and isolation across clubs");
        console.log("PASS webhook registration selection, Cashier installments and retries, protected ticket and move");
        console.log("PASS webhook registration selection, two nights, ride, double confirm and restarted lookup");
        return;
      }
      if (keepBundle) {
        const id=sql("SELECT journey FROM public.assistant_bundles").trim();
        const receipt=()=>sql("SELECT result FROM public.assistant_bundles").trim();
        const before=receipt();
        check("--keep",id);
        check("--kept",id);
        if (before!==receipt() || sql(`SELECT (SELECT count(*) FROM public.assistant_journey_keeps),
          (SELECT count(*) FROM public.fnb_orders),
          (SELECT count(*) FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id WHERE t.name='Next Event'),
          (SELECT sum(reserved) FROM public.assistant_inventory)`).trim()!=="1|1|1|0") throw Error("combined keep conservation");
        sql(String.raw`\i tests/assistant/keep-pending.pg17.sql`);
        const [partial, order]=sql("SELECT j.id,o->>'id' FROM public.assistant_journeys j CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o WHERE request_id=601 AND o->>'kind'='room'").trim().split("|");
        check("--pending-keep",partial,order);
        if(sql(`SELECT x.state, k.journey IS NULL, (SELECT sum(reserved) FROM public.assistant_inventory)
          FROM public.assistant_service_cancellations x LEFT JOIN public.assistant_journey_keeps k USING(journey)
          JOIN public.assistant_journeys j ON j.id=x.journey WHERE j.request_id=601`).trim()!=="REQUESTED|t|1")throw Error("pending choice changed data");
        console.log("PASS pending room hides keep prompt, rejects stale callback, retains inventory");
        console.log("PASS combined keep after ride loss, registration and meal preserved once");
        return;
      }
      const id=check(food);
      if(!/^[a-f0-9-]{36}$/.test(id))throw Error("food quote");
      const row=sql("SELECT q.id, o.subtotal_vnd, o.guest_seat, o.status FROM public.assistant_fnb_quotes q JOIN public.fnb_orders o ON o.id=q.order_id;").trim();
      if(row!==id+"|40000|4|pending")throw Error("receipt mismatch");
      const cancelled=check(food,"--cancel");
      if(sql("SELECT b.journey,b.result->>'status',i.reserved FROM public.assistant_bundles b CROSS JOIN public.assistant_inventory i;").trim()!==cancelled+"|CANCELLED|0") throw Error("cancelled bundle");
      sql("SELECT public.assistant_journey_quote(club_id,111,81,100,floor(extract(epoch FROM statement_timestamp()))::bigint,ARRAY[id]) FROM public.assistant_inventory;");
      const journeyId=check(food,"--bundle");
      if(!/^[a-f0-9-]{36}$/.test(journeyId))throw Error("invalid journey ID");
      if(sql("SELECT b.journey,b.result->>'status',i.reserved FROM public.assistant_bundles b CROSS JOIN public.assistant_inventory i WHERE b.result->>'status'='CONFIRMED';").trim()!==journeyId+"|CONFIRMED|1") throw Error("bundle state");
      const room=sql("SELECT result#>>'{services,orders,0,id}' FROM public.assistant_bundles WHERE result->>'status'='CONFIRMED';").trim();
      check("--request-room",journeyId,room);
      async function cancellation(op,args){
        const r=await fetch("http://127.0.0.1:56484/rpc/assistant_service_cancel_"+op,{
          method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
          body:JSON.stringify({p_club:"92000000-0000-4000-8000-000000000001",...args}),redirect:"error"
        });
        if(!r.ok)throw Error("owner cancellation "+r.status);
        return r.json();
      }
      const requests=await cancellation("queue",{});
      if(requests.length!==1||requests[0].id!==room||requests[0].journey!==journeyId)throw Error("queue mismatch");
      if(await cancellation("decide",{p_order:room,p_approve:true,p_clearance_ref:"TEST-543"})!=="CANCELLED")throw Error("decision");
      check("--review-room",journeyId,room);
      if(sql("SELECT reserved FROM public.assistant_inventory;").trim()!=="0")throw Error("room not released");
      console.log("PASS Telegram cancellation request, owner decision and bundle recovery");
      sql("UPDATE public.table_sessions SET closed_at=now() WHERE closed_at IS NULL;");
      check("--closed",id);
      const meal = sql(`UPDATE public.fnb_orders o SET status='paid'
        FROM public.assistant_bundles b JOIN public.assistant_fnb_quotes q ON q.id=b.food
        WHERE b.journey='${journeyId}' AND q.order_id=o.id AND o.status='pending' RETURNING q.id`).trim();
      if (!/^[a-f0-9-]{36}$/.test(meal)) throw Error("missing bundled meal");
      check("--closed-bundle",journeyId,meal);
      console.log("PASS bundle and food agree on paid order after room cancellation and table closure");
      const safe=sql("SET ROLE service_role; SELECT (r#>>'{result,status}')='CONFIRMED' AND NOT ((r#>'{preview,food}') ?| ARRAY['seatNumber','tableNumber']) FROM public.assistant_bundle_status('92000000-0000-4000-8000-000000000001',111,81,'"+journeyId+"') r;").trim();
      if(safe!=="t")throw Error("closed bundle disclosed old seat");
      if(sql("SELECT count(*) FROM public.fnb_orders;").trim()!=="2")throw Error("duplicate");
      console.log("PASS food quote, concurrent confirmation, private recovery after restart and closed session");
      return;
    }
    if (journey && process.env.VINPOKER_TEST_SHORTCUTS==="compact") {
      const restart = (...args) => {
        const out = runWebhook(...args);
        if (out.status!==0) throw Error((out.stderr || "compact journey failed").replaceAll(token,"[hidden]").slice(-900));
        return JSON.parse(out.stdout);
      };
      const club="92000000-0000-4000-8000-000000000001";
      const id=sql(`INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
        SELECT '${club}',gen_random_uuid(),'ride','TEST LONG '||i||repeat(' shuttle',12),
          now()+i*interval '1 day',1,80000 FROM generate_series(1,16) i;
        SELECT public.assistant_journey_quote('${club}',12,81,5500,floor(extract(epoch FROM now()))::bigint,
          array_agg(id ORDER BY starts_at))->>'id' FROM public.assistant_inventory
          WHERE club_id='${club}' AND label LIKE 'TEST LONG %';`).trim();
      if(!/^[a-f0-9-]{36}$/.test(id)) throw Error("missing long quote");
      const [ok,no]=restart("--compact-quote",id);
      const state=()=>sql(`SELECT jsonb_build_object('result',j.result,'count',
        (SELECT count(*) FROM public.assistant_journeys),'stock',
        (SELECT jsonb_object_agg(id,reserved) FROM public.assistant_inventory WHERE id=ANY(j.slots)))
        FROM public.assistant_journeys j WHERE j.id='${id}'`).trim();
      const before=JSON.parse(state());
      if(before.result || Object.keys(before.stock).length!==16 || Object.values(before.stock).some(Boolean))
        throw Error("early hold");
      sql(`UPDATE public.assistant_inventory SET capacity=0 WHERE club_id='${club}' AND label LIKE 'TEST LONG 16 %'`);
      const text=restart("--compact-tap",JSON.stringify(ok),"5501");
      const frozen=state();
      const {result,count,stock}=JSON.parse(frozen);
      if(count!==before.count || result.status!=="PARTIALLY_CONFIRMED" || result.confirmed_total!==1200000 ||
        result.orders.length!==16 || !text.includes("/journey "+id) || !text.includes("1,200,000 VND") ||
        text.includes("1,280,000 VND") || text.split("80,000 VND").length!==16 ||
        result.orders.filter(o=>o.reason==="SOLD_OUT").length!==1) throw Error("long receipt mismatch");
      for(const o of result.orders) {
        const booked=o.status==="CONFIRMED";
        if(stock[o.slots[0].id]!==Number(booked) || text.split(o.id).length!==2 ||
          !text.split("\n").includes("🚐 "+o.id+(booked?" · 80,000 VND":""))) throw Error("ride or stock mismatch");
      }
      for(const [button,seq] of [[no,"5502"],[ok,"5503"]]) {
        if(restart("--compact-tap",JSON.stringify(button),seq)!==text || state()!==frozen)
          throw Error("changed long receipt on replay");
      }
      const pages=restart("--pages",id);
      if(pages.length!==2 || pages[0].includes("1,200,000 VND") || !pages[1].includes("1,200,000 VND") ||
        result.orders.some(o=>pages.filter(page=>page.includes(o.id)).length!==1) || state()!==frozen)
        throw Error("changed paged lookup");
      const binding=sql(`INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
        VALUES('${club}','91000000-0000-4000-8000-000000000002',12,82,now()-interval '1 minute')
        RETURNING id;`).trim();
      const next=sql(`INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
        SELECT '${club}',gen_random_uuid(),'ride','TEST PAGE '||i,
          now()+i*interval '1 day',1,80000 FROM generate_series(1,9) i;
        SELECT public.assistant_journey_quote('${club}',12,82,5520,floor(extract(epoch FROM now()))::bigint,
          array_agg(id ORDER BY starts_at))->>'id' FROM public.assistant_inventory
          WHERE club_id='${club}' AND label LIKE 'TEST PAGE %';`).trim();
      if(![binding,next].every(v=>/^[a-f0-9-]{36}$/.test(v))) throw Error("missing TEST binding or quote");
      const other=JSON.parse(sql(`SELECT public.assistant_journey_confirm('${club}',12,82,'${next}')`));
      if(other.orders.length!==9 || other.confirmed_total!==720000) throw Error("second booking");
      const saved=state();
      const interrupted=restart("--pages",next,binding);
      if(interrupted.length!==1 || other.orders.slice(0,8).some(o=>!interrupted[0].includes(o.id)) ||
        interrupted[0].includes(other.orders[8].id) || interrupted[0].includes("720,000 VND") ||
        state()!==saved || sql(`SELECT public.assistant_journey_status('${club}',12,82,'${next}') IS NULL
          AND (SELECT revoked_at IS NOT NULL FROM public.assistant_links WHERE id='${binding}')
          AND (SELECT sum(reserved)=9 FROM public.assistant_inventory WHERE club_id='${club}' AND label LIKE 'TEST PAGE %')`).trim()!=="t")
        throw Error("continued after revocation or moved stock");
      console.log("PASS two protected pages for 16 orders, unlink after page one stops order nine, inventory unchanged");
      console.log("PASS compact Telegram receipt 16 rides, 15 confirmed, 1 sold out, 1200000 VND, both retries after restart unchanged");
      return;
    }
    if (journey) {
      const result = runWebhook();
      if (result.status !== 0) throw Error((result.stderr || "journey failed").replaceAll(token, "[hidden]"));
      const record = sql("SELECT j.id, j.result->>'status', j.result->>'confirmed_total', (SELECT sum(reserved) FROM public.assistant_inventory) FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding WHERE l.bot=12 AND j.result->>'status'='CONFIRMED';").trim();
      if (record !== result.stdout.trim() + "|CONFIRMED|1081|6") throw Error("journey reconciliation");
      if(sql("SELECT count(*) FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding WHERE l.bot=12 AND j.result->>'status'='CANCELLED';").trim()!=="1") throw Error("cancel reconciliation");
      if(sql("SELECT count(*) FROM public.assistant_arrivals a JOIN public.assistant_journeys j ON j.id=a.journey JOIN public.assistant_links l ON l.id=j.binding WHERE l.bot=12 AND a.confirmed_at IS NOT NULL AND a.flight='VN123';").trim()!=="1")throw Error("arrival duplicate");
      const [slot,ride,eta]=sql("SELECT slot,ride,extract(epoch FROM eta) FROM public.assistant_arrivals WHERE journey='"+result.stdout.trim()+"' AND confirmed_at IS NOT NULL;").trim().split("|");
      const club="92000000-0000-4000-8000-000000000001";
      const pickupList=()=>fetch("http://127.0.0.1:56484/rpc/assistant_arrival_list",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
        body:JSON.stringify({p_club:club,p_slot:slot}),redirect:"error"
      });
      const response=await pickupList();
      if(!response.ok)throw Error("owner pickup list "+response.status);
      const arrivals=await response.json();
      const match=arrivals.filter(r=>r.ride===ride);
      if(match.length!==1 || match[0].slot!==slot || match[0].club_id!==club ||
         Date.parse(match[0].eta)!==Number(eta)*1000 || match[0].route!=="Airport" ||
         match[0].source!=="player" || match[0].needs_review!==true) throw Error("arrival mismatch");
      const removed=runWebhook("--withdraw",ride);
      if(removed.status!==0)throw Error((removed.stderr||"withdraw failed").replaceAll(token,"[hidden]"));
      const after=await pickupList();
      if(!after.ok||(await after.json()).some(r=>r.ride===ride)||
        sql("SELECT count(*) FROM public.assistant_arrival_withdrawals WHERE ride='"+ride+"';").trim()!=="1")
        throw Error("withdrawal mismatch");
      const restart = (...args) => {
        const out = runWebhook(...args);
        if (out.status !== 0) throw Error((out.stderr || "partial recovery failed").replaceAll(token,"[hidden]"));
        return JSON.parse(out.stdout);
      };
      sql(`UPDATE public.assistant_inventory SET capacity=reserved+1 WHERE club_id='${club}';
        INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
        VALUES('${club}','91000000-0000-4000-8000-000000000002',12,82,now()-interval '1 minute');`);
      const inventory = () => sql("SELECT sum(reserved) FROM public.assistant_inventory WHERE club_id='"+club+"'").trim();
      const foreign = sql("SELECT id FROM public.assistant_inventory WHERE club_id<>'"+club+"'").trim();
      const slots = sql("SELECT string_agg(id::text,',' ORDER BY id) FROM public.assistant_inventory WHERE club_id='"+club+"'").trim();
      const initial = Number(inventory());
      const count = () => Number(sql("SELECT count(*) FROM public.assistant_journeys").trim());
      const base = count();
      if (!/^[a-f0-9-]{36}$/.test(foreign) || !restart("--foreign-slot",foreign) || count()!==base) throw Error("foreign quote");
      console.log("PASS T231 journey webhook other club slot refused");
      const [ok, no] = restart("--partial-quote",slots);
      console.log("PASS T232 journey webhook three linked slots only");
      const journeyId = ok.callback_query.data.slice(6);
      if (!/^jb_ok:[a-f0-9-]{36}$/.test(ok.callback_query.data) ||
          no.callback_query.data !== "jb_no:" + journeyId) throw Error("quote buttons");
      const current = () => sql("SELECT to_jsonb(j) FROM public.assistant_journeys j WHERE id='"+journeyId+"'").trim();
      const pending = current();
      const {quote,result:outcome} = JSON.parse(pending);
      if (count()!==base+1 || outcome!==null || quote.total!==1081 || quote.orders.length!==2 ||
        quote.orders.flatMap(o=>o.slots.map(s=>s.id)).sort().join()!==slots) throw Error("duplicate journey");
      console.log("PASS T233 journey webhook identical preview one quote");
      if (!restart("--resume-quote",JSON.stringify(ok)) || current()!==pending) throw Error("restore preview");
      if (!restart("--peer-preview",JSON.stringify(ok)) || current()!==pending ||
        Number(inventory())!==initial || count()!==base+1) throw Error("chat mismatch");
      console.log("PASS T234 journey webhook private preview restored");
      console.log("PASS T235 journey webhook other chat no preview or confirmation");
      const competitor = restart("--ride-only",slot);
      if (!/^[a-f0-9-]{36}$/.test(competitor.id)) throw Error("ride journey");
      const rideResult = JSON.parse(sql("SELECT result FROM public.assistant_journeys WHERE id='"+competitor.id+"'").trim());
      if (rideResult.status!=="CONFIRMED" || rideResult.confirmed_total!==80 || rideResult.orders.length!==1 ||
        rideResult.orders[0].slots[0].id!==slot || !competitor.text.includes("/arrival "+rideResult.orders[0].id) ||
        Number(inventory())!==initial+1) throw Error("last ride not taken");
      console.log("PASS T236 journey webhook ride receipt after lost response");
      const receipt = restart("--partial-loss",JSON.stringify(ok),"35");
      const evidence = () => sql(`SELECT jsonb_build_object(
        'journey',(SELECT to_jsonb(j) FROM public.assistant_journeys j WHERE id='${journeyId}'),
        'stock',(SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM public.assistant_inventory i),
        'count',(SELECT count(*) FROM public.assistant_journeys));`).trim();
      const before = evidence();
      const {journey: saved, stock} = JSON.parse(before);
      if (saved.result.status !== "PARTIALLY_CONFIRMED" || saved.result.confirmed_total !== 1001 ||
          saved.result.orders.length !== 2 || !saved.result.orders.every(o =>
            receipt.includes(o.id) && o.slots.every(slot =>
              receipt.includes(new Date((slot.start + 7 * 3600) * 1000).toISOString().slice(0, 16).replace("T", " ") + " GMT+07:00")
            )) ||
          stock.filter(i=>i.club_id===club && i.capacity===3 && i.reserved===3).length !== 3)
        throw Error("partial reconciliation");
      for (const [button, seq] of [[no,"36"],[ok,"37"]]) {
        if (restart("--partial-replay",JSON.stringify(button),seq) !== receipt || evidence() !== before)
          throw Error("stale button changed booking or stock");
      }
      const recovered = restart("--lost-edit",JSON.stringify(no));
      if (recovered !== receipt || evidence() !== before)
        throw Error("lost edit changed receipt or stock");
      if (restart("--recent",journeyId) !== recovered || evidence() !== before)
        throw Error("recent lookup changed receipt or stock");
      console.log("PASS six chained replies after /journeys recovery preserve only the booked room amount, orders and stock");
      console.log("PASS T237 journey webhook repeat read preserves receipt after restart");
      console.log("PASS T238 journey webhook two nights retained after lost response and sold out ride");
      if (!restart("--empty")) throw Error("sold out");
      console.log("PASS T239 journey webhook empty menu without sale");
      if (Number(inventory())!==initial+3 || count()!==base+2 || evidence()!==before ||
        sql("SELECT reserved FROM public.assistant_inventory WHERE id='"+foreign+"'").trim()!=="0") throw Error("inventory delta");
      console.log("PASS T240 journey webhook exactly three additional reservations");
      const { arrivalChecks } = await import("./arrival-checks.mjs");
      await arrivalChecks({sql,restart,club,slot,ride,player,pickupList});
      const { journeyInputs } = await import("./journey-inputs.mjs");
      journeyInputs(sql,restart);
      console.log("PASS recent list after restart recovered identical partial receipt and stock");
      console.log("PASS deleted Telegram quote, protected lookup and unchanged partial booking after restart");
      console.log("PASS final ride taken, room retained, stale cancel and confirm after restart preserve receipt and inventory");
      console.log("PASS private withdrawal after restart and refreshed owner list");
      console.log("PASS owner pickup list matches confirmed Telegram arrival and flags delay");
      console.log("PASS private booking, concurrent retries, stored receipt, inventory and status via PostgREST");
      return;
    }
    if (registration) {
      const mode = reentryHttp ? "reentry" : "register";
      const original = () => sql(`SELECT to_jsonb(e),t.free_rake_slots,t.free_rake_used
        FROM public.tournaments t JOIN public.tournament_entries e ON e.tournament_id=t.id
        WHERE t.id='${registration}' AND e.player_id='91000000-0000-4000-8000-000000000001'
          AND e.entry_no=1 AND e.status='busted' AND t.free_rake_slots>t.free_rake_used;`).trim();
      const before = reentryHttp && original();
      const { registrationChecks } = await import("./registration-checks.mjs");
      registrationChecks(sql, runWebhook, registration, mode, reentryBundle);
      if (reentryBundle) return;
      const result = runWebhook(registration,mode);
      if (result.status !== 0) {
        throw Error(
          (result.stderr || "registration failed").replaceAll(
            token,
            "[hidden]",
          ),
        );
      }
      const ref = sql(
        "SELECT reference_code FROM public.tournament_registrations WHERE player_id='91000000-0000-4000-8000-000000000001' AND club_id='92000000-0000-4000-8000-000000000002';",
      ).trim();
      const pattern = reentryHttp ? /^REENTRY-[A-F0-9]{8}$/ : /^VINREG[A-F0-9]{8}$/;
      if (!pattern.test(ref) || JSON.parse(result.stdout).ref !== ref) {
        throw Error("registration receipt mismatch");
      }
      console.log(
        "PASS concurrent private Telegram confirmation and Cashier receipt",
      );
      console.log("PASS "+mode+" two lost Cashier responses recovered with two reads and no extra confirmation");
      if (!reentryHttp) {
        const totals = sql(`SELECT r.total_pay,t.free_rake_used,r.used_free_rake
          FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
          WHERE r.tournament_id='${registration}' AND r.reference_code='${ref}' AND r.status='pending'`).trim();
        if (totals !== "1150000|1|f") throw Error("wrong fee or additional waiver");
        console.log("PASS T203 registration webhook concurrent confirmations share one updated receipt");
        console.log("PASS T204 registration webhook one pending registration and unchanged waiver count");
      }
      if (reentryHttp && (!before || original() !== before || sql(`
        SELECT count(*) FROM public.tournament_registrations r
        JOIN public.tournament_entries e ON e.id=r.source_entry_id
        WHERE r.tournament_id='${registration}' AND e.tournament_id=r.tournament_id
          AND e.player_id=r.player_id AND e.entry_no=1 AND e.status='busted'
          AND r.reference_code='${ref}' AND r.status='pending' AND r.used_free_rake IS FALSE
          AND r.total_pay=1100000 AND r.price_snapshot->>'source_entry_id'=e.id::text
          AND r.price_snapshot->>'total_pay'='1100000';`).trim() !== "1")) {
        throw Error("reentry source or price mismatch");
      }
      const snapshot = () => sql(`SELECT jsonb_build_object(
        'entries',(SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM public.tournament_entries e),
        'registrations',(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_registrations r),
        'quotes',(SELECT jsonb_agg(to_jsonb(q) ORDER BY id) FROM public.assistant_registration_quotes q),
        'movements',(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.cashier_buyin_movements m),
        'refunds',(SELECT jsonb_agg(to_jsonb(f) ORDER BY id) FROM public.cashier_refund_requests f),
        'rake',(SELECT jsonb_agg(free_rake_used ORDER BY id) FROM public.tournaments));`).trim();
      const events = () => sql(`SELECT e.id,e.update_id,e.message_id FROM public.assistant_lookup_receipts e
        ORDER BY e.update_id`).trim();
      if (events()) throw Error("counted a quote before confirmation");
      const committed=snapshot();
      const lost=runWebhook("--double-loss",result.stdout.trim(),"pending",mode);
      if(lost.status!==0) throw Error("double loss fixture "+(lost.stderr?.match(/dual fixture checks [0-9a-z,]+|update failed [0-9]+/)?.[0]??lost.status));
      if(committed!==snapshot()) throw Error("double loss changed Cashier");
      if(events()) throw Error("double loss counted automatic recovery");
      const delayed=runWebhook("--read-loss",lost.stdout.trim(),"pending",mode);
      if(delayed.status!==0 || committed!==snapshot() || events()) throw Error("failed read changed Cashier or lookup KPI");
      console.log("PASS "+mode+" repeated outage, one quote read, no Cashier change or lookup credit");
      // Telegram can redeliver an update even when the first answer was accepted.
      // Preserve the first receipt and count only successful private lookups.
      const expectedUpdates = [];
      const checkEvents = (before, update, stage) => {
        const current = events();
        if (stage === "revoked" || stage === "relinked") {
          if (before !== current) throw Error("stale lookup counted "+stage);
          return;
        }
        expectedUpdates.push(update);
        const expected = [...expectedUpdates].sort((a,b)=>a-b).map(id=>id+"|"+(id+500));
        const rows = current.split(/\r?\n/);
        if (rows.length !== expected.length || rows.some((row,i)=>row.slice(row.indexOf("|")+1)!==expected[i]) ||
          (before && before.split(/\r?\n/).some(row=>!rows.includes(row)))) throw Error("wrong lookup receipts "+stage);
      };
      const editedReceipt=JSON.stringify(JSON.parse(result.stdout).editedReceipt);
      let pendingReceipt, replacementReceipt;
      const lookup = stage => {
        const index = ["pending","paid","cancelled","revoked","relinked"].indexOf(stage);
        const prior=snapshot(),metrics=events();
        const recovery=runWebhook("--recover-loss",delayed.stdout.trim(),stage,mode);
        if(recovery.status!==0 || prior!==snapshot()) throw Error("double loss recovery "+stage);
        checkEvents(metrics,201+index,stage);
        if (stage==="pending") pendingReceipt=recovery.stdout.trim();
        else {
          for (const [kind,receipt,base] of [["status",pendingReceipt,301],["edited",editedReceipt,401],["replacement",replacementReceipt,501]]) {
            const beforeTap=events();
            const tap=runWebhook("--"+kind+"-tap",receipt,stage,mode);
            if (tap.status!==0 || prior!==snapshot()) throw Error(kind+" tap "+stage+" "+(tap.stderr||"").replaceAll(token,"[hidden]").slice(-450));
            checkEvents(beforeTap,base+index,stage);
            const source=kind==="status"?"original":kind;
            console.log("PASS "+mode+" "+source+" pending receipt, "+stage+" status tap, unchanged Cashier and rake");
          }
        }
        const recovered = events();
        if (stage==="paid") {
          const retry = runWebhook("--recover-loss",delayed.stdout.trim(),stage,mode,"retry");
          if (retry.status!==0 || events()!==recovered || prior!==snapshot()) throw Error("recovery replay changed evidence");
          console.log("PASS "+mode+" recovery replay kept first message and lookup receipt");
        }
        console.log("PASS "+mode+" read-only recovery after both replies lost, "+stage+" after restart, unchanged Cashier and rake");
        const saved = snapshot();
        const read = runWebhook("--check",result.stdout.trim(),stage,mode);
        if (read.status !== 0) throw Error((read.stderr || "lookup failed").replaceAll(token,"[hidden]").slice(-900));
        checkEvents(recovered,101+index,stage);
        const accepted = events();
        if (stage==="paid") {
          const retry = runWebhook("--check",result.stdout.trim(),stage,mode);
          if (retry.status!==0 || events()!==accepted) throw Error("lookup replay changed receipts");
        }
        if (saved !== snapshot()) throw Error("lookup changed Cashier evidence");
        const deleted = runWebhook("--missing-edit", result.stdout.trim(), stage, mode);
        if (deleted.status !== 0) throw Error((deleted.stderr || "missing edit").replaceAll(token,"[hidden]").slice(-900));
        if (stage==="pending") replacementReceipt=deleted.stdout.trim();
        if (saved !== snapshot() || accepted!==events()) throw Error("deleted quote changed Cashier or lookup evidence");
        console.log("PASS "+mode+" deleted quote after restart, "+stage+" with unchanged entries, rake and Cashier");
      };
      const checkScope = sql(`WITH q AS (
        SELECT id FROM public.assistant_registration_quotes WHERE registration_id=(
          SELECT id FROM public.tournament_registrations WHERE reference_code='${ref}' AND tournament_id='${registration}'))
        SELECT NOT EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated']) principal WHERE
          has_function_privilege(principal,'public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean)','EXECUTE'))
        AND public.assistant_quote_ticket(gen_random_uuid(),12,81,id,${reentryHttp}) IS NULL
        AND public.assistant_quote_ticket('92000000-0000-4000-8000-000000000002',13,81,id,${reentryHttp}) IS NULL
        AND public.assistant_quote_ticket('92000000-0000-4000-8000-000000000002',12,82,id,${reentryHttp}) IS NULL
        AND public.assistant_quote_ticket('92000000-0000-4000-8000-000000000002',12,81,id,${!reentryHttp}) IS NULL FROM q`);
      if (checkScope.trim() !== "t") throw Error("quote receipt scope");
      lookup("pending");
      sql("SET fixture.phase='paid';\n\\i tests/assistant/register-refund.pg17.sql");
      lookup("paid");
      sql("SET fixture.phase='refund';\n\\i tests/assistant/register-refund.pg17.sql");
      if (reentryHttp && original() !== before) throw Error("refund changed prior entry or rake");
      const frozen = snapshot();
      for (const stage of ["cancelled","revoked"]) {
        if (stage === "revoked") sql("UPDATE public.assistant_links SET revoked_at=now() WHERE bot=12 AND chat=81 AND club_id='92000000-0000-4000-8000-000000000002'");
        lookup(stage);
        const replay = runWebhook("--replay",result.stdout.trim(),stage,mode);
        if (replay.status !== 0) throw Error((replay.stderr || "replay failed").replaceAll(token,"[hidden]"));
        if (frozen !== snapshot()) throw Error("registration replay changed evidence");
      }
      sql("INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002',12,81,now())");
      if (!reentryHttp) console.log("PASS T205 registration webhook revoked retry withheld prior receipt");
      lookup("relinked");
      sql(`DO $$
        DECLARE c uuid:='92000000-0000-4000-8000-000000000002'; ids jsonb; snap jsonb;
        BEGIN
          SELECT jsonb_agg(e.id ORDER BY e.id) INTO ids FROM public.assistant_lookup_receipts e
          JOIN public.assistant_links l ON l.id=e.binding AND l.club_id=e.club_id AND l.bot=e.bot
          WHERE e.club_id=c AND e.kind='ticket' AND l.bot=12 AND l.chat=81 AND l.revoked_at IS NOT NULL
            AND l.actor='91000000-0000-4000-8000-000000000001' AND (e.update_id BETWEEN 101 AND 103 OR e.update_id BETWEEN 201 AND 203 OR e.update_id IN (302,303,402,403,502,503))
            AND e.message_id=e.update_id+500;
          INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
          VALUES(c,current_date-1,jsonb_build_object('start',now()-interval '1 day','endExclusive',now()))
          RETURNING report->'privateLookups' INTO snap;
          IF jsonb_array_length(ids) IS DISTINCT FROM 12 OR snap->'ticket' IS DISTINCT FROM ids
            OR jsonb_array_length(snap->'accounts') IS DISTINCT FROM 1
            OR NOT (ids @> (snap->'accounts')) OR snap->'food' IS DISTINCT FROM '[]'::jsonb
            OR snap->'journey' IS DISTINCT FROM '[]'::jsonb
          THEN RAISE EXCEPTION 'ticket lookup sources after relink'; END IF;
        END $$;`);
      console.log("PASS "+mode+" Owner snapshot, 3 accepted button lookups from quote plus 3 from recovery and 2 each from refreshed, edited and replacement receipts, 1 original account after replay and relink");
      console.log("PASS quote recovery before confirm, pending, paid waiting, refunded, revoked, relinked to another player, tenant and mode isolation without ledger writes");
      console.log("PASS cancelled confirmation after restart, protected refund lookup and unlink without ledger changes");
      return;
    }
    if (ownerMode) {
      const result = runWebhook(...(cronDay ? ["--pg-cron",cronDay] : shiftMode ? ["--staff"] : bookingReport ? ["--bookings", ...(realCron ? ["--real-cron"] : [])] : []));
      if (result.status !== 0) {
        throw Error(
          (result.stderr || "owner fixture failed").replaceAll(
            token,
            "[hidden]",
          ),
        );
      }
      const receipt = sql(
        "SELECT bot,state,message_id FROM public.assistant_owner_deliveries;",
      ).trim();
      if(shiftMode && sql("SELECT count(*) FROM public.assistant_shift_reads WHERE command=31 AND cardinality(assignments)=2;").trim()!=="1") throw Error("shift audit");
      if (bookingReport && sql("SELECT revision FROM public.assistant_owner_deliveries;").trim() !== "4") {
        throw Error("wrong booking revision");
      }
      if (bookingReport && process.env.VINPOKER_OWNER_BUILD) {
        const {default:checkRoute}=await import("./owner-route.local.cjs");
        const destination=result.stdout.split(/\r?\n/).find(line=>line.startsWith("BOOKING_PATH "))?.slice(13);
        const delivery=JSON.parse(sql("SELECT json_build_object('day',business_day,'revision',revision) FROM public.assistant_owner_deliveries"));
        const evidence=()=>sql(`SELECT jsonb_agg(to_jsonb(d) ORDER BY club_id,business_day,revision) FROM public.assistant_owner_support_days d;
          SELECT jsonb_agg(to_jsonb(d)) FROM public.assistant_owner_deliveries d;
          SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.cashier_buyin_movements m;`);
        const before=evidence();
        const states=close=>sql(`BEGIN;
          DO $$ BEGIN
            IF current_database()<>'vp_ai_00' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
              OR inet_server_port()<>56483 THEN RAISE EXCEPTION 'isolated seat fixture required'; END IF;
            UPDATE public.table_sessions SET closed_at=${close?"now()":"NULL"}
            WHERE club_id='92000000-0000-4000-8000-000000000001'
            AND tournament_id=(SELECT tournament_id FROM public.tournament_registrations WHERE reference_code='SEAT-TEST-1');
            IF NOT FOUND THEN RAISE EXCEPTION 'missing TEST session'; END IF;
            UPDATE public.tournaments SET status='${close?"cancelled":"scheduled"}'
            WHERE club_id='92000000-0000-4000-8000-000000000001'
            AND id=(SELECT tournament_id FROM public.tournament_registrations WHERE reference_code='SEAT-TEST-2');
            IF NOT FOUND THEN RAISE EXCEPTION 'missing TEST tournament'; END IF;
          END $$;
          COMMIT;`);
        await checkRoute(process.env.VINPOKER_OWNER_BUILD,{
          reachPaths:JSON.parse(result.stdout.split(/\r?\n/).find(line=>line.startsWith("REACH_PATHS "))?.slice(12) ?? "{}"),
          entryPath:result.stdout.split(/\r?\n/).find(line=>line.startsWith("ENTRY_PATH "))?.slice(11),
          seatPaths:JSON.parse(result.stdout.split(/\r?\n/).find(line=>line.startsWith("SEAT_PATHS "))?.slice(11) ?? "{}"),
          casePaths:JSON.parse(result.stdout.split(/\r?\n/).find(line=>line.startsWith("CASE_PATHS "))?.slice(11) ?? "{}"),
          workPath:result.stdout.split(/\r?\n/).find(line=>line.startsWith("WORK_PATH "))?.slice(10),
          reviewPath:result.stdout.split(/\r?\n/).find(line=>line.startsWith("REVIEW_PATH "))?.slice(12),
          ordersPath:result.stdout.split(/\r?\n/).find(line=>line.startsWith("ORDERS_PATH "))?.slice(12),
          waitingPath:result.stdout.split(/\r?\n/).find(line=>line.startsWith("WAITING_PATH "))?.slice(13),
          ...delivery,destination,seatRefresh:true,closeSession:()=>states(true),restoreSession:()=>states(false),
          read:async(method,payload,denied)=>{
            if (!["assistant_support_version","assistant_owner_paid_seats","assistant_effort_receipt"].includes(method)) throw Error("unexpected seat RPC");
            const actor=denied?"91000000-0000-4000-8000-000000000002":"91000000-0000-4000-8000-000000000001";
            const response=await fetch("http://127.0.0.1:56484/rpc/"+method,{
              method:"POST",redirect:"error",body:JSON.stringify(payload),
              headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated",actor)},
            });
            return {status:response.status,data:await response.json()};
          },
        });
        if(evidence()!==before) throw Error("Seat refresh modified snapshots, delivery or cashier receipts");
        console.log(process.env.VINPOKER_TEST_SHORTCUTS==="reach"
          ? "PASS immutable report, delivery and cashier movements after campaign and rating shortcuts"
          : process.env.VINPOKER_TEST_SHORTCUTS==="entries"
          ? "PASS immutable report, delivery and cashier movements after entry split"
          : process.env.VINPOKER_TEST_SHORTCUTS==="paidlinks"
          ? "PASS immutable report, delivery and cashier movements after six paid cohort shortcuts"
          : process.env.VINPOKER_TEST_SHORTCUTS==="1"
          ? "PASS immutable report, delivery and cashier movements after waiting shortcut"
          : "PASS immutable report, delivery and cashier movements after compiled seat refresh");
      }
      if(realCron){
        const stamp=result.stdout.match(/^OWNER_CRON (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/m);
        if(!stamp || new Date(stamp[1]).getUTCMinutes()%5!==1) throw Error("owner schedule off cadence");
        console.log("PASS Deno.cron owner dispatch",stamp[1]);
      }
      if (shiftMode) {
        console.log("PASS private published shifts and concurrent webhook replay");
        const [proposal,club,day,start,end]=sql(`SELECT id,club_id,work_date,
          to_char(work_date,'DD/MM/YYYY'),to_char(work_date+1,'DD/MM/YYYY')
          FROM public.assistant_shift_proposals WHERE revision=4`).trim().split("|");
        const readShift=(stage,command)=>{
          const read=runWebhook("--staff-read",stage,String(command),start,end,"--staff");
          if(read.status!==0) throw Error("staff schedule "+stage+" "+(read.stderr?.match(/Error: (staff response|inactive dealer|night shift|unpublished shift|wrong dealer)/)?.[1]??read.status));
        };
        const owner="SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001'; ";
        const args=`'${club}','${day}','${proposal}',4`;
        const publish=owner+`SELECT public.assistant_publish_shifts(${args})->>'run_id';`;
        readShift("draft",32);
        if(sql(owner+`SELECT public.assistant_review_shifts(${args},'approved')->'review'->>'decision';`).trim()!=="approved")
          throw Error("missing shift approval");
        readShift("approved",33);
        const run=sql(publish).trim();
        if(!/^[a-f0-9-]{36}$/.test(run) || sql(publish).trim()!==run) throw Error("publication replay");
        readShift("published",34);
        readShift("duplicate",34);
        sql("UPDATE public.dealers SET status='inactive' WHERE club_id='"+club+"'");
        readShift("inactive",35);
        const proof=sql(`SELECT count(*) FROM public.assistant_shift_publications p
          JOIN public.assistant_shift_reviews v ON v.proposal_id=p.proposal_id AND v.decision='approved'
          JOIN public.dealer_shift_assignments a ON a.run_id=p.run_id AND a.status='published'
          JOIN public.assistant_shift_reads r ON r.club_id=a.club_id AND r.dealer_id=a.dealer_id
            AND r.bot=117 AND r.chat=82 AND r.command=34 AND a.id=ANY(r.assignments)
          WHERE p.proposal_id='${proposal}' AND p.run_id='${run}' AND a.work_date='${day}'
            AND cardinality(r.assignments)=3 AND NOT EXISTS(
              SELECT FROM public.assistant_shift_reads WHERE command=35)
            AND (SELECT count(*) FROM public.assistant_shift_reads old
              WHERE old.binding=r.binding AND old.command IN(31,32,33)
              AND cardinality(old.assignments)=2 AND NOT a.id=ANY(old.assignments))=3`).trim();
        if(proof!=="1") throw Error("staff read assignment evidence");
        console.log("PASS approved night hidden until publication, same assignment on private lookup, replay and inactive dealer after restart");
      }
      if (receipt !== (cronDay ? "222|accepted|42" : "117|accepted|42")) throw Error("owner receipt mismatch");
      console.log(
        "PASS private opt-in, overlapping scheduled sends, restart and stored receipt",
      );
      return;
    }
    const pairing = runWebhook("--pair");
    if (pairing.status !== 0) {
      throw Error(
        (pairing.stderr || "pair failed").replaceAll(token, "[hidden]")
          .replaceAll(player, "[hidden]"),
      );
    }
    console.log("PASS signed local pairing race and revocation");
    const faqVersions = () => sql(
      "SELECT jsonb_agg(to_jsonb(v) ORDER BY to_jsonb(v)) FROM public.assistant_faq_versions v;",
    ).trim();
    const approved = faqVersions();
    if (!approved || !JSON.parse(approved).length) throw Error("missing FAQ fixture");
    const result = runWebhook();
    if (result.status !== 0) {
      throw Error(
        (result.stderr || "Deno failed").replaceAll(token, "[hidden]"),
      );
    }
    if(sql("SELECT count(*) FILTER(WHERE feedback_invited),count(*) FILTER(WHERE coalesce(feedback_invited,false) IS DISTINCT FROM (NOT needs_staff AND clarification IS NULL AND support_outcome IS NULL AND state='accepted')) FROM public.assistant_replies;").trim().split("|").every((v,i)=>i===0?Number(v)>0:v==="0")!==true)
      throw Error("feedback receipt attribution");
    const intake = sql("SELECT event_key FROM public.assistant_request_intake ORDER BY event_key;").trim().split(/\r?\n/);
    if (intake.join() !== "221:3,221:5") throw Error("standalone case attribution " + intake.join());
    console.log("PASS duplicate standalone intake, scoped handoff, contextual and consent exclusions");
    const receipts = sql(
      "SELECT event_key,state,message_id FROM public.assistant_replies ORDER BY event_key;",
    ).trim().split(/\r?\n/);
    if (
      receipts.join() !==
        "220:1|accepted|21,220:2|accepted|22,220:3|accepted|23,220:4|accepted|24,221:1|accepted|25,221:2|accepted|26,221:3|accepted|27,221:4|accepted|28,221:5|accepted|29,221:6|accepted|30"
    ) {
      throw Error("receipt reconciliation failed");
    }
    if (
      sql(
        "SELECT count(*) FROM public.assistant_replies WHERE event_key='220:3' AND clarification='event' AND NOT needs_staff AND sources='[]';",
      ).trim() !== "1"
    ) throw Error("clarification incorrectly attributed");
    if (
      sql(
        "SELECT offer_key,decision_key,state FROM public.assistant_support_cases;",
      ).trim() !== "221:5|221:6|waiting"
    ) throw Error("support ticket mismatch");

    const ticket = sql(
      "SELECT id FROM public.assistant_support_cases WHERE decision_key='221:6';",
    ).trim();
    if (!/^[a-f0-9-]{36}$/.test(ticket)) throw Error("missing case");
    const club = { p_club:"92000000-0000-4000-8000-000000000002" };
    const scope = { ...club, p_case:ticket };
    const rpc = async (name, args, expected = 200) => {
      const response = await fetch("http://127.0.0.1:56484/rpc/assistant_" + name, {
        method:"POST", redirect:"error", signal:AbortSignal.timeout(5000),
        headers:{"Content-Type":"application/json",Authorization:"Bearer " + player},
        body:JSON.stringify(args),
      });
      const body = await response.text();
      if (response.status !== expected) throw Error(name + " HTTP " + response.status);
      return body && JSON.parse(body);
    };
    const readTicket = async () => {
      const list = await rpc("inbox",club);
      if (list.length !== 1 || list[0].id !== ticket) throw Error("inbox identity");
      return list[0];
    };
    const act = (p_action,p_expected,status=204) => rpc("case_action",{...scope,p_action,p_expected},status);
    const initial = await readTicket();
    if (initial.state !== "waiting" || initial.actionRevision !== "0" ||
      initial.sources.length !== 1 || initial.sources[0].id !== "start" ||
      initial.sources[0].version !== 1) throw Error("mixed request inbox evidence");
    const peer = "'"+club.p_club+"',221,77";
    const reserve = () => sql("SET ROLE service_role; SELECT public.assistant_direct_begin("+peer+")").trim();
    const release = (lease,chat=77) => sql("SET ROLE service_role; SELECT public.assistant_direct_end('"+
      club.p_club+"',221,"+chat+",'"+lease+"')").trim();
    if (sql("SELECT has_function_privilege('authenticated','public.assistant_direct_begin(uuid,bigint,bigint)','EXECUTE') OR "+
      "has_table_privilege('service_role','public.assistant_direct_leases','SELECT')").trim()!=="f")
      throw Error("direct turn grants");
    const one=reserve(),two=reserve();
    if (!one || !two || one===two || release(one,78)!=="f" || release(one)!=="t")
      throw Error("wrong scope or mixed turn");
    if ((await act("take",initial.actionRevision,500)).code!=="55P03" || (await readTicket()).state!=="waiting")
      throw Error("took chat during pending direct send");
    sql("UPDATE public.assistant_direct_leases SET expires_at=now()-interval '1 second' WHERE token='"+two+"'");
    await act("take",initial.actionRevision);
    if (reserve()) throw Error("assigned direct lease");
    const first = await readTicket();
    if (!first.mine || first.categoryRevision !== first.actionRevision+":0") throw Error("assignment evidence");
    await act("return",first.actionRevision);
    const again=reserve();
    if (!again || release(again)!=="t" || release(two)!=="f") throw Error("stale or unavailable turn after return");
    console.log("PASS direct send reservation, competing staff take, expiry, suppression and return");
    const returned = await readTicket();
    if (returned.state !== "waiting" || returned.categoryRevision !== undefined) throw Error("returned");
    for (const [action,rev] of [["take","0"],["close",null]]) {
      if ((await act(action,rev,400)).code !== "P0001") throw Error("stale "+action);
    }
    await act("take",returned.actionRevision);
    const second = await readTicket();
    if (!second.mine || second.actionRevision === first.actionRevision) throw Error("retake");
    for (const action of ["return","close"]) {
      if ((await act(action,first.actionRevision,400)).code !== "P0001") throw Error("stale "+action);
    }
    const send = p_assignment => rpc("staff_send",{
      ...scope,p_assignment,p_request:"b0000000-0000-4000-8000-000000000001",p_text:"Support <TEST>",
    });
    if (await send(first.actionRevision) !== "stale" ||
      sql("SELECT count(*) FROM public.assistant_staff_outbox;").trim() !== "0" ||
      sql("SELECT string_agg(action,',' ORDER BY id) FROM public.assistant_case_events;").trim() !== "take,return,take")
      throw Error("stale handoff changed history");
    console.log("PASS HTTP assignment revisions, stale take, return, close and reply after same actor re-takes");
    const assigned = runWebhook("--assigned");
    if (assigned.status !== 0) {
      throw Error(
        (assigned.stderr || "assignment failed").replaceAll(token, "[hidden]"),
      );
    }
    const messages = await rpc("case_messages",scope);
    if (
      messages.length !== 3 || messages[2].text !== "Sửa nội quy CLB" || messages[0].text !== "Start?" || messages[1].text !== "Tôi ngồi bàn nào?" ||
      sql("SELECT count(*) FROM public.assistant_replies;").trim() !== "10"
    ) throw Error("delivery routing mismatch");
    console.log(
      "PASS mixed FAQ handoff, assigned staff received policy, schedule and seat questions once each without bot interruption",
    );
    // Discard the first response. Reuse the request ID on the next call.
    await send(second.actionRevision);
    if (await send(second.actionRevision) !== "queued") throw Error("staff enqueue");
    const staff = runWebhook("--staff");
    if (staff.status !== 0) {
      throw Error(
        (staff.stderr || "staff dispatch failed").replaceAll(token, "[hidden]"),
      );
    }
    const thread = await rpc("case_messages",scope);
    if (
      thread.length !== 4 || thread[3].direction !== "staff" ||
      thread[3].state !== "accepted" || thread[3].text !== "Support <TEST>" ||
      await send(second.actionRevision) !== "accepted"
    ) throw Error("staff receipt mismatch");
    console.log(
      "PASS one staff reply, overlapping dispatch, receipt and post-send replay",
    );
    const changed = runWebhook("--calendar-change");
    if (changed.status !== 0) throw Error((changed.stderr || "calendar failed").replaceAll(token, "[hidden]").slice(-800));
    if (sql("SELECT state,needs_staff,sources,feedback_invited IS NULL FROM public.assistant_replies WHERE event_key='221:97';").trim() !== "accepted|t|[]|t" ||
        sql("SELECT count(*) FROM public.assistant_request_intake WHERE event_key='221:97';").trim() !== "1" ||
        sql("SELECT count(*) FROM public.assistant_support_cases;").trim() !== "1")
      throw Error("changed calendar receipt or premature handoff");
    console.log(changed.stdout.split(/\r?\n/)[0]);
    const uncertain = runWebhook("--uncertain");
    if (uncertain.status !== 0) throw Error((uncertain.stderr || "receipt check failed").replaceAll(token, "[hidden]").slice(-800));
    if (sql("SELECT count(*) FROM public.assistant_replies WHERE event_key IN ('220:98','220:99') AND state='unknown' AND message_id IS NULL AND feedback_invited IS NULL AND finished_at IS NOT NULL;").trim() !== "2")
      throw Error("unverified Telegram receipts included in accepted feedback");
    console.log("PASS group and missing chat types persisted as unknown, no survey attribution or duplicate reply");
    if (faqVersions() !== approved) throw Error("FAQ changed during support");
    console.log(result.stdout.trim(), "and reconciled receipts, FAQ unchanged");
  } finally {
    server.kill();
    await closed;
  }
}
