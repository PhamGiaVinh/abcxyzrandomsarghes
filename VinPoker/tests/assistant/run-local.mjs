import { gzipSync } from "node:zlib";
import { loadSequence } from "./release-order.mjs";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "vp-ai-00-"));
const data = join(dir, "pgdata");
const password = randomBytes(32).toString("hex");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
const port = "56483";
function run(program, args, input, client = false, childEnv = env) {
  const result = spawnSync(program, args, {
    cwd: root, input, encoding: "utf8", windowsHide: true,
    stdio: program === "pg_ctl" ? "ignore" : "pipe",
    env: client ? { ...childEnv, PGPASSWORD: password } : childEnv,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(program + " failed: " + (result.stderr ?? "").replaceAll(password, "[hidden]"));
  return result.stdout;
}
const nativeCron = process.argv[2] === "--pg-cron";
const foodLedger = process.argv[2] === "--food-ledger-http";
const staffFoodHttp = foodLedger || process.argv[2] === "--staff-food-http";
const agendaBrowser = process.argv[2] === "--archived-agenda-browser";
const agendaMode = agendaBrowser || process.argv[2] === "--archived-agenda";
const earlyRace = process.argv[2] === "--archived-early-race";
const finalPayout = earlyRace || process.argv[2] === "--archived-final-payout";
const archivedOff = process.argv[2] === "--archived-off";
const reminderMode = process.argv[2] === "--archived-reminder";
const ownerMargin = process.argv[2] === "--archived-owner-margin";
const ownerTiming = process.argv[2] === "--archived-owner-timing";
const archivedOwner = ownerTiming || reminderMode || ownerMargin || process.argv[2] === "--archived-owner-http";
const clusterOwner = ownerTiming || ownerMargin || finalPayout || agendaMode || ["--archived-off","--archived-reminder","--archived-owner-http","--staff-food-http","--food-ledger-http","--archived-schema","--migration-chain","--pg-cron"].includes(process.argv[2]) ? "postgres" : "vp_fixture";
const sql = (query, db = "vp_ai_00") => run("psql", [
  "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
  "-U", clusterOwner, "-d", db,
], query, true);
function scopedJourneyFixture(file) {
  // The isolated schema has no Cashier or F&B RPCs. Install the journey
  // portion of 043 before 050 wraps it, then 081 updates only the inner writer.
  const scope = readFileSync(join(root,"supabase/pending-migrations/20270129000043_assistant_bundle_confirmation_scope.sql"),"utf8");
  const end = scope.indexOf("ALTER FUNCTION public.assistant_register_confirm(");
  const setup = readFileSync(join(root,"tests/assistant",file),"utf8");
  const boundary = "-- Install journey confirmation scope here.";
  if (end < 0 || setup.split(boundary).length !== 2) throw Error("missing journey wrapper boundary");
  return setup.replace(boundary, () => scope.slice(0,end) + "COMMIT;");
}
function loadJourney() {
  const output = sql(scopedJourneyFixture("journey.pg17.sql"));
  const records = {};
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith("JOURNEY=")) Object.assign(records, JSON.parse(line.slice(8)));
    else if (line) console.log(line);
  }
  return records;
}
function writeChecks(name, start, records) {
  if (Object.keys(records).length !== 40) throw Error("unexpected " + name + " case count");
  for (let n=start; n<start+40; n++) {
    if (records["T"+n] == null) throw Error("missing observation T"+n);
  }
  const file = join(dir, name+"-checks.json");
  writeFileSync(file, JSON.stringify(records,null,2), {flag:"wx"});
  console.log(file);
}
function writeSupportChecks(name, output, expected) {
  const records = {};
  const prefix = "SUPPORT_CHECKS=";
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith(prefix)) {
      if (line.startsWith("PASS ")) console.log(line);
      continue;
    }
    for (const [id, row] of Object.entries(JSON.parse(line.slice(prefix.length)))) {
      if (!expected.includes(id) || Object.hasOwn(records,id) || !row?.probe || row.observed == null) {
        throw Error("invalid support observation " + id);
      }
      records[id] = row;
    }
  }
  if (expected.some(id => !Object.hasOwn(records,id))) throw Error("missing " + name + " observations");
  const file = join(dir, name+"-checks.json");
  writeFileSync(file, JSON.stringify(records,null,2), {flag:"wx"});
  console.log("PASS", expected.length, "support observations", file);
}
const supportIds = (start, count) => Array.from({length:count}, (_,i) => "T"+(start+i));
const ctl = action => run("pg_ctl", ["-D", data, "-w", "-l", join(dir, "postgres.log"), action]);
if (!run("initdb", ["--version"]).includes(" 17.")) throw Error("PostgreSQL 17 required");
console.log("Isolated evidence:", dir);
const bootstrap = join(dir, "bootstrap");
writeFileSync(bootstrap, password, {flag: "wx", mode: 0o600});
try {
  run("initdb", ["-D", data, "-U", clusterOwner, "-A", "scram-sha-256", "--pwfile=" + bootstrap,
  "--encoding=UTF8", "--locale=C", ...(["--archived-owner-margin","--archived-agenda","--archived-agenda-browser","--archived-early-race","--archived-final-payout","--archived-off","--archived-owner-http","--staff-food-http","--food-ledger-http","--archived-schema","--migration-chain","--usage-http","--swing-isolation","--food-native","--returns","--campaign","--staff-http","--shift-proposals","--sla","--crm","--crm-browser","--topic-http","--service-http","--calendar-http","--conversation-http","--quality-http","--selector-http","--owner","--journey","--recovery","--recovery-http","--journey-race-http","--journey-http"].includes(process.argv[2]) ? ["-c", "shared_buffers=16MB", "-c", "max_connections=12"] : []), "-c", "listen_addresses=127.0.0.1", "-c", "port=" + port]);
} finally {
  unlinkSync(bootstrap);
}
if (nativeCron) {
  appendFileSync(join(data, "postgresql.conf"), [
    "", "shared_preload_libraries='pg_cron'", "cron.database_name='vp_ai_00'",
    "cron.use_background_workers=on", "unix_socket_directories=''", "shared_buffers=16MB", "",
  ].join("\n"));
}
ctl("start");
try {
  sql("CREATE DATABASE vp_ai_00;", "postgres");
  if (finalPayout || agendaMode || archivedOff || archivedOwner || process.argv[2] === "--archived-schema" || staffFoodHttp) archive: {
    const db = "vinpoker_ops_ai_archive";
    sql("CREATE DATABASE " + db, "postgres");
    Object.assign(env, {
      PGHOST:"127.0.0.1", PGPORT:port, PGDATABASE:db, PGUSER:clusterOwner,
      SCHEMA_ARTIFACT_SHA256:"f26965f7955bcef1f087aefcddede5b1a6dca90cde44bbc577e11b89be6bd1d4",
    });
    run(process.execPath, ["scripts/ops/restore-schema-test-baseline.mjs"], undefined, true);
    const { base: selected, extensions: next, activations } = loadSequence();
    if (agendaMode) {
      const { agendaRace } = await import("./agenda-race.mjs");
      if (next[36] !== "20270130000037_assistant_tour_agenda.sql") throw Error("Unexpected agenda migration");
      sql("\\i supabase/pending-migrations/" + next[36],db);
      await agendaRace({sql:q=>sql(q,db),port,env,password,root,agendaBrowser});
      break archive;
    }
    if (finalPayout) {
      sql([...selected,...next].map(name=>"\\i supabase/pending-migrations/"+name).join("\n"),db);
      const result=sql((earlyRace?"\\set early_race true\n":"")+String.raw`SET fixture.bot='staff_food';
\i tests/assistant/archived-floor.pg17.sql
\i tests/assistant/archived-staff-food.pg17.sql
\set final_payout true
\i tests/assistant/final-day.pg17.sql`,db);
      if (earlyRace ? !result.includes("PASS unpaid early award") :
        !result.includes("PASS native early rank") || !result.includes("PASS native final payout") || !result.includes("PASS two simulated cash records"))
        throw Error("Missing native close evidence");
      console.log(result.trim());
      const { finalPayoutRace } = await import("./final-payout-race.mjs");
      await finalPayoutRace({sql:q=>sql(q,db).trim(),env,password,port,archive:true},earlyRace);
      break archive;
    }
    if (archivedOff) {
      const native = phase => {
        const output = sql("SET track_functions='all'; SET lock_timeout='2s'; SET statement_timeout='15s'; SET fixture.bot='" + phase +
          "';\n\\i tests/assistant/archived-floor.pg17.sql",db);
        if (output.trim().replaceAll("\r","") !== "PASS isolated native reentry\nPASS native stack without AI") throw Error("Missing native checks " + phase);
      };
      native("native_baseline");
      console.log("PASS native Tournament, Cashier, Floor, Dealer Swing, F&B, reentry access and intent conflicts before assistant migrations");
      const all = [...selected, ...next];
      const finalChanges=all.slice(-39);
      if(finalChanges.join()!=="20270130000077_assistant_sold_out.sql,20270130000078_assistant_draft_help.sql,20270130000079_assistant_pt_overlap.sql,20270130000080_assistant_paid_payroll_evidence.sql,20270130000081_assistant_pt_monthly_overlap.sql,20270130000082_assistant_ride_slots.sql,20270130000083_assistant_journey_recent.sql,20270130000084_assistant_effort_components.sql,20270130000085_assistant_food_order_counts.sql,20270130000086_assistant_flight_payout.sql,20270130000087_assistant_shift_basis.sql,20270130000088_assistant_day_base_pay.sql,20270130000089_assistant_marketing_conflict.sql,20270130000090_assistant_sla_conflict.sql,20270130000091_assistant_correction_receipt.sql,20270130000092_assistant_bot_entries.sql,20270130000093_assistant_period_orders.sql,20270130000094_assistant_registration_zone.sql,20270130000095_assistant_service_zone.sql,20270130000096_assistant_reminder_zone.sql,20270130000097_assistant_period_peers.sql,20270130000098_assistant_wage_review.sql,20270130000099_assistant_tour_costs.sql,20270130000100_assistant_tour_funding.sql,20270130000101_assistant_refund_proof.sql,20270130000102_assistant_fee_revenue.sql,20270130000103_assistant_food_support.sql,20270130000104_assistant_journey_older.sql,20270130000105_assistant_verified_sources.sql,20270130000106_assistant_daily_food_counts.sql,20270130000107_assistant_outside_cost_groups.sql,20270130000108_assistant_tour_expense_family.sql,20270130000109_assistant_club_backlog.sql,20270130000110_assistant_guest_reach.sql,20270130000111_assistant_tour_base_days.sql,20270130000112_assistant_tour_dealer_days.sql,20270130000113_assistant_overnight_pt.sql,20270130000114_assistant_delayed_pt.sql,20270130000115_assistant_effort_by_source.sql") throw Error("Unexpected final migrations");
      const rest=all.at(-40);
      if(rest!=="20270130000076_assistant_shift_rest.sql")throw Error("Unexpected shift rest migration");
      sql(all.slice(0,-40).map(name => "\\i supabase/pending-migrations/" + name).join("\n"),db);
      const reader=()=>sql("SELECT pg_get_functiondef('public.assistant_shift_review_state(uuid,date)'::regprocedure)",db);
      const priorReader=reader();
      sql("\\i supabase/pending-migrations/"+rest,db);
      // Git on Windows can check out the baseline SQL with CRLF.
      const journeyDefinitions=()=>sql("SELECT replace(pg_get_functiondef(oid),chr(13)||chr(10),chr(10)),proacl,proowner FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('assistant_snapshot_verified_cases','assistant_reminder_authorize','assistant_service_zone','assistant_register_options','assistant_register_quote','assistant_reentry_options','assistant_reentry_quote','assistant_owner_period','assistant_claim_with_registrations','assistant_correct_support_day','assistant_tour_table_hours','assistant_owner_food_revenue','assistant_claim_before_food_margin','assistant_journey_recent','assistant_journey_confirm_item','assistant_request_journey_help','assistant_tour_expenses','assistant_digest_payroll_sources','assistant_snapshot_service_usage','assistant_claim_before_seat_counts') ORDER BY proname",db);
      const priorJourney=journeyDefinitions();
      for(const file of finalChanges) sql("\\i supabase/pending-migrations/"+file,db);
      const { checkToolCatalog } = await import("./tool-catalog.mjs");
      checkToolCatalog(query => sql(query, db));
      if(sql("SELECT bool_or(has_function_privilege(r,'public.assistant_journey_confirm_item(uuid,bigint,bigint,uuid)','EXECUTE')) FROM unnest(ARRAY['authenticated','anon','service_role']) r",db).trim()!=="f")
        throw Error("Unexpected direct confirmation grant");
      if(sql("SELECT bool_or(has_function_privilege(r,'public.assistant_shift_review_before_rest(uuid,date)','EXECUTE')) FROM unnest(ARRAY['authenticated','anon','service_role']) r",db).trim()!=="f")
        throw Error("Unexpected direct reader grant");
      const { withAssistantLocks } = await import("./assistant-locks.mjs");
      await withAssistantLocks({sql:q=>sql(q,db),port,env,password},
        ["links","registration_quotes","replies","shift_publications","owner_support_days","lookup_receipts"],
        (check,count) => {
          native("native_release");
          check();
          console.log("PASS native operations, move replay, corrected seat, reentry, access, changed intent rejection and payment replay after",all.length,"migrations,",count,"assistant tables locked");
        });
      const clockCheck=sql(String.raw`SET fixture.bot='reminder';
\set clock_check true
\i tests/assistant/archived-floor.pg17.sql`,db).trim();
      if(clockCheck!=="PASS reminder club time and unchanged UTC instant") throw Error("Missing reminder clock check");
      console.log(clockCheck);
      const { automaticShift } = await import("./automatic-shift.mjs");
      const [day, previous] = sql("SELECT current_date+3,current_date+2",db).trim().split("|");
      const draft = await automaticShift(root,day,previous);
      console.log(sql("SET fixture.shift='" + JSON.stringify(draft).replaceAll("'","''") +
        "';\n\\i tests/assistant/archived-shifts.pg17.sql",db).trim());
      for(const file of finalChanges.toReversed()) sql("\\i supabase/pending-migrations/ROLLBACK_"+file,db);
      if(sql("SELECT to_regprocedure('public.assistant_correction_receipt(uuid,date,integer,uuid,text)') IS NULL",db).trim()!=="t")
        throw Error("Correction receipt rollback drift");
      if(sql("SELECT to_regprocedure('public.assistant_bot_entries(jsonb)') IS NULL",db).trim()!=="t")
        throw Error("Bot breakdown rollback drift");
      if(sql("SELECT to_regprocedure('public.assistant_tour_funding(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")throw Error("funding rollback drift");
      if(sql("SELECT to_regprocedure('public.assistant_food_support(jsonb,jsonb)') IS NULL AND to_regprocedure('public.assistant_capture_food_support()') IS NULL",db).trim()!=="t")throw Error("food support rollback drift");
      if(sql("SELECT to_regprocedure('public.assistant_journey_older(uuid,bigint,bigint,bigint,uuid)') IS NULL AND to_regprocedure('public.assistant_journey_recent_before_pages(uuid,bigint,bigint,bigint)') IS NULL",db).trim()!=="t")throw Error("journey history rollback drift");
      if(journeyDefinitions()!==priorJourney) throw Error("Journey rollback drift");
      console.log("PASS bot entry counts removed, registration claim, payroll evidence, tour expenses, journey confirmation and help definitions, owners and grants restored");
      sql("\\i supabase/pending-migrations/ROLLBACK_"+rest,db);
      if(reader()!==priorReader || sql("SELECT has_function_privilege('authenticated','public.assistant_shift_review_state(uuid,date)','EXECUTE') AND to_regprocedure('public.assistant_shift_review_before_rest(uuid,date)') IS NULL",db).trim()!=="t")
        throw Error("Review reader rollback drift");
      console.log("PASS exact shift review definition restored and private reader removed");
      break archive;
    }
    sql(selected.map(name => "\\i supabase/pending-migrations/" + name).join("\n"),db);
    console.log("PASS archived schema without schedule activations", selected.length);
    if (foodLedger) {
      sql(next.map(name => "\\i supabase/pending-migrations/" + name).join("\n"),db);
      console.log("PASS complete food ledger baseline without schedule activations", selected.length+next.length);
      sql(String.raw`SET fixture.bot='staff_food';
\i tests/assistant/archived-floor.pg17.sql
\i tests/assistant/archived-staff-food.pg17.sql`,db);
      const { httpFixture } = await import("./http-fixture.mjs");
      if(process.env.VINPOKER_TEST_PERIOD_YEAR==="1") {
        const start=performance.now();
        sql(String.raw`\i tests/assistant/period-year.pg17.sql`,db);
        console.log("PASS 366 daily snapshots with 6 verified cases each, setup ms",Math.round(performance.now()-start));
      }
      await httpFixture({root,password,port,sql:q=>sql(q,db).trim(),staffFoodDir:dir,foodLedger});
      break archive;
    }
    if (archivedOwner) {
      if (!ownerTiming && !reminderMode && !ownerMargin && !process.env.VINPOKER_OWNER_BUILD) throw Error("Loopback owner build required");
      const claimDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_owner_claim(uuid,bigint)'::regprocedure)",db);
      const total = selected.length + next.length;
      const finalChanges=next.splice(-39);
      if(finalChanges.join()!=="20270130000077_assistant_sold_out.sql,20270130000078_assistant_draft_help.sql,20270130000079_assistant_pt_overlap.sql,20270130000080_assistant_paid_payroll_evidence.sql,20270130000081_assistant_pt_monthly_overlap.sql,20270130000082_assistant_ride_slots.sql,20270130000083_assistant_journey_recent.sql,20270130000084_assistant_effort_components.sql,20270130000085_assistant_food_order_counts.sql,20270130000086_assistant_flight_payout.sql,20270130000087_assistant_shift_basis.sql,20270130000088_assistant_day_base_pay.sql,20270130000089_assistant_marketing_conflict.sql,20270130000090_assistant_sla_conflict.sql,20270130000091_assistant_correction_receipt.sql,20270130000092_assistant_bot_entries.sql,20270130000093_assistant_period_orders.sql,20270130000094_assistant_registration_zone.sql,20270130000095_assistant_service_zone.sql,20270130000096_assistant_reminder_zone.sql,20270130000097_assistant_period_peers.sql,20270130000098_assistant_wage_review.sql,20270130000099_assistant_tour_costs.sql,20270130000100_assistant_tour_funding.sql,20270130000101_assistant_refund_proof.sql,20270130000102_assistant_fee_revenue.sql,20270130000103_assistant_food_support.sql,20270130000104_assistant_journey_older.sql,20270130000105_assistant_verified_sources.sql,20270130000106_assistant_daily_food_counts.sql,20270130000107_assistant_outside_cost_groups.sql,20270130000108_assistant_tour_expense_family.sql,20270130000109_assistant_club_backlog.sql,20270130000110_assistant_guest_reach.sql,20270130000111_assistant_tour_base_days.sql,20270130000112_assistant_tour_dealer_days.sql,20270130000113_assistant_overnight_pt.sql,20270130000114_assistant_delayed_pt.sql,20270130000115_assistant_effort_by_source.sql") throw Error("Unexpected final migrations");
      const shiftRest=next.pop();
      if(shiftRest!=="20270130000076_assistant_shift_rest.sql")throw Error("Unexpected shift rest migration");
      const dailyZone=next.pop();
      if(dailyZone!=="20270130000075_assistant_daily_zone.sql")throw Error("Unexpected daily timezone migration");
      const expenseChain = next.pop();
      if (expenseChain !== "20270130000074_assistant_tour_expense_chain.sql") throw Error("Unexpected expense chain migration");
      const priorExpense = next.pop();
      if (priorExpense !== "20270130000073_assistant_tour_prior_expense.sql") throw Error("Unexpected prior expense migration");
      const conversions = next.pop();
      if (conversions !== "20270130000072_assistant_campaign_registrations.sql") throw Error("Unexpected campaign registrations migration");
      const digestCosts = next.pop();
      if (digestCosts !== "20270130000071_assistant_owner_food_margin.sql") throw Error("Unexpected owner food margin migration");
      const foodMargin = next.pop();
      if (foodMargin !== "20270130000070_assistant_food_margins.sql") throw Error("Unexpected food margin migration");
      const foodCosts = next.pop();
      if (foodCosts !== "20270130000069_assistant_food_costs.sql") throw Error("Unexpected food costs migration");
      const tableHours = next.pop();
      if (tableHours !== "20270130000068_assistant_tour_table_hours.sql") throw Error("Unexpected table hours migration");
      const marketingDetail = next.pop();
      if (marketingDetail !== "20270130000067_assistant_marketing_review_detail.sql") throw Error("Unexpected marketing detail migration");
      const expenseGroups = next.pop();
      if (expenseGroups !== "20270130000066_assistant_tour_expense_groups.sql") throw Error("Unexpected expense groups migration");
      const intakeCosts = next.pop();
      if (intakeCosts !== "20270130000065_assistant_period_intake_costs.sql") throw Error("Unexpected intake cost migration");
      const periodCosts = next.pop();
      if (periodCosts !== "20270130000064_assistant_period_costs.sql") throw Error("Unexpected period cost migration");
      const periodEffort = next.pop();
      if (periodEffort !== "20270130000063_assistant_period_effort.sql") throw Error("Unexpected period effort migration");
      const periodFood = next.pop();
      if (periodFood !== "20270130000062_assistant_period_food.sql") throw Error("Unexpected period food migration");
      const foodReversals = next.pop();
      if (foodReversals !== "20270130000061_assistant_food_reversals.sql") throw Error("Unexpected reversal migration");
      const followupEffort = next.pop();
      if (followupEffort !== "20270130000060_assistant_followup_effort.sql") throw Error("Unexpected follow-up migration");
      const chatDay = next.pop();
      if (chatDay !== "20270130000059_assistant_chat_day.sql") throw Error("Unexpected chat day migration");
      const linkedUsage = next.pop();
      if (linkedUsage !== "20270130000058_assistant_linked_usage.sql") throw Error("Unexpected linked usage migration");
      const deliveryScope = next.pop();
      if (deliveryScope !== "20270130000057_assistant_owner_delivery_scope.sql") throw Error("Unexpected delivery scope migration");
      const tourCohort = next.pop();
      if (tourCohort !== "20270130000056_assistant_owner_tour_cohort.sql") throw Error("Unexpected tour cohort migration");
      const foodRevenue = next.pop();
      if (foodRevenue !== "20270130000055_assistant_owner_food_revenue.sql") throw Error("Unexpected revenue migration");
      const individual = next.pop();
      if (individual !== "20270130000054_assistant_individual_payout.sql") throw Error("Unexpected individual payout migration");
      const financeMatch = next.pop();
      if (financeMatch !== "20270130000053_assistant_finance_match.sql") throw Error("Unexpected Finance match migration");
      const operatingSources = next.pop();
      if (operatingSources !== "20270130000052_assistant_operating_sources.sql") throw Error("Unexpected operating sources migration");
      const payrollSources = next.pop();
      if (payrollSources !== "20270130000051_assistant_payroll_sources.sql") throw Error("Unexpected payroll sources migration");
      const payoutSources = next.pop();
      if (payoutSources !== "20270130000050_assistant_payout_sources.sql") throw Error("Unexpected payout sources migration");
      const ptShifts = next.pop();
      if (ptShifts !== "20270130000049_assistant_tour_pt_shifts.sql") throw Error("Unexpected PT shifts migration");
      const ptSessions = next.pop();
      if (ptSessions !== "20270130000048_assistant_tour_pt_sessions.sql") throw Error("Unexpected PT sessions migration");
      const ptReceipts = next.pop();
      if (ptReceipts !== "20270130000047_assistant_tour_pt_receipts.sql") throw Error("Unexpected PT receipts migration");
      const expenses = next.pop();
      if (expenses !== "20270130000046_assistant_tour_expenses.sql") throw Error("Unexpected tour expense migration");
      const confirmation = next.pop();
      if (confirmation !== "20270130000045_assistant_fee_confirmation.sql") throw Error("Unexpected fee confirmation migration");
      const completeness = next.pop();
      if (completeness !== "20270130000044_assistant_digest_completeness.sql") throw Error("Unexpected completeness migration");
      const payout = next.pop();
      if (payout !== "20270130000043_assistant_digest_payout.sql") throw Error("Unexpected payout migration");
      const payroll = next.pop();
      if (payroll !== "20270130000042_assistant_digest_payroll.sql") throw Error("Unexpected payroll migration");
      const digestV2 = next.pop();
      if (digestV2 !== "20270130000041_assistant_owner_digest_v2.sql") throw Error("Unexpected V2 migration");
      const provenance = next.pop();
      if (provenance !== "20270130000040_assistant_digest_source.sql") throw Error("Unexpected digest source migration");
      const inbox = next.pop();
      if (inbox !== "20270130000039_assistant_approval_inbox.sql") throw Error("Unexpected approval inbox migration");
      const deadline = next.pop();
      if (deadline !== "20270130000038_assistant_shift_deadline.sql") throw Error("Unexpected shift deadline migration");
      const agenda = next.pop();
      if (agenda !== "20270130000037_assistant_tour_agenda.sql") throw Error("Unexpected agenda migration");
      const caseRevision = next.pop();
      if (caseRevision !== "20270130000036_assistant_case_revision_order.sql") throw Error("Unexpected ticket revision migration");
      const ownerRecovery = next.pop();
      if (ownerRecovery !== "20270130000035_assistant_owner_recovery.sql") throw Error("Unexpected owner recovery migration");
      const replyRecovery = next.pop();
      if (replyRecovery !== "20270130000034_assistant_reply_recovery.sql") throw Error("Unexpected reply recovery migration");
      const foodTotals = next.pop();
      if (foodTotals !== "20270130000033_assistant_food_totals.sql") throw Error("Unexpected F&B totals migration");
      const accepted = next.pop();
      if (accepted !== "20270130000032_assistant_support_accepted.sql") throw Error("Unexpected support acceptance migration");
      const outbound = next.pop();
      if (outbound !== "20270130000031_assistant_outbound_handoff.sql") throw Error("Unexpected outbound handoff migration");
      const directTurn = next.pop();
      if (directTurn !== "20270130000030_assistant_direct_turn.sql") throw Error("Unexpected customer turn migration");
      const slaCutoff = next.pop();
      if (slaCutoff !== "20270130000029_assistant_sla_cutoff.sql") throw Error("Unexpected SLA snapshot migration");
      const ownerReminders = next.pop();
      if (ownerReminders !== "20270130000028_assistant_owner_reminders.sql") throw Error("Unexpected owner reminder migration");
      const recovery = next.pop();
      if (recovery !== "20270130000027_assistant_reminder_recovery.sql") throw Error("Unexpected reminder recovery");
      const reminderReport = next.pop();
      if (reminderReport !== "20270130000026_assistant_reminder_report.sql") throw Error("Unexpected reminder report");
      const reminders = next.pop();
      if (reminders !== "20270130000025_assistant_reminders.sql") throw Error("Unexpected reminder migration");
      const backlog = next.pop();
      if (backlog !== "20270130000024_assistant_live_backlog.sql") throw Error("Unexpected live backlog migration");
      const unknown = next.pop();
      if (unknown !== "20270130000023_assistant_unknown_staff.sql") throw Error("Unexpected unknown staff migration");
      const departments = next.pop();
      if (departments !== "20270130000022_assistant_open_departments.sql") throw Error("Unexpected SLA migration");
      const queueDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_sla_queue(uuid)'::regprocedure)",db);
      const refresh = next.pop();
      if (refresh !== "20270130000021_assistant_owner_paid_seats.sql") throw Error("Unexpected seat refresh migration");
      const seatDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_snapshot_paid_seats()'::regprocedure)",db);
      const period = next.pop();
      if (period !== "20270130000020_assistant_period_served.sql") throw Error("Unexpected period migration");
      const staffCheck = next.pop();
      if (staffCheck !== "20270130000019_assistant_staff_authorize.sql") throw Error("Unexpected staff check");
      const authorize = next.pop();
      if (authorize !== "20270130000018_assistant_owner_authorize.sql") throw Error("Unexpected delivery check");
      const consent = next.pop();
      if (consent !== "20270130000017_assistant_owner_consent.sql") throw Error("Unexpected consent migration");
      const served = next.pop();
      if (served !== "20270130000016_assistant_telegram_served.sql") throw Error("Unexpected Telegram migration");
      const lookups = next.pop();
      if (lookups !== "20270130000015_assistant_lookup_receipts.sql") throw Error("Unexpected lookup migration");
      const ticket = next.pop();
      if (ticket !== "20270130000014_assistant_quote_ticket.sql") throw Error("Unexpected quote ticket migration");
      const scope = next.pop();
      if (scope !== "20270130000013_assistant_quote_scope.sql") throw Error("Unexpected journey migration");
      const seats = next.pop();
      if (seats !== "20270130000012_assistant_bot_seat_counts.sql") throw Error("Unexpected seat migration");
      sql(next.map(name => "\\i supabase/pending-migrations/" + name).join("\n"),db);
      const beforeSeats = claimDefinition();
      sql("\\i supabase/pending-migrations/" + seats,db);
      sql("\\i supabase/pending-migrations/" + scope,db);
      sql("\\i supabase/pending-migrations/" + ticket,db);
      sql("\\i supabase/pending-migrations/" + lookups,db);
      sql("\\i supabase/pending-migrations/" + served,db);
      sql("\\i supabase/pending-migrations/" + consent,db);
      sql("\\i supabase/pending-migrations/" + authorize,db);
      sql("\\i supabase/pending-migrations/" + staffCheck,db);
      sql("\\i supabase/pending-migrations/" + period,db);
      const beforeRefresh = seatDefinition();
      sql("\\i supabase/pending-migrations/" + refresh,db);
      const beforeQueue = queueDefinition();
      sql("\\i supabase/pending-migrations/" + departments,db);
      const beforeUnknown = queueDefinition();
      sql("\\i supabase/pending-migrations/" + unknown,db);
      const beforeBacklog = queueDefinition();
      sql("\\i supabase/pending-migrations/" + backlog,db);
      sql("\\i supabase/pending-migrations/" + reminders,db);
      sql("\\i supabase/pending-migrations/" + reminderReport,db);
      const claimReminder = () => sql("SELECT pg_get_functiondef('public.assistant_reminder_claim(uuid,bigint)'::regprocedure)",db);
      const originalReminder = claimReminder();
      sql("\\i supabase/pending-migrations/" + recovery,db);
      const beforeOwnerReminders = claimDefinition();
      sql("\\i supabase/pending-migrations/" + ownerReminders,db);
      const beforeSlaCutoff = claimDefinition();
      sql("\\i supabase/pending-migrations/" + slaCutoff,db);
      sql("\\i supabase/pending-migrations/" + directTurn,db);
      const outboundDefinitions = () => sql(`SELECT pg_get_functiondef(oid) FROM pg_proc
        WHERE oid IN ('public.assistant_private_authorize(uuid,bigint,uuid,bigint,text)'::regprocedure,
          'public.assistant_reminder_authorize(uuid,bigint,uuid)'::regprocedure) ORDER BY proname`,db);
      const beforeOutbound = outboundDefinitions();
      sql("\\i supabase/pending-migrations/" + outbound,db);
      const beforeAccepted = claimDefinition();
      sql("\\i supabase/pending-migrations/" + accepted,db);
      sql("\\i supabase/pending-migrations/" + foodTotals,db);
      sql("\\i supabase/pending-migrations/" + replyRecovery,db);
      sql("\\i supabase/pending-migrations/" + ownerRecovery,db);
      sql("\\i supabase/pending-migrations/" + caseRevision,db);
      sql("\\i supabase/pending-migrations/" + agenda,db);
      sql("\\i supabase/pending-migrations/" + deadline,db);
      sql("\\i supabase/pending-migrations/" + inbox,db);
      sql("\\i supabase/pending-migrations/" + provenance,db);
      sql("\\i supabase/pending-migrations/" + digestV2,db);
      const capture = () => sql("SELECT pg_get_functiondef('public.assistant_capture_owner_digest_v2()'::regprocedure)",db);
      const priorCapture = capture();
      sql("\\i supabase/pending-migrations/" + payroll,db);
      const beforePayout = capture();
      sql("\\i supabase/pending-migrations/" + payout,db);
      const beforeCompleteness = capture();
      sql("\\i supabase/pending-migrations/" + completeness,db);
      const fees = () => sql("SELECT pg_get_functiondef('public.assistant_bot_fees(uuid,date,integer,uuid)'::regprocedure)",db);
      const beforeConfirmation = fees();
      sql("\\i supabase/pending-migrations/" + confirmation,db);
      sql("\\i supabase/pending-migrations/" + expenses,db);
      const journal = () => sql("SELECT pg_get_functiondef('public.assistant_tour_expenses(uuid,date,integer,uuid)'::regprocedure)",db);
      const beforePT = journal();
      sql("\\i supabase/pending-migrations/" + ptReceipts,db);
      const beforeSessions = journal();
      sql("\\i supabase/pending-migrations/" + ptSessions,db);
      const beforeShifts = journal();
      sql("\\i supabase/pending-migrations/" + ptShifts,db);
      const payoutDefinition=()=>sql("SELECT pg_get_functiondef('public.assistant_digest_payout_due(uuid)'::regprocedure)",db);
      const beforeSources=[capture(),payoutDefinition()];
      sql("\\i supabase/pending-migrations/" + payoutSources,db);
      const payrollDefinition=()=>sql("SELECT pg_get_functiondef('public.assistant_digest_dealer_due(uuid)'::regprocedure)",db);
      const beforePayrollSources=[capture(),payrollDefinition()];
      sql("\\i supabase/pending-migrations/" + payrollSources,db);
      const metricsDefinition=()=>sql("SELECT pg_get_functiondef('public.assistant_digest_metrics_v2(uuid,timestamptz,timestamptz)'::regprocedure)",db);
      const beforeOperatingSources=[capture(),metricsDefinition()];
      sql("\\i supabase/pending-migrations/" + operatingSources,db);
      const projection=()=>sql("SELECT pg_get_functiondef('public.assistant_digest_operating_projection(uuid,timestamptz,timestamptz)'::regprocedure)",db);
      const beforeFinance=projection();
      sql("\\i supabase/pending-migrations/" + financeMatch,db);
      const sourceDefinition=()=>sql("SELECT pg_get_functiondef('public.assistant_digest_payout_sources(uuid)'::regprocedure)",db);
      const beforeIndividual=sourceDefinition();
      sql("\\i supabase/pending-migrations/" + individual,db);
      const beforeRevenue = claimDefinition();
      sql("\\i supabase/pending-migrations/" + foodRevenue,db);

      const beforeCohort = claimDefinition();
      sql("\\i supabase/pending-migrations/" + tourCohort,db);
      console.log(sql("\\i tests/assistant/owner-tour-cohort.pg17.sql",db).trim());
      const authorizeDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)'::regprocedure)",db);
      const beforeScope = claimDefinition(), beforeAuthorize = authorizeDefinition();
      sql("\\i supabase/pending-migrations/" + deliveryScope,db);
      const countsDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_queue_counts(jsonb)'::regprocedure)", db);
      const beforeUsage = countsDefinition();
      sql("\\i supabase/pending-migrations/" + linkedUsage,db);
      const beforeChat = countsDefinition();
      sql("\\i supabase/pending-migrations/" + chatDay,db);
      const workDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_compute_work(uuid,date,integer,date,date)'::regprocedure)",db);
      const beforeFollowup = claimDefinition(), beforeWork = workDefinition();
      sql("\\i supabase/pending-migrations/" + followupEffort,db);
      const { checkToolCatalog } = await import("./tool-catalog.mjs");
      // This checkpoint precedes the full tail, including in the timing fixture.
      const catalogReaders=finalChanges.filter(file=>file.endsWith("_journey_recent.sql") || file.endsWith("_journey_older.sql") || file.endsWith("_service_zone.sql"));
      for(const file of catalogReaders) sql("\\i supabase/pending-migrations/"+file,db);
      checkToolCatalog(query => sql(query, db));
      for(const file of catalogReaders.toReversed()) sql("\\i supabase/pending-migrations/ROLLBACK_"+file,db);
      const netDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_owner_food_revenue(jsonb)'::regprocedure)",db);
      const beforeBreakdown = netDefinition();
      sql("\\i supabase/pending-migrations/" + foodReversals,db);
      console.log(sql("\\i tests/assistant/owner-food-revenue.pg17.sql",db).trim());
      // Migration 097 restores the LF version of 020, which Git can check out with CRLF.
      const periodDefinition = () => sql("SELECT replace(pg_get_functiondef('public.assistant_owner_period(uuid,date,text)'::regprocedure),chr(13)||chr(10),chr(10))",db);
      const beforePeriodFood = periodDefinition();
      sql("\\i supabase/pending-migrations/" + periodFood,db);
      const beforePeriodEffort = periodDefinition();
      sql("\\i supabase/pending-migrations/" + periodEffort,db);
      const beforePeriodCosts = periodDefinition();
      sql("\\i supabase/pending-migrations/" + periodCosts,db);
      const beforeIntakeCosts = periodDefinition();
      sql("\\i supabase/pending-migrations/" + intakeCosts,db);
      const beforeExpenseGroups = journal();
      sql("\\i supabase/pending-migrations/" + expenseGroups,db);
      sql("\\i supabase/pending-migrations/" + marketingDetail,db);
      sql("\\i supabase/pending-migrations/" + tableHours,db);
      sql("\\i supabase/pending-migrations/" + foodCosts,db);
      sql("\\i supabase/pending-migrations/" + foodMargin,db);
      console.log(sql("\\i tests/assistant/owner-food-margin.pg17.sql",db).trim());
      const beforeDigestCosts = claimDefinition();
      sql("\\i supabase/pending-migrations/" + digestCosts,db);
      const beforeConversions = claimDefinition();
      sql("\\i supabase/pending-migrations/" + conversions,db);
      sql("\\i supabase/pending-migrations/" + priorExpense,db);
      sql("\\i supabase/pending-migrations/" + expenseChain,db);
      const dailyDefinitions=()=>sql("SELECT pg_get_functiondef('public.assistant_build_day(uuid,date)'::regprocedure),pg_get_functiondef('public.assistant_run_daily()'::regprocedure)",db);
      const beforeZone=dailyDefinitions();
      const applyZone=()=>sql("\\i supabase/pending-migrations/"+dailyZone,db);
      if(!ownerTiming){
        applyZone();
        sql("\\i supabase/pending-migrations/"+shiftRest,db);
        for(const file of finalChanges) sql("\\i supabase/pending-migrations/"+file,db);
      }
      const rollbackZone=()=>{
        sql("\\i supabase/pending-migrations/ROLLBACK_"+dailyZone,db);
        const restored=dailyDefinitions();
        if(restored!==beforeZone) {
          const index=[...beforeZone].findIndex((c,i)=>c!==restored[i]);
          throw Error("Daily definition drift at "+index+" codes "+beforeZone.charCodeAt(index)+"/"+restored.charCodeAt(index));
        }
        if(sql("SELECT to_regprocedure('public.assistant_build_day_scoped(uuid,date,text)') IS NULL",db).trim()!=="t")
          throw Error("Daily zone rollback drift");
      };
      const stopRecovery = () => {
        for(const file of finalChanges.toReversed()) {
          sql("\\i supabase/pending-migrations/ROLLBACK_"+file,db);
          if(ownerMargin && file.endsWith("_delayed_pt.sql")){
            const old=sql("SET fixture.before_delayed='yes';\n\\i tests/assistant/delayed-wages.pg17.sql",db);
            if(JSON.parse(old).result.subtotal!==null)throw Error("delayed rollback drift");
            console.log("PASS assignment-day-only PT selection restored after rollback");
          }
          if(ownerMargin && file.endsWith("_overnight_pt.sql")){
            const old=sql("SET fixture.pt_window='restored';\n\\i tests/assistant/mixed-wages.pg17.sql",db);
            if(JSON.parse(old).subtotal!==null)throw Error("overnight rollback drift");
            console.log("PASS prior same-day PT rule restored on identical cross-day shift");
          }
          if(ownerMargin && file.endsWith("_tour_costs.sql")) {
            const scope=JSON.parse(sql("SELECT json_build_object('club',club_id,'day',business_day,'tour',tournament_id) FROM public.assistant_wage_reviews WHERE version=3",db));
            const restored=sql(`SET ROLE authenticated;
              SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
              SELECT (r ? 'costs'), r#>>'{decisions,0,version}' FROM
                (SELECT public.assistant_wage_review('${scope.club}','${scope.day}',1,'${scope.tour}') r) restored`,db);
            if(restored.trim()!=="f|3")throw Error("wage source rollback drift");
          }
        }
        if(sql("SELECT to_regprocedure('public.assistant_day_base_pay(uuid,date,integer)') IS NULL",db).trim()!=="t")
          throw Error("Base pay reader rollback drift");
        if(sql("SELECT to_regprocedure('public.assistant_snapshot_flight_payout()') IS NULL",db).trim()!=="t")
          throw Error("Flight payout rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_"+shiftRest,db);
        rollbackZone();
        sql("\\i supabase/pending-migrations/ROLLBACK_" + expenseChain,db);
        if(sql("SELECT to_regprocedure('public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Expense chain rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + priorExpense,db);
        if(sql("SELECT to_regprocedure('public.assistant_tour_prior_expense(uuid,date,integer,uuid,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Prior expense rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + conversions,db);
        if(claimDefinition()!==beforeConversions || sql("SELECT to_regprocedure('public.assistant_capture_campaign_registrations()') IS NULL",db).trim()!=="t")
          throw Error("Campaign registration rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + digestCosts,db);
        if(claimDefinition()!==beforeDigestCosts || sql("SELECT to_regprocedure('public.assistant_owner_food_margin(uuid,date,integer,jsonb)') IS NULL",db).trim()!=="t")
          throw Error("Owner food margin rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + foodMargin,db);
        if(sql("SELECT to_regprocedure('public.assistant_capture_food_margin()') IS NULL AND to_regprocedure('public.assistant_food_margin(jsonb,jsonb)') IS NULL",db).trim()!=="t")
          throw Error("Food margin rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + foodCosts,db);
        if(sql("SELECT to_regprocedure('public.assistant_capture_food_costs()') IS NULL",db).trim()!=="t")
          throw Error("Food costs rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + tableHours,db);
        if(sql("SELECT to_regprocedure('public.assistant_tour_table_hours(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Table hours rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + marketingDetail,db);
        if(sql("SELECT to_regprocedure('public.assistant_marketing_review_detail(uuid,text,uuid,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Marketing detail rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + expenseGroups,db);
        if (journal() !== beforeExpenseGroups ||
          sql("SELECT to_regprocedure('public.assistant_tour_expense_groups(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Expense groups rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + intakeCosts,db);
        if (periodDefinition() !== beforeIntakeCosts) throw Error("Intake cost rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + periodCosts,db);
        if (periodDefinition() !== beforePeriodCosts) throw Error("Period cost rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + periodEffort,db);
        if (periodDefinition() !== beforePeriodEffort) throw Error("Period effort rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + periodFood,db);
        if (periodDefinition() !== beforePeriodFood) throw Error("Period food rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + foodReversals,db);
        if (netDefinition() !== beforeBreakdown) throw Error("Food revenue rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + followupEffort,db);
        if (claimDefinition() !== beforeFollowup || workDefinition() !== beforeWork) throw Error("Follow-up effort rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + chatDay,db);
        if (countsDefinition() !== beforeChat) throw Error("Chat day rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + linkedUsage,db);
        if (countsDefinition() !== beforeUsage) throw Error("Linked usage rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + deliveryScope,db);
        if (claimDefinition() !== beforeScope || authorizeDefinition() !== beforeAuthorize) throw Error("Delivery scope rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + tourCohort,db);
        if (claimDefinition() !== beforeCohort) throw Error("Tour cohort rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + foodRevenue,db);
        if (claimDefinition() !== beforeRevenue) throw Error("Revenue claim rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + individual,db);
        if(sourceDefinition()!==beforeIndividual) throw Error("Individual payout rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + financeMatch,db);
        if(projection()!==beforeFinance) throw Error("Finance match rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + operatingSources,db);
        if(capture()!==beforeOperatingSources[0] || metricsDefinition()!==beforeOperatingSources[1]) throw Error("Operating sources rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + payrollSources,db);
        if(capture()!==beforePayrollSources[0] || payrollDefinition()!==beforePayrollSources[1]) throw Error("Payroll sources rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + payoutSources,db);
        if(capture()!==beforeSources[0] || payoutDefinition()!==beforeSources[1]) throw Error("Payout sources rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + ptShifts,db);
        if(journal()!==beforeShifts) throw Error("PT shifts rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + ptSessions,db);
        if(journal()!==beforeSessions) throw Error("PT sessions rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + ptReceipts,db);
        if(journal()!==beforePT) throw Error("PT receipt rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + expenses,db);
        if(sql("SELECT to_regprocedure('public.assistant_tour_expenses(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")
          throw Error("Tour expense rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + confirmation,db);
        if(fees()!==beforeConfirmation) throw Error("Fee confirmation rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + completeness,db);
        if(capture()!==beforeCompleteness) throw Error("Digest completeness rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + payout,db);
        if(capture()!==beforePayout) throw Error("Digest payout rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + payroll,db);
        if(capture()!==priorCapture) throw Error("Digest payroll rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + digestV2,db);
        if(sql("SELECT to_regprocedure('public.assistant_owner_digest_v2(uuid,date,integer)') IS NULL",db).trim()!=="t")
          throw Error("Digest V2 rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + provenance,db);
        if(sql("SELECT to_regprocedure('public.assistant_snapshot_digest_source()') IS NULL",db).trim()!=="t")
          throw Error("CRM source rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + inbox,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + deadline,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + agenda,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + caseRevision,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + ownerRecovery,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + replyRecovery,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + foodTotals,db);
        if (sql("SELECT to_regprocedure('public.assistant_snapshot_food_totals()') IS NULL",db).trim() !== "t")
          throw Error("F&B rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + accepted,db);
        if (claimDefinition() !== beforeAccepted) throw Error("Support acceptance rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + outbound,db);
        if (outboundDefinitions() !== beforeOutbound) throw Error("Outbound rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + directTurn,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + slaCutoff,db);
        if (claimDefinition() !== beforeSlaCutoff) throw Error("SLA snapshot rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + ownerReminders,db);
        if (claimDefinition() !== beforeOwnerReminders) throw Error("Owner reminder rollback drift");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + recovery,db);
        if (claimReminder() !== originalReminder) throw Error("Reminder claim rollback drift");
      };
      if (reminderMode) {
        console.log(sql(String.raw`SET fixture.bot='reminder';
\i tests/assistant/archived-floor.pg17.sql
\i tests/assistant/reminder.pg17.sql
\i tests/assistant/reminder-recovery.pg17.sql`,db));
        const { httpFixture } = await import("./http-fixture.mjs");
        await httpFixture({root,password,port,sql:q=>sql(q,db),topicSwitch:"reminder",archivedOwner});
        console.log(sql("\\i tests/assistant/reminder-report.pg17.sql",db));
        const reminderResults=sql("\\i tests/assistant/owner-reminders.pg17.sql",db).split(/\r?\n/);
        const snapshots=reminderResults.filter(line=>line.startsWith("TEST_BACKLOG="));
        if(snapshots.length!==1) throw Error("Expected one TEST backlog");
        writeFileSync(join(dir,"backlog.json"),JSON.stringify(JSON.parse(snapshots[0].slice(13))),{flag:"wx"});
        console.log(reminderResults.filter(line=>line.startsWith("PASS")).join("\n"));
        // Compete with a receipt writer. Its uncommitted send must be skipped,
        // then become unknown after a simulated disconnect rolls the writer back.
        sql(`INSERT INTO public.assistant_reminders(binding,registration,command,sent_at,starts_at,locale,
          enabled,state,attempt,claimed_at,authorized_at)
          SELECT binding,registration,91000001,sent_at,starts_at,locale,true,'sending',gen_random_uuid(),
            now()-interval '7 minutes',now()-interval '6 minutes'
          FROM public.assistant_reminders WHERE state='accepted'`,db);
        const worker = spawn("psql", [
          "-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,"-U",clusterOwner,"-d",db,
        ], {cwd:root,windowsHide:true,env:{...env,PGPASSWORD:password},timeout:15000});
        const {once} = await import("node:events");
        const done = once(worker,"close");
        const sweep = () => sql(`SET lock_timeout='500ms';
          SELECT public.assistant_reminder_claim(club_id,111) FROM public.tournament_registrations;
          SELECT state FROM public.assistant_reminders WHERE command=91000001;`,db).trim();
        try {
          const started = once(worker.stdout,"data");
          worker.stdin.write(`BEGIN;
            SELECT public.assistant_reminder_finish(l.club_id,l.bot,m.attempt,'accepted',765)
            FROM public.assistant_reminders m JOIN public.assistant_links l ON l.id=m.binding
            WHERE m.command=91000001;\n`);
          const [chunk] = await Promise.race([started,done.then(()=>{throw Error("receipt writer exited");})]);
          if (String(chunk).trim()!=="t" || sweep()!=="sending") throw Error("in-flight receipt collision");
        } finally {
          worker.stdin.end("ROLLBACK;\n");
          if ((await done)[0]!==0) throw Error("receipt rollback failed");
        }
        if (sweep()!=="unknown") throw Error("missing interrupted receipt");
        stopRecovery();
        if (sweep()!=="unknown") throw Error("recovery shutdown reopened a send");
        console.log("PASS concurrent receipt, interrupted send and rollback");
        sql("\\i supabase/pending-migrations/ROLLBACK_" + reminderReport,db);
        sql("\\i supabase/pending-migrations/ROLLBACK_" + reminders,db);
        if (sql("SELECT count(*) FROM pg_proc WHERE proname LIKE 'assistant_reminder_%' AND has_function_privilege('service_role',oid,'EXECUTE')",db).trim()!=="0" ||
            sql("SELECT count(*) FROM public.assistant_reminders WHERE state='accepted'",db).trim()!=="1") throw Error("reminder rollback");
        console.log("PASS reminder shutdown retained receipt");
        break archive;
      }
      if (ownerTiming) {
        sql("\\i tests/assistant/archived-owner.pg17.sql",db);
        for(const phase of ["before","after","restored"]) {
          if(phase==="after")applyZone();
          if(phase==="restored")rollbackZone();
          const timed=sql("\\set optimized "+(phase==="after"?"true":"false")+"\n\\i tests/assistant/owner-timing.pg17.sql",db);
          if(!timed.includes("TIME create") || !timed.includes("TIME replay")) throw Error("unexpected completion counts");
          console.log(phase,timed.trim());
          if(phase==="after")console.log(sql("\\i tests/assistant/daily-retry.pg17.sql",db).trim());
        }
        applyZone();
        const {dailyRace}=await import("./daily-race.mjs");
        await dailyRace({sql:q=>sql(q,db),env,port,password,archived:true});
        rollbackZone();
        if(sql("SELECT count(*) FROM public.assistant_owner_support_days WHERE digest_v2 IS NOT NULL",db).trim()!=="2")
          throw Error("Lost scheduled reports after rollback");
        console.log("PASS exact worker and builder rollback with both V2 reports retained");
        break archive;
      }
      if (ownerMargin) {
        sql(String.raw`\i tests/assistant/archived-owner.pg17.sql
\i tests/assistant/owner-margin-delivery.pg17.sql`,db);
        const {httpFixture}=await import("./http-fixture.mjs");
        await httpFixture({root,password,port,sql:q=>sql(q,db),topicSwitch:"owner-margin",archivedOwner,wageEvidence:dir});
        const receipts=()=>sql(`SELECT jsonb_agg(to_jsonb(t) ORDER BY club_id) FROM public.assistant_owner_deliveries t`,db).trim();
        console.log(sql("\\i tests/assistant/wage-review.pg17.sql",db).trim());
        const {wageRace}=await import("./wage-race.mjs");
        await wageRace({sql:q=>sql(q,db),env,port,password});
        console.log(sql("\\i tests/assistant/wage-costs.pg17.sql",db).trim());
        console.log(sql("\\i tests/assistant/expense-family.pg17.sql",db).trim());
        const mixed=JSON.parse(sql("\\i tests/assistant/mixed-wages.pg17.sql",db));
        if(mixed.subtotal!=="161000")throw Error("mixed wage subtotal");
        writeFileSync(join(dir,"mixed-wages.json.gz"),gzipSync(JSON.stringify(mixed)),{flag:"wx"});
        console.log("PASS 90000 base plus one 71000 PT receipt over two sessions, missing, partial, duplicate and Owner checks");
        const overnight=JSON.parse(sql("SET fixture.pt_window='overnight';\n\\i tests/assistant/mixed-wages.pg17.sql",db));
        if(overnight.subtotal!=="161000" || overnight.receipts.length!==1)throw Error("overnight wage subtotal");
        writeFileSync(join(dir,"overnight-wages.json.gz"),gzipSync(JSON.stringify(overnight)),{flag:"wx"});
        console.log("PASS overnight 0530 to 0630 over two sessions, 71000 once on payment day, daily journal unchanged");
        const delayed=JSON.parse(sql("\\i tests/assistant/delayed-wages.pg17.sql",db));
        if(delayed.result.subtotal!=="71000")throw Error("delayed wage subtotal");
        writeFileSync(join(dir,"delayed-wages.json.gz"),gzipSync(JSON.stringify(delayed)),{flag:"wx"});
        console.log("PASS 71000 on linked payment day without shift, exact cutoff excluded, replay and daily journal stable");
        const before=receipts();
        const rows=JSON.parse(before);
        if(rows.length!==2 || new Set(rows.map(x=>x.club_id)).size!==2 ||
          rows.some(x=>x.state!=="accepted" || !x.includes_digest_v2 || x.revision!==1 || x.message_id!==101))
          throw Error("wrong delivery evidence");
        stopRecovery();
        if(sql("SELECT to_regprocedure('public.assistant_tour_dealer_days(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")
          throw Error("mixed wage rollback drift");
        if(sql("SELECT to_regprocedure('public.assistant_tour_base_days(uuid,date,integer,uuid)') IS NULL",db).trim()!=="t")
          throw Error("tour base days rollback drift");
        if(before!==receipts())throw Error("lost margin delivery receipt");
        if(sql("SELECT to_regprocedure('public.assistant_tour_expense_family(uuid,date,integer,uuid,uuid)') IS NULL",db).trim()!=="t")
          throw Error("expense family rollback drift");
        if(sql("SELECT to_regprocedure('public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text)') IS NULL AND (SELECT count(*) FROM public.assistant_wage_reviews)=3",db).trim()!=="t")
          throw Error("wage decision rollback or audit drift");
        console.log("PASS both V2 delivery receipts retained through rollback");
        break archive;
      }
      const refreshEvidence = sql(String.raw`SET fixture.bot='priced'; SET fixture.check_refresh='yes';
\i tests/assistant/archived-floor.pg17.sql`,db);
      if (!refreshEvidence.includes("PASS owner refresh after native reentry")) throw Error("Missing seat refresh check");
      if (!refreshEvidence.includes("PASS V2 native fee split")) throw Error("Missing V2 native comparison");
      if (!refreshEvidence.includes("PASS initial and reentry quote receipts")) throw Error("Missing confirmation comparison");
      console.log(refreshEvidence.trim());
      console.log(sql(String.raw`\i tests/assistant/archived-owner.pg17.sql`,db));
      sql(String.raw`\i tests/assistant/archive-schedule-base.pg17.sql`,db);
      for (const name of activations) sql("\\i supabase/pending-migrations/" + name,db);
      console.log("PASS isolated scheduler definitions after full schema", total, activations.length);
      const { httpFixture } = await import("./http-fixture.mjs");
      await httpFixture({root,password,port,sql:q=>sql(q,db),topicSwitch:"quality",archivedOwner});
      const ownerEvidence = () => ["owner_support_days","owner_deliveries","delivery_effort","lookup_receipts"].map(table =>
        sql("SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM public.assistant_" + table + " t",db));
      const originalEvidence = ownerEvidence();
      console.log(sql(String.raw`\i tests/assistant/archive-schedule-stop.pg17.sql`,db));
      if (originalEvidence.some(row => !row.trim())) throw Error("Missing owner evidence");
      stopRecovery();
      sql("\\i supabase/pending-migrations/ROLLBACK_" + reminderReport,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + reminders,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + backlog,db);
      if (queueDefinition() !== beforeBacklog) throw Error("Live backlog rollback drift");
      sql("\\i supabase/pending-migrations/ROLLBACK_" + unknown,db);
      if (queueDefinition() !== beforeUnknown) throw Error("Unknown staff rollback drift");
      sql("\\i supabase/pending-migrations/ROLLBACK_" + departments,db);
      if (queueDefinition() !== beforeQueue) throw Error("SLA rollback drift");
      sql("\\i supabase/pending-migrations/ROLLBACK_" + refresh,db);
      if (seatDefinition() !== beforeRefresh) throw Error("Seat classification rollback drift");
      sql("\\i supabase/pending-migrations/ROLLBACK_" + period,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + staffCheck,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + authorize,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + consent,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + served,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + lookups,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + ticket,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + scope,db);
      sql("\\i supabase/pending-migrations/ROLLBACK_" + seats,db);
      if (claimDefinition() !== beforeSeats || ownerEvidence().some((row,i) => row !== originalEvidence[i]))
        throw Error("Bot seat rollback changed claim or Owner evidence");
      console.log("PASS 012 rollback restored claim and retained snapshot, delivery and effort");
      break archive;
    }
    if (staffFoodHttp) {

      const mismatch = sql(String.raw`SET fixture.bot='staff_food_before';
\i tests/assistant/archived-floor.pg17.sql`,db);
      if (!mismatch.includes("PASS reproduced mismatched entry")) throw Error("missing pre-fix control");
      console.log(mismatch.trim());
      const fix = "supabase/pending-migrations/20270130000001_floor_move_entry_table.sql";
      const applyMove = () => sql("\\i " + fix, db);
      applyMove();
      try {
        applyMove();
        throw Error("unexpected repeated patch");
      } catch (e) {
        if (!e.message.includes("floor_move_entry_table_definition_drift")) throw e;
      }
      sql("\\i " + fix.replace("/2027", "/ROLLBACK_2027"),db);
      applyMove();
      console.log("PASS Floor guard, rejection of repeat apply, rollback and reapply");
    }
    const { withAssistantLocks } = await import("./assistant-locks.mjs");
    await withAssistantLocks({sql:q=>sql(q,db),port,env,password},
      ["links","registration_quotes","replies","shift_publications","owner_support_days"], (check,count)=>{
        const output=sql(String.raw`SET lock_timeout='2s';
SET statement_timeout='15s';
SET fixture.bot='isolated';
\i tests/assistant/archived-floor.pg17.sql`,db);
        if(!output.includes("PASS native stack without AI")) throw Error("missing isolated native assertions");
        check();
        console.log("PASS native Tournament, Cashier, Floor, Dealer Swing and counter F&B through delivery and report with locked assistant tables",count);
      });
    for (const mode of ["off","on","priced","waiver"]) {
      console.log("Bot registration", mode, sql("SET fixture.bot = '" + mode + "';\n" +
        String.raw`\i tests/assistant/archived-floor.pg17.sql`,db));
    }
    if (staffFoodHttp) {
      const { httpFixture } = await import("./http-fixture.mjs");
      sql(String.raw`SET fixture.bot='staff_food';
\i tests/assistant/archived-floor.pg17.sql
\i tests/assistant/archived-staff-food.pg17.sql`, db);
      await httpFixture({root, password, port, sql:q=>sql(q,db).trim(), staffFoodDir:dir});
      const { movedSeatRace } = await import("./staff-food-http.mjs");
      await movedSeatRace({sql:q=>sql(q,db).trim(),env,password,port,archive:true});
      console.log(sql(String.raw`\i tests/assistant/seat-followup.pg17.sql`,db));
      const flight = "supabase/pending-migrations/20270130000002_assistant_flight_end.sql";
      const checkFlight = phase => {
        for (const ended of ["bagging", "locked"]) {
          sql("SET fixture.flight='" + phase + "';SET fixture.ended='" + ended + "';\n" +
            String.raw`\i tests/assistant/flight-end.pg17.sql`,db);
        }
        console.log("PASS bagging and locked flight, player, Telegram, F&B and paid snapshot",phase);
      };
      checkFlight("before");
      sql("\\i " + flight,db);
      checkFlight("after");
      sql("\\i " + flight.replace("/2027", "/ROLLBACK_2027"),db);
      checkFlight("before");
      sql("\\i " + flight,db);
      checkFlight("after");
      const finalDay = "supabase/pending-migrations/20270130000003_assistant_final_day.sql";
      const reader = () => sql("SELECT pg_get_functiondef('public.assistant_registration_status(uuid,uuid,uuid)'::regprocedure)",db);
      const before = reader();
      sql("\\i " + finalDay,db);
      if (reader() === before) throw Error("missing final reader");
      sql("\\i " + finalDay.replace("/2027", "/ROLLBACK_2027"),db);
      if (reader() !== before) throw Error("final reader rollback mismatch");
      sql("\\i " + finalDay,db);
      console.log("PASS final reader rollback and reapply");
      const guard = "supabase/pending-migrations/20270130000004_assistant_flight_quotes.sql";
      const verifyGuard = enabled => {
        sql("SET fixture.guarded='" + enabled + "';\n" +
          String.raw`\i tests/assistant/flight-quotes.pg17.sql`,db);
        console.log("PASS flight and final purchase controls, guard enabled",enabled);
      };
      verifyGuard(false);
      sql("\\i " + guard,db);
      verifyGuard(true);
      sql("\\i " + guard.replace("/2027", "/ROLLBACK_2027"),db);
      verifyGuard(false);
      sql("\\i " + guard,db);
      verifyGuard(true);
      console.log(sql(String.raw`\set retain_race true
\i tests/assistant/final-day.pg17.sql`,db));
      const { flightCloseRace } = await import("./flight-close-race.mjs");
      await flightCloseRace({sql:q=>sql(q,db).trim(),env,password,port,archive:true});
      const review = "supabase/pending-migrations/20270130000005_assistant_flight_review.sql";
      const originalClaim = sql("SELECT pg_get_functiondef('public.assistant_owner_claim(uuid,bigint)'::regprocedure)",db);
      sql("\\i " + review,db);
      console.log(sql(String.raw`\i tests/assistant/flight-review.pg17.sql`,db));
      sql("\\i " + review.replace("/2027", "/ROLLBACK_2027"),db);
      if (sql("SELECT pg_get_functiondef('public.assistant_owner_claim(uuid,bigint)'::regprocedure)",db) !== originalClaim)
        throw Error("flight review rollback mismatch");
      sql("\\i " + review,db);
      console.log(sql(String.raw`\i tests/assistant/flight-review.pg17.sql`,db));
    } else {
      const { waiverRace } = await import("./waiver-race.mjs");
      await waiverRace({sql:q=>sql(q,db).trim(),env,password});
      const { archivedBookingRace } = await import("./archived-booking-race.mjs");
      await archivedBookingRace({sql:q=>sql(q,db).trim(),env,password,port});
    }
  } else if (nativeCron || process.argv[2] === "--migration-chain") {
    const { base, extensions: next, activations, excluded } = loadSequence();
    const fixtureMode = nativeCron ? "\\set vp_disposable_cron 1\n" : "";
    sql(fixtureMode + String.raw`\i tests/assistant/chain-base.pg17.sql`);
    // Both original, separately gated cron scripts fail on PostgreSQL 17.
    // Reproduce that failure and check rollback before testing their replacements.
    const apply = names => sql(names.map(name => "\\i supabase/pending-migrations/" + name).join("\n"));
    const remaining = [...base];
    for (const old of excluded.slice(0,2)) {
      const version = Number(old.slice(8,14));
      const boundary = remaining.findIndex(file=>Number(file.slice(8,14)) > version);
      apply(remaining.splice(0,boundary));
      if (nativeCron) continue;
      try {
        apply([old]);
        throw Error("expected ambiguous activation in " + old);
      } catch (error) {
        if (!error.message.includes('column reference "job" is ambiguous')) throw error;
      }
      if (sql("SELECT count(*) FROM cron.job;").trim() !== "0") throw Error("activation rollback");
      console.log("PASS rejected old activation and rolled back", version);
    }
    // Separate scheduler activation gates come after the final worker definition.
    apply(remaining);
    const foodTotals = next[32];
    if (foodTotals !== "20270130000033_assistant_food_totals.sql") throw Error("Missing food totals migration");
    apply([foodTotals]);
    if (sql("SELECT bool_or(has_function_privilege(actor,'public.assistant_snapshot_food_totals()','EXECUTE')) FROM unnest(ARRAY['authenticated','anon','service_role']) actor").trim() !== "f")
      throw Error("F&B totals helper exposed");
    apply(activations);
    const handoffs = "supabase/pending-migrations/20270130000006_assistant_intake_handoffs.sql";
    const queueDefinition = () => sql("SELECT pg_get_functiondef('public.assistant_queue_counts(jsonb)'::regprocedure)");
    const beforeHandoffs = queueDefinition();
    sql("\\i " + handoffs);
    sql("\\i " + handoffs.replace("/2027", "/ROLLBACK_2027"));
    if (queueDefinition() !== beforeHandoffs ||
      sql("SELECT to_regprocedure('public.assistant_snapshot_intake_handoffs()') IS NULL").trim() !== "t")
      throw Error("handoff rollback mismatch");
    sql("\\i " + handoffs);
    if (sql("SELECT bool_or(has_function_privilege(actor,fn,'EXECUTE')) FROM unnest(ARRAY['authenticated','anon','service_role']) actor CROSS JOIN unnest(ARRAY['public.assistant_queue_counts(jsonb)','public.assistant_snapshot_intake_handoffs()','public.assistant_queue_before_intake_handoffs(jsonb)']) fn").trim() !== "f")
      throw Error("internal handoff helper exposed");
    console.log("PASS intake handoff rollback, reapply and privileges");
    const empty = "supabase/pending-migrations/20270130000007_assistant_empty_intake.sql";
    const beforeEmpty = queueDefinition();
    sql("\\i " + empty);
    sql("\\i " + empty.replace("/2027", "/ROLLBACK_2027"));
    if (queueDefinition() !== beforeEmpty) throw Error("empty intake rollback mismatch");
    sql("\\i " + empty);
    if (sql("SELECT bool_or(has_function_privilege(actor,fn,'EXECUTE')) FROM unnest(ARRAY['authenticated','anon','service_role']) actor CROSS JOIN unnest(ARRAY['public.assistant_queue_counts(jsonb)','public.assistant_queue_before_empty_intake(jsonb)']) fn").trim() !== "f")
      throw Error("internal empty intake helper exposed");
    console.log("PASS empty intake rollback, reapply and privileges");
    console.log("PASS targeted sequence", base.length + activations.length);
    for (const [index, reason] of [[0,"conflicting daily job"],[1,"conflicting arrival expiry job"]]) {
      try {
        apply([activations[index]]);
        throw Error("unexpected activation replay");
      } catch (error) {
        if (!error.message.includes(reason)) throw error;
      }
    }
    console.log("PASS duplicate activations rejected");
    console.log(sql(fixtureMode + String.raw`\i tests/assistant/chain-check.pg17.sql`));
    if (nativeCron) {
      const { verifyCron } = await import("./pg-cron.mjs");
      await verifyCron({ root, port, sql });
    } else {
      console.log(sql(String.raw`\i tests/assistant/daily-retry.pg17.sql`));
      console.log(sql(String.raw`\i tests/assistant/daily-gap.pg17.sql`));
      const { dailyRace } = await import("./daily-race.mjs");
      await dailyRace({ sql, env, port, password });
      const { raceStaffFood } = await import("./staff-food-race.mjs");
      await raceStaffFood({ sql, env, port, password });
      // 001–005 use the separate Floor/Flight baseline. 006–007 are already loaded.
      const usage = next.slice(7,10);
      const definitions = () => queueDefinition() + sql(
        "SELECT pg_get_functiondef('public.assistant_cost_report(uuid,date)'::regprocedure)");
      const baseline = definitions();
      apply(usage);
      console.log(sql(String.raw`\i tests/assistant/chain-usage.pg17.sql`));
      const evidence = () => ["model_calls","direct_turns","request_intake","owner_support_days"]
        .map(table => sql(`SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM public.assistant_${table} t`));
      const saved = evidence();
      if (sql("SELECT count(*) FROM public.assistant_owner_support_days WHERE report#>>'{foodSales,afterCancellations}'='0'").trim() === "0")
        throw Error("Missing zero food balance");
      apply(["ROLLBACK_" + foodTotals]);
      if (sql("SELECT to_regprocedure('public.assistant_snapshot_food_totals()') IS NULL").trim() !== "t"
        || evidence().some((value,i)=>value!==saved[i])) throw Error("Food totals rollback drift");
      console.log("PASS food totals grants, verified zero and rollback preserving snapshots");
      // These rollbacks retain evidence and disable writes. Never replay them in place.
      apply([...usage].reverse().map(file => "ROLLBACK_" + file));
      if (definitions() !== baseline || evidence().some((value,i)=>value!==saved[i]))
        throw Error("Usage rollback changed evidence or baseline routines");
      if (sql(`SELECT has_function_privilege('authenticated','public.assistant_cost_report(uuid,date)','EXECUTE')
        AND NOT EXISTS (SELECT FROM pg_trigger WHERE tgname IN ('assistant_link_direct_turn',
          'assistant_capture_webhook_intake_usage','assistant_capture_webhook_intake_usage_turns'))
        AND (SELECT column_default IS NULL FROM information_schema.columns WHERE table_schema='public'
          AND table_name='assistant_request_intake' AND column_name='usage_observed')
        AND NOT EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) actor
          CROSS JOIN unnest(ARRAY['public.assistant_queue_counts(jsonb)',
            'public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint)',
            'public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint)',
            'public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean,bigint,bigint)']) fn
          WHERE has_function_privilege(actor,fn,'EXECUTE'))`).trim() !== "t")
        throw Error("Usage rollback left a writer enabled");
      console.log("PASS 010 through 008 rollback preserved usage, turns, intake and snapshots");
    }
  } else if (["--private-stop-first","--private-authorize-first"].includes(process.argv[2])) {
    sql(String.raw`\set private_http 1
\i tests/assistant/campaign.pg17.sql`);
    const {racePrivateStop} = await import("./campaign-race.mjs");
    await racePrivateStop({sql,port,env,password},process.argv[2] === "--private-stop-first");
  } else if (process.argv[2] === "--private-http") {
    sql(String.raw`\set private_http 1
\i tests/assistant/campaign.pg17.sql`);
    const {httpFixture} = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,privateCampaign:true});
    const {raceReactions}=await import("./reaction-race.mjs");
    await raceReactions({sql,port,env,password});
  } else if (process.argv[2] === "--campaign") {
    const lines = sql(String.raw`\i tests/assistant/campaign.pg17.sql`).split(/\r?\n/);
    const marker = "CAMPAIGN_OWNER=";
    const claims = lines.filter(line => line.startsWith(marker));
    if (claims.length !== 1) throw Error("expected one campaign digest");
    const botDir = join(root, "supabase/functions/telegram-player-assistant");
    // grammY's debug dependency enumerates process.env. Pass only local runtime paths.
    const paths = Object.fromEntries(Object.entries(env).filter(([key]) =>
      /^(PATH|SystemRoot|TEMP|TMP|DENO_DIR|HOME|USERPROFILE|LOCALAPPDATA)$/i.test(key)));
    const evidence = run("deno", ["run", "--cached-only", "--frozen", "--allow-env",
      "--config", join(botDir, "deno.json"), join(botDir, "localCampaignOwner.ts")],
      claims[0].slice(marker.length), false, paths);
    writeFileSync(join(dir, "campaign-owner.json"), JSON.stringify(JSON.parse(evidence)), {flag:"wx"});
    console.log(lines.filter(line => line.startsWith("PASS")).join("\n"));
    console.log("PASS campaign claim replay through protected owner message and receipt");
    const {raceCampaigns} = await import("./campaign-race.mjs");
    await raceCampaigns({sql,port,env,password});
  } else if (process.argv[2] === "--inventory") {
    console.log(sql(String.raw`\i tests/assistant/inventory.pg17.sql`));
  } else if (process.argv[2] === "--journey-http") {
    loadJourney();
    sql(String.raw`\i supabase/pending-migrations/20270129000122_assistant_bundle_component_status.sql`);
    const reader = () => sql("SELECT pg_get_functiondef('public.assistant_journey_status_original(uuid,bigint,bigint,uuid)'::regprocedure)");
    const before = reader();
    const scope = "20270130000013_assistant_quote_scope.sql";
    const applyScope = (prefix = "") => sql("\\i supabase/pending-migrations/" + prefix + scope);
    applyScope();
    try {
      applyScope();
      throw Error("repeat migration accepted");
    } catch (e) {
      if (!e.message.includes("journey quote reader drift")) throw e;
    }
    applyScope("ROLLBACK_");
    if (reader() !== before) throw Error("journey quote rollback drift");
    applyScope();
    console.log("PASS pending quote scope, repeat rejected, rollback and reapply");
    sql("INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001',12,81,now()-interval '1 minute');");
    const { httpFixture } = await import("./http-fixture.mjs");
    sql("\\i supabase/pending-migrations/20270130000083_assistant_journey_recent.sql");
    sql(String.raw`ALTER TABLE public.club_settings ADD COLUMN timezone text;
INSERT INTO public.club_settings(club_id,timezone) VALUES
 ('92000000-0000-4000-8000-000000000001','Asia/Ho_Chi_Minh'),
 ('92000000-0000-4000-8000-000000000002','Asia/Tokyo')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
\i supabase/pending-migrations/20270130000095_assistant_service_zone.sql`);
    await httpFixture({root,password,port,sql,journey:true});
    sql(`BEGIN;
      DO $$ DECLARE c uuid:='92000000-0000-4000-8000-000000000001';
        sent bigint:=floor(extract(epoch FROM now())); a uuid; items jsonb;
      BEGIN
        IF public.assistant_service_zone(c,12,81) IS DISTINCT FROM to_jsonb('Asia/Ho_Chi_Minh'::text)
          OR public.assistant_service_zone('92000000-0000-4000-8000-000000000002',12,81) IS NOT NULL
          OR public.assistant_service_zone(c,13,81) IS NOT NULL
          OR public.assistant_service_zone(c,12,83) IS NOT NULL
        THEN RAISE EXCEPTION 'service timezone scope'; END IF;
        items:=public.assistant_journey_recent(c,12,81,sent);
        IF coalesce(jsonb_array_length(items),0) NOT BETWEEN 1 AND 5 OR EXISTS (
          SELECT FROM jsonb_array_elements(items) x WHERE NOT EXISTS (
            SELECT FROM public.assistant_journeys j JOIN public.assistant_links l ON l.id=j.binding
            WHERE j.id=(x->>'id')::uuid AND l.chat=81 AND l.bot=12 AND l.club_id=c))
          OR public.assistant_journey_recent(gen_random_uuid(),12,81,sent) IS NOT NULL
          OR public.assistant_journey_recent(c,13,81,sent) IS NOT NULL
          OR public.assistant_journey_recent(c,12,83,sent) IS NOT NULL
          OR public.assistant_journey_recent(c,12,81,sent-121) IS NOT NULL
        THEN RAISE EXCEPTION 'recent scope'; END IF;
        UPDATE public.assistant_links SET revoked_at=now() WHERE club_id=c AND chat=81 AND bot=12
          AND revoked_at IS NULL RETURNING actor INTO a;
        IF public.assistant_service_zone(c,12,81) IS NOT NULL
          OR public.assistant_journey_recent(c,12,81,sent) IS NOT NULL THEN RAISE EXCEPTION 'revoked'; END IF;
        INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(c,a,12,81,now()-interval '2 seconds');
        IF public.assistant_journey_recent(c,12,81,sent) IS DISTINCT FROM '[]'::jsonb
          OR public.assistant_journey_recent(c,12,81,sent-10) IS NOT NULL THEN RAISE EXCEPTION 'relink'; END IF;
      END $$;
      ROLLBACK;`);
    sql("\\i supabase/pending-migrations/ROLLBACK_20270130000083_assistant_journey_recent.sql");
    sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000095_assistant_service_zone.sql`);
    if (sql("SELECT to_regprocedure('public.assistant_service_zone(uuid,bigint,bigint)') IS NULL").trim() !== "t")
      throw Error("service time rollback");
    console.log("PASS club-local room, ride, arrival and expiry, current binding and timezone rollback");
    console.log("PASS recent journey scope, stale request, revoke, fresh link and rollback");
  } else if (["--recovery","--recovery-http"].includes(process.argv[2])) {
    loadJourney();
    const channel=process.argv[2]==="--recovery-http";
    if(channel) sql(String.raw`\i supabase/pending-migrations/20270129000122_assistant_bundle_component_status.sql
\i supabase/pending-migrations/20270130000013_assistant_quote_scope.sql`);
    if(channel) sql(String.raw`\i supabase/pending-migrations/20270130000083_assistant_journey_recent.sql
\i supabase/pending-migrations/20270130000104_assistant_journey_older.sql`);
    const { recovery } = await import("./recovery.mjs");
    const records=await recovery({ sql, port, env, password });
    writeChecks("recovery",351,records);
    if(channel) {
      const { httpFixture }=await import("./http-fixture.mjs");
      await httpFixture({root,password,port,sql,journey:true,recoveryRows:records});
    }
  } else if (process.argv[2] === "--journey-race-http") {
    const observations=loadJourney();
    sql(String.raw`\i supabase/pending-migrations/20270129000122_assistant_bundle_component_status.sql
\i supabase/pending-migrations/20270130000013_assistant_quote_scope.sql`);
    const { raceJourneys }=await import("./journey-race.mjs");
    const { raceChannel }=await import("./journey-race-http.mjs");
    const { httpFixture }=await import("./http-fixture.mjs");
    const { checkJourney }=await import("./acceptance-checks.mjs");
    await httpFixture({root,password,port,sql,journey:true,journeyRace:async(runWebhook,player)=>{
      const race=await raceJourneys({sql,port,env,password,channel:raceChannel(sql,runWebhook,player)});
      const results={...observations,...race};
      checkJourney(results);
      writeChecks("journey",231,results);
      console.log("PASS six race outcomes matched private reads and dispatch");
    }});
  } else if (process.argv[2] === "--journey") {
    const observations = loadJourney();
    const { raceJourneys } = await import("./journey-race.mjs");
    const race = await raceJourneys({ sql, port, env, password });
    writeChecks("journey",231,{...observations,...race});
  } else if (["--tour-owner","--tour-browser"].includes(process.argv[2])) {
    const dependency = join(dir, "tour-classifier.sql");
    run(process.execPath, ["scripts/ops/prepare-tour-revenue-runtime-dependencies.mjs", dependency]);
    // Source hashes in the revenue migrations require repository LF line endings.
    const revenue = readFileSync(join(root, "tests/assistant/tour-owner.pg17.sql"), "utf8")
      .replace(/^\\i (supabase\/migrations\/\w+\.sql)\r?$/gm, (_, file) =>
        readFileSync(join(root, file), "utf8").replaceAll("\r", ""));
    console.log(sql(String.raw`\i tests/assistant/registration-digest.pg17.sql
` + revenue + "\n" + readFileSync(dependency, "utf8") + String.raw`
\i supabase/migrations/20261029102508_tour_revenue_buy_state_read_v1.sql
RESET ROLE;
\i tests/assistant/tour-owner-check.pg17.sql`));
    if (process.argv[2] === "--tour-browser") {
      sql(`CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',current_setting('request.jwt.claim.sub',true))::uuid
      $$;`);
      const { httpFixture } = await import("./http-fixture.mjs");
      await httpFixture({ root, password, port, sql, tourBrowser: true });
    } else console.log(sql(String.raw`\i tests/assistant/tour-refund.pg17.sql`));
  } else if (process.argv[2] === "--correction-race") {
    sql(String.raw`\i tests/assistant/registration-digest.pg17.sql`);
    const { correctionRace } = await import("./correction-race.mjs");
    await correctionRace({ sql, env, port, password }, () => ctl("restart"));
  } else if (process.argv[2] === "--registration-digest") {
    console.log(sql(String.raw`\i tests/assistant/registration-digest.pg17.sql`));
  } else if (process.argv[2] === "--journey-help-http") {
    console.log(sql(scopedJourneyFixture("journey-help-http.pg17.sql")+String.raw`
\i tests/assistant/staff-authorize.pg17.sql`));
    const tripHelp=sql("SELECT id FROM public.assistant_journeys WHERE request_id=99").trim();
    if(!/^[a-f0-9-]{36}$/.test(tripHelp)) throw Error("missing journey");
    const {httpFixture}=await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,tripHelp});
  } else if (process.argv[2] === "--journey-help") {
    console.log(sql(String.raw`\i tests/assistant/journey-help.pg17.sql`));
  } else if (process.argv[2] === "--swing-isolation") {
    sql(String.raw`\i tests/assistant/swing-setup.pg17.sql`);
    const { withAssistantLocks } = await import("./assistant-locks.mjs");
    const required = ["links","shift_reads","shift_proposals","shift_reviews","shift_publications"];
    await withAssistantLocks({sql,port,env,password}, required, () => {
      sql(String.raw`\i tests/assistant/swing-isolation.pg17.sql`);
    });
    console.log("PASS operator, worker, replay, session binding, schedule writes and atomic delete timeout under locks");
    sql(String.raw`\i tests/assistant/swing-recovery.pg17.sql`);
    console.log("PASS manual draft cleanup after lock release with no AI workers");
  } else if (process.argv[2] === "--food-native") {
    console.log(sql(String.raw`\i tests/assistant/food-native.pg17.sql`));
    const { raceFood, operationsWithoutAssistant } = await import("./food-race.mjs");
    await raceFood({ sql, port, env, password });
    await operationsWithoutAssistant({ sql, port, env, password });
  } else if (process.argv[2] === "--usage-http") {
    sql(String.raw`\i tests/assistant/cancellation-digest.pg17.sql
\i supabase/pending-migrations/20270129000029_assistant_inventory_admin.sql
\i tests/assistant/service-usage.pg17.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;`);
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,usage:true});
  } else if (process.argv[2] === "--customer-activity") {
    console.log(sql(String.raw`\i tests/assistant/customer-activity.pg17.sql`));
    const { raceCategories } = await import("./category-race.mjs");
    await raceCategories({sql,port,env,password});
    console.log(sql(String.raw`\i tests/assistant/complaint-digest.pg17.sql`));
  } else if (process.argv[2] === "--booking-owner-http") {
    console.log(sql(String.raw`\i tests/assistant/cancellation-digest.pg17.sql
\i supabase/pending-migrations/20270130000011_assistant_effort_samples.sql
\i supabase/pending-migrations/20270130000012_assistant_bot_seat_counts.sql
\i supabase/pending-migrations/20270129000096_assistant_effort_receipt.sql
\i tests/assistant/bot-seats.pg17.sql
\i supabase/pending-migrations/20270130000092_assistant_bot_entries.sql
\i tests/assistant/bot-entries.pg17.sql
\i supabase/pending-migrations/20270130000021_assistant_owner_paid_seats.sql
\i tests/assistant/owner-seat-refresh.pg17.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql`));
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,owner:true,bookingReport:true});
    console.log(sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000092_assistant_bot_entries.sql
\i supabase/pending-migrations/ROLLBACK_20270130000021_assistant_owner_paid_seats.sql
\i supabase/pending-migrations/ROLLBACK_20270130000012_assistant_bot_seat_counts.sql
DO $$ BEGIN
 IF to_regprocedure('public.assistant_bot_seat_counts(jsonb)') IS NOT NULL
 OR to_regprocedure('public.assistant_claim_before_bot_seats(uuid,bigint)') IS NOT NULL
 OR NOT has_function_privilege('service_role','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_owner_claim(uuid,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'bot seat rollback'; END IF;
END $$;
\i tests/assistant/effort-receipt.pg17.sql
\i tests/assistant/food-sales.pg17.sql
\i tests/assistant/service-usage.pg17.sql`));
    const { raceUsage } = await import("./usage-race.mjs");
    await raceUsage({sql,port,env,password});
  } else if (process.argv[2] === "--shift-proposals") {
    console.log(sql(String.raw`\i tests/assistant/shift-proposals.pg17.sql`));
    sql(String.raw`\i tests/assistant/shift-publish-setup.pg17.sql`);
    sql(String.raw`\i supabase/pending-migrations/20270130000038_assistant_shift_deadline.sql`);
    console.log(sql(String.raw`\i tests/assistant/shift-deadline.pg17.sql`));
    const args = sql("SELECT quote_literal(club_id)||','||quote_literal(work_date)||','||quote_literal(id)||',4' FROM public.assistant_shift_proposals WHERE revision=4").trim();
    const manager = n => "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-00000000000"+n+"'; ";
    const approve = "SELECT public.assistant_review_shifts("+args+",'approved')->'review'->>'decision';";
    const reject = code => manager(4)+"SET lock_timeout='500ms'; DO $$ BEGIN PERFORM public.assistant_review_shifts("+
      args+",'rejected'); RAISE EXCEPTION 'second decision accepted'; EXCEPTION WHEN "+code+" THEN NULL; END $$;";
    if(sql(manager(4)+"SELECT public.assistant_shift_review_state("+args.split(",").slice(0,2).join(",")+
      ")->>'can_review';").trim()!=="true") throw Error("second manager not eligible");
    const worker = spawn("psql", [
      "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
      "-U", "vp_fixture", "-d", "vp_ai_00",
    ], { cwd: root, windowsHide: true, env: { ...env, PGPASSWORD: password }, timeout: 15000 });
    const { once } = await import("node:events");
    const done = once(worker,"close");
    try {
      const started = once(worker.stdout,"data");
      worker.stdin.write("BEGIN; "+manager(1)+approve+"\n");
      const [chunk] = await Promise.race([started,done.then(()=>{throw Error("owner approval failed");})]);
      if(String(chunk).trim()!=="approved") throw Error("missing approval");
      sql(reject("lock_not_available"));
    } finally {
      worker.stdin.end("COMMIT;\n");
      if((await done)[0]!==0) throw Error("review commit failed");
    }
    sql(reject("insufficient_privilege"));
    if(sql("SELECT decision FROM public.assistant_shift_reviews r JOIN public.assistant_shift_proposals p ON p.id=r.proposal_id WHERE revision=4").trim()!=="approved")
      throw Error("wrong winning review");
    console.log("PASS simultaneous owner approval and admin rejection, lock contention and retry");
    const publish = "SELECT public.assistant_publish_shifts("+args+")->>'proposal_id';";
    for (const club of [1,2]) {
      const writer = spawn("psql", [
        "-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,"-U","vp_fixture","-d","vp_ai_00",
      ], {cwd:root,windowsHide:true,env:{...env,PGPASSWORD:password},timeout:15000});
      const closed = once(writer,"close");
      try {
        const ready = once(writer.stdout,"data");
        writer.stdin.write("BEGIN; INSERT INTO public.dealer_schedule_runs SELECT gen_random_uuid(),"+
          "'92000000-0000-4000-8000-00000000000"+club+"',work_date,'draft',NULL FROM public.assistant_shift_proposals WHERE revision=4; SELECT 'held';\n");
        const [chunk]=await Promise.race([ready,closed.then(()=>{throw Error("draft writer failed");})]);
        if(String(chunk).trim()!=="held")throw Error("draft not held");
        const tx="BEGIN; "+manager(1)+"SET LOCAL lock_timeout='500ms'; ";
        if(club===1)sql(tx+"DO $$ BEGIN PERFORM "+publish.slice(7)+
          " RAISE EXCEPTION 'same club race'; EXCEPTION WHEN lock_not_available THEN NULL; END $$; ROLLBACK;");
        else if(sql(tx+publish+"ROLLBACK;").trim()!==args.split(",")[2].replaceAll("'",""))
          throw Error("independent club publication failed");
      } finally {
        writer.stdin.end("ROLLBACK;\n");
        if((await closed)[0]!==0)throw Error("draft rollback failed");
      }
    }
    console.log("PASS held manual draft blocks same club only");
    const publisher = spawn("psql", [
      "-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,"-U","vp_fixture","-d","vp_ai_00",
    ], {cwd:root,windowsHide:true,env:{...env,PGPASSWORD:password},timeout:15000});
    const finished=once(publisher,"close");
    try {
      const ready=once(publisher.stdout,"data");
      publisher.stdin.write("BEGIN; "+manager(1)+publish+"\n");
      const [chunk]=await Promise.race([ready,finished.then(()=>{throw Error("publication failed");})]);
      if(String(chunk).trim()!==args.split(",")[2].replaceAll("'",""))throw Error("receipt mismatch");
      const insert = club => "INSERT INTO public.dealer_schedule_runs VALUES(gen_random_uuid(),"+
        "'92000000-0000-4000-8000-00000000000"+club+"',current_date,'draft',NULL);";
      sql("BEGIN; SET LOCAL lock_timeout='500ms'; DO $$ BEGIN "+insert(1)+
        " RAISE EXCEPTION 'same club manual race'; EXCEPTION WHEN lock_not_available THEN NULL; END $$; "+
        insert(2)+"ROLLBACK;");
    } finally {
      publisher.stdin.end("ROLLBACK;\n");
      if((await finished)[0]!==0)throw Error("publication rollback failed");
    }
    console.log("PASS held publication blocks same club manual writes only");
    console.log(sql(String.raw`\i tests/assistant/shift-publication.pg17.sql`));
    sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000038_assistant_shift_deadline.sql`);
    if (sql("SELECT NOT has_function_privilege('authenticated','public.assistant_review_shifts(uuid,date,uuid,integer,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.assistant_publish_shifts(uuid,date,uuid,integer)','EXECUTE') AND EXISTS(SELECT FROM public.assistant_shift_publications)").trim()!=="t")
      throw Error("shift shutdown lost receipt or allowed new actions");
    console.log("PASS stopped review and publication, retained receipt");
  } else if (process.argv[2] === "--staff-http") {
    console.log(sql(String.raw`\i tests/assistant/shift-proposals.pg17.sql
\i tests/assistant/shift-publish-setup.pg17.sql
\i supabase/pending-migrations/20270130000038_assistant_shift_deadline.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql`));
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,owner:true,staff:true});
  } else if (process.argv[2] === "--shutdown-http") {
    sql(String.raw`\i tests/assistant/food-native.pg17.sql
\i tests/assistant/shutdown-seed.pg17.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql`);
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,shutdown:true});
    const verify = () => sql(String.raw`\i tests/assistant/shutdown-check.pg17.sql`);
    verify();
    const { operationsWithoutAssistant } = await import("./food-race.mjs");
    await operationsWithoutAssistant({sql,port,env,password});
    ctl("restart");
    verify();
    console.log("PASS after PG restart: uncertain reply cannot replay, daily opt-out retained");
  } else if (["--topic-http","--service-http","--calendar-http","--conversation-http","--quality-http","--selector-http"].includes(process.argv[2])) {
    sql((process.argv[2]==="--service-http" ? "\\set service_ratings true\n" : "") +
      String.raw`\i tests/assistant/topic-switch.pg17.sql`);
    const { httpFixture } = await import("./http-fixture.mjs");
    if (process.argv[2] === "--selector-http") {
      sql(String.raw`\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
\i supabase/pending-migrations/20270129000147_assistant_staff_assignment.sql
\i supabase/pending-migrations/20270129000148_assistant_handoff_revision.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql
\i tests/assistant/selector-budget.pg17.sql`);
      await httpFixture({root,password,port,sql,topicSwitch:"selector"});
      console.log(sql(String.raw`\i tests/assistant/selector-outcomes.pg17.sql`));
    } else if (process.argv[2] === "--service-http") {
      sql(String.raw`\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
\i supabase/pending-migrations/20270129000147_assistant_staff_assignment.sql
\i supabase/pending-migrations/20270129000148_assistant_handoff_revision.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql
\i supabase/pending-migrations/20270130000036_assistant_case_revision_order.sql
\i supabase/pending-migrations/20270130000058_assistant_linked_usage.sql
\i supabase/pending-migrations/20270130000059_assistant_chat_day.sql
\i supabase/pending-migrations/20270130000105_assistant_verified_sources.sql
\i supabase/pending-migrations/20270130000109_assistant_club_backlog.sql`);
      await httpFixture({root,password,port,sql,topicSwitch:"service"});
    } else if (process.argv[2] === "--calendar-http") {
      sql(String.raw`\i tests/assistant/calendar-http.pg17.sql`);
      await httpFixture({root,password,port,sql,topicSwitch:"calendar"});
    } else if (process.argv[2] === "--conversation-http") {
      await httpFixture({root,password,port,sql,topicSwitch:"conversation"});
    } else if (process.argv[2] === "--quality-http") {
      sql(String.raw`\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
\i supabase/pending-migrations/20270129000147_assistant_staff_assignment.sql
\i supabase/pending-migrations/20270129000148_assistant_handoff_revision.sql
\i supabase/pending-migrations/20270130000017_assistant_owner_consent.sql
\i tests/assistant/staff-delivery-schema.pg17.sql
\i supabase/pending-migrations/20270130000034_assistant_reply_recovery.sql`);
      if(process.env.VINPOKER_OWNER_BUILD) sql(String.raw`\i supabase/pending-migrations/20270129000078_assistant_sla.sql
\i supabase/pending-migrations/20270129000079_assistant_sla_destinations.sql`);
      await httpFixture({root,password,port,sql,topicSwitch:"quality"});
      if(sql("SELECT count(*) FROM public.assistant_owner_deliveries WHERE bot=723 AND state='accepted' AND message_id>0").trim()!=="1")
        throw Error("missing staff digest receipt");
      console.log(sql(String.raw`\i tests/assistant/owner-recovery.pg17.sql`));
      // Hold one receipt open while a second connection recovers a different expired send.
      const clubId = "'92000000-0000-4000-8000-000000000001'";
      sql(`INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,
        state,claimed_at,attempt) SELECT '799:'||i,${clubId},700000+i,'vi','[]',true,
        'sending',statement_timestamp()-interval '6 minutes',gen_random_uuid() FROM generate_series(1,2) i`);
      const receipt = spawn("psql", [
        "-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",port,"-U",clusterOwner,"-d","vp_ai_00",
      ], {cwd:root,windowsHide:true,env:{...env,PGPASSWORD:password},timeout:15000});
      const { once } = await import("node:events");
      const closed = once(receipt,"close");
      try {
        const ready = once(receipt.stdout,"data");
        receipt.stdin.write(`BEGIN; DO $$ BEGIN PERFORM public.assistant_finish_reply(${clubId},'799:1',
          (SELECT attempt FROM public.assistant_replies WHERE event_key='799:1'),123); END $$; SELECT 'held';\n`);
        const [chunk] = await Promise.race([ready,closed.then(()=>{throw Error("receipt failed");})]);
        if (String(chunk).trim() !== "held" ||
          sql(`SET lock_timeout='1s'; SET ROLE service_role; SELECT public.assistant_claim_reply(${clubId},799) IS NULL;`).trim() !== "t")
          throw Error("replayed pending receipt");
      } finally {
        receipt.stdin.end("COMMIT;\n");
        await closed;
      }
      if (sql("SELECT state, message_id FROM public.assistant_replies WHERE event_key IN ('799:1','799:2') ORDER BY event_key")
        .trim().replaceAll("\r","") !== "accepted|123\nunknown|") throw Error("receipt race");
      console.log("PASS concurrent receipt preserved while separate expired send recovered");
      const replyEvidence = () => ["replies","staff_outbox","owner_deliveries","owner_support_days","case_events","support_cases"].map(table =>
        sql("SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)) FROM public.assistant_" + table + " t"));
      const saved = replyEvidence();
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000036_assistant_case_revision_order.sql`);
      const caseAccess = () => sql("SELECT string_agg(has_function_privilege(r,'public.assistant_case_action(uuid,uuid,text,text)','EXECUTE')::text,',' ORDER BY r) FROM unnest(ARRAY['anon','authenticated','service_role']) r").trim();
      if (caseAccess() !== "false,false,false") throw Error("ticket emergency stop failed");
      sql(String.raw`\i supabase/pending-migrations/20270130000036_assistant_case_revision_order.sql`);
      if (caseAccess() !== "false,true,false") throw Error("ticket restart grant drift");
      console.log("PASS case action emergency stop and authenticated-only restart");
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000035_assistant_owner_recovery.sql`);
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000034_assistant_reply_recovery.sql`);
      if (replyEvidence().some((value,i) => value !== saved[i]) ||
        sql(`SELECT bool_and(to_regprocedure('public.'||fn||'_before_recovery(uuid,bigint)') IS NULL
          AND has_function_privilege('service_role','public.'||fn||'(uuid,bigint)','EXECUTE')
          AND NOT has_function_privilege('authenticated','public.'||fn||'(uuid,bigint)','EXECUTE')
          AND NOT has_function_privilege('anon','public.'||fn||'(uuid,bigint)','EXECUTE'))
          FROM unnest(ARRAY['assistant_claim_reply','assistant_claim_staff_reply','assistant_owner_claim']) fn`).trim() !== "t")
        throw Error("reply rollback drift");
      console.log("PASS claim rollback, original grants and unchanged staff and customer receipts");
      const { raceCaseRevision } = await import("./case-revision-race.mjs");
      await raceCaseRevision({sql,port,env,password});
    } else {
      const definition=()=>sql("SELECT pg_get_functiondef('public.assistant_queue_counts(jsonb)'::regprocedure)");
      const original=definition();
      sql(String.raw`\i supabase/pending-migrations/20270130000058_assistant_linked_usage.sql`);
      const linked = definition();
      sql(String.raw`\i supabase/pending-migrations/20270130000059_assistant_chat_day.sql`);
      await httpFixture({root,password,port,sql,topicSwitch:true});
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000059_assistant_chat_day.sql`);
      if(definition()!==linked || sql("SELECT bool_or(public.assistant_queue_counts(report) ? 'conversations') FROM public.assistant_owner_support_days WHERE report ? 'chatDay'").trim()!=="f")
        throw Error("chat day rollback drift");
      console.log("PASS restored previous queue projection while preserving chat evidence");
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000058_assistant_linked_usage.sql`);
      if(definition()!==original) throw Error("linked usage rollback drift");
      console.log("PASS restored queue function after linked usage rollback");
      const frozen = () => sql("SELECT report->'intakeUsage' FROM public.assistant_owner_support_days WHERE report ? 'intakeUsage' ORDER BY club_id,business_day,revision");
      const before = frozen();
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000010_assistant_direct_turns.sql`);
      if(sql("SELECT count(*) FROM public.assistant_direct_turns").trim()!=="4" ||
        sql("SELECT bool_or(public.assistant_queue_counts(report) ? 'directTurns') FROM public.assistant_owner_support_days WHERE report ? 'directTurns'").trim()!=="f")
        throw Error("turn evidence rollback");
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000009_assistant_intake_usage.sql`);
      if (!before.trim() || frozen() !== before || sql("SELECT bool_or(public.assistant_queue_counts(report) ? 'intakeUsage') FROM public.assistant_owner_support_days WHERE report ? 'intakeUsage'").trim()!=="f")
        throw Error("usage rollback changed frozen sources or exposed new counts");
      console.log("PASS per-intake costs, no hold, historical evidence and rollback");
    }
  } else if (process.argv[2] === "--owner-http") {
    console.log(sql(String.raw`\i tests/assistant/owner-http.pg17.sql
\i tests/assistant/owner-consent.pg17.sql`));
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,owner:true});
  } else if (process.argv[2] === "--delivery") {
    console.log(sql(String.raw`\i tests/assistant/owner.pg17.sql
\i tests/assistant/schedule.pg17.sql
\i tests/assistant/delivery.pg17.sql`));
  } else if (process.argv[2] === "--schedule") {
    console.log(sql(String.raw`\i tests/assistant/owner.pg17.sql
\i tests/assistant/schedule.pg17.sql`));
  } else if (["--cost-http","--cost-browser"].includes(process.argv[2])) {
    const browser=process.argv[2]==="--cost-browser";
    console.log(sql(String.raw`\i tests/assistant/cost-http.pg17.sql`));
    const {httpFixture}=await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql,cost:browser?"browser":true});
    // Roll back only inside this disposable fixture after all senders exit.
    const usageLedger = () => sql("SELECT jsonb_agg(to_jsonb(c) ORDER BY request_id) FROM public.assistant_model_calls c");
    const beforeRollback = usageLedger();
    if (JSON.parse(beforeRollback)?.length !== (browser?6:5)) throw Error("missing model ledger");
    sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000008_assistant_metered_usage.sql`);
    if (usageLedger() !== beforeRollback || sql(`
      SELECT has_function_privilege('authenticated','public.assistant_cost_report(uuid,date)','EXECUTE')
        AND to_regprocedure('public.assistant_cost_report_before_usage(uuid,date)') IS NULL
        AND NOT has_function_privilege('service_role','public.assistant_reserve_model(uuid,text,text,uuid,bigint,bigint,bigint)','EXECUTE')
        AND NOT has_function_privilege('service_role','public.assistant_settle_model(uuid,uuid,bigint,bigint,bigint)','EXECUTE')
    `).trim() !== "t") throw Error("model receipt rollback");
    console.log("PASS retained all model receipts, previous report and metered RPC shutdown");
  } else if (process.argv[2] === "--sla") {
    writeSupportChecks("sla",sql(String.raw`\i tests/assistant/sla.pg17.sql`),supportIds(446,5));
  } else if (process.argv[2] === "--work") {
    console.log(sql(String.raw`\i tests/assistant/work.pg17.sql`));
  } else if (process.argv[2] === "--cost") {
    console.log(sql(String.raw`\i tests/assistant/cost.pg17.sql`));
  } else if (process.argv[2] === "--returns") {
    console.log(sql(String.raw`\i tests/assistant/returns.pg17.sql`));
  } else if (["--owner-period","--owner-period-http"].includes(process.argv[2])) {
    const web=process.argv[2]==="--owner-period-http";
    if(web && !process.env.VINPOKER_OWNER_BUILD) throw Error("Loopback owner build required");
    const lines=sql((web?"\\set period_http 1\n":"")+"\\i tests/assistant/owner-period.pg17.sql").split(/\r?\n/);
    const results=lines.filter(line=>line.startsWith("TEST_ORDERS="));
    if(results.length!==1) throw Error("Expected one period fixture");
    writeFileSync(join(dir,"period-orders.json"),JSON.stringify(JSON.parse(results[0].slice(12))),{flag:"wx"});
    console.log(lines.filter(line=>line.startsWith("PASS")).join("\n"));
    if(web){
      const {httpFixture}=await import("./http-fixture.mjs");
      await httpFixture({root,password,port,sql,periodOrders:true});
    }
  } else if (process.argv[2] === "--owner") {
    const output = sql(String.raw`\set current_handoff 1
\i tests/assistant/owner.pg17.sql
SELECT 'WINDOWS=' || jsonb_agg(to_jsonb(w) ORDER BY n)::text FROM owner_windows w;`);
    const marker = output.lastIndexOf("WINDOWS=");
    if (marker < 0) throw Error("missing owner windows");
    const tenantMarker = output.lastIndexOf("TENANT=",marker);
    if (tenantMarker < 0) throw Error("missing tenant observations");
    const end = output.indexOf("\n",tenantMarker);
    const tenant = JSON.parse(output.slice(tenantMarker + 7, end));
    if (tenant?.length !== 50 || tenant.some((row,i) => row.n !== i + 301 || !row.probe || !row.observed))
      throw Error("incomplete tenant observations");
    writeFileSync(join(dir,"tenant-checks.json"),JSON.stringify(tenant,null,2),{flag:"wx"});
    console.log(output.slice(0, tenantMarker) + output.slice(end, marker));
    const windows = JSON.parse(output.slice(marker + 8));
    const file = join(dir, "owner-windows.json");
    writeFileSync(file, JSON.stringify(windows), {flag:"wx"});
    console.log(file);
  } else if (process.argv[2] === "--crm-browser") {
    sql(String.raw`\i tests/assistant/crm-browser.pg17.sql`);
    const {httpFixture}=await import("./http-fixture.mjs");
    const definition=()=>sql("SELECT pg_get_functiondef(oid),proacl FROM pg_proc WHERE oid IN ('public.assistant_marketing_choice(uuid,uuid,integer,boolean)'::regprocedure,'public.assistant_sla_rule(uuid,text,integer,integer[],time,time,integer,boolean)'::regprocedure) ORDER BY oid");
    const baseline=definition();
    sql(String.raw`\i supabase/pending-migrations/20270130000089_assistant_marketing_conflict.sql`);
    sql(String.raw`\i supabase/pending-migrations/20270130000090_assistant_sla_conflict.sql`);
    await httpFixture({root,password,port,sql,crmBrowser:dir});
    sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000090_assistant_sla_conflict.sql`);
    if(sql("SELECT count(*) FROM public.assistant_sla_rules").trim()!=="3")throw Error("SLA rollback");
    sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000089_assistant_marketing_conflict.sql`);
    if(definition().replaceAll("\r","")!==baseline.replaceAll("\r","") ||
      sql("SELECT count(*) FROM public.assistant_marketing_choices").trim()!=="3")throw Error("CRM rollback");
    console.log("PASS SLA and consent rollback restored definitions and grants, three rules and three decisions retained");
  } else if (process.argv[2] === "--crm") {
    writeSupportChecks("crm",sql(String.raw`\i tests/assistant/crm.pg17.sql`),[...supportIds(431,15),...supportIds(451,10)]);
  } else if (process.argv[2] === "--identity") {
    console.log(sql(String.raw`\i tests/assistant/identity.pg17.sql`));
  } else if (process.argv[2] === "--handoff") {
    console.log(sql(String.raw`\i tests/assistant/handoff.pg17.sql`));
    sql(String.raw`\i supabase/pending-migrations/20270130000030_assistant_direct_turn.sql`);
    const direct = "public.assistant_direct_begin('92000000-0000-4000-8000-000000000001',422,82)";
    const ticket = sql("SELECT id FROM public.assistant_support_cases WHERE decision_key='422:2';").trim();
    if (!/^[a-f0-9-]{36}$/.test(ticket)) throw Error("no race fixture");
    const staff = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002'; ";
    const owner = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001'; ";
    const take = "public.assistant_case_action('92000000-0000-4000-8000-000000000001','" + ticket + "','take')";
    const second = owner + "SET lock_timeout='250ms'; DO $$ BEGIN PERFORM " + take +
      "; RAISE EXCEPTION 'concurrent takeover'; EXCEPTION WHEN lock_not_available THEN NULL; END $$;";
    const worker = spawn("psql", [
      "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
      "-U", "vp_fixture", "-d", "vp_ai_00",
    ], { cwd: root, windowsHide: true, env: { ...env, PGPASSWORD: password }, timeout: 15000 });
    const done = new Promise((resolve, reject) => {
      worker.on("error", reject);
      worker.on("close", resolve);
    });
    try {
      const { once } = await import("node:events");
      const started = once(worker.stdout, "data");
      worker.stdin.write("BEGIN; " + staff + "DO $$ BEGIN PERFORM " + take + "; END $$; SELECT 'assigned';\n");
      const [chunk] = await Promise.race([started, done.then(() => { throw Error("staff claim failed"); })]);
      if (String(chunk).trim() !== "assigned") throw Error("missing assignment");
      sql("SET ROLE service_role; SET lock_timeout='250ms'; DO $$ BEGIN PERFORM "+direct+
        "; RAISE EXCEPTION 'direct reply raced assignment'; EXCEPTION WHEN lock_not_available THEN NULL; END $$;");
      sql(second);
    } finally {
      worker.stdin.end("COMMIT;\n");
      if (await done !== 0) throw Error("assignment commit failed");
    }
    sql(second);
    if (sql("SELECT count(*) FROM public.assistant_case_events WHERE case_id='" + ticket +
      "' AND action='take';").trim() !== "1") throw Error("assignment events");
    console.log("PASS competing owner and staff take, one committed assignment");
    if (sql("SET ROLE service_role; SELECT "+direct).trim()) throw Error("direct reply after assignment");
    const other = direct.replace("000000000001'", "000000000002'");
    const lease = sql("SET ROLE service_role; SELECT "+other).trim();
    if (!lease) throw Error("other club blocked");
    const undo = String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000030_assistant_direct_turn.sql`;
    try {
      sql(undo);
      throw Error("rollback allowed during customer turn");
    } catch (e) {
      if (!e.message.includes("customer turns still active")) throw e;
    }
    if(sql("SET ROLE service_role; SELECT public.assistant_direct_end('92000000-0000-4000-8000-000000000002',422,82,'"+lease+"')").trim()!=="t")
      throw Error("turn release");
    sql(undo);
    if (sql("SELECT state FROM public.assistant_support_cases WHERE id='"+ticket+"'").trim()!=="assigned")
      throw Error("rollback changed assignment");
    console.log("PASS concurrent direct turn waits, isolated same chat, rollback drain and assignment retention");
  } else if (process.argv[2] === "--http") {
    console.log(sql(String.raw`\i tests/assistant/http.pg17.sql
\i tests/assistant/staff-delivery-schema.pg17.sql`));
    const { httpFixture } = await import("./http-fixture.mjs");
    await httpFixture({root,password,port,sql});
  } else if (process.argv[2] === "--dispatch") {
    console.log(sql(String.raw`\i tests/assistant/dispatch.pg17.sql`));
    const club = "'92000000-0000-4000-8000-000000000001'";
    const claim = "SELECT public.assistant_claim_reply(" + club + ",117)->>'key';";
    sql("SET ROLE service_role; SELECT public.assistant_queue_reply(" + club + ",'117:4',77,'vi','[]',true);");
    const worker = spawn("psql", [
      "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
      "-U", "vp_fixture", "-d", "vp_ai_00",
    ], { cwd: root, windowsHide: true, env: { ...env, PGPASSWORD: password }, timeout: 15000 });
    const done = new Promise((resolve, reject) => {
      worker.on("error", reject);
      worker.on("close", resolve);
    });
    try {
      worker.stdin.write("BEGIN; SET ROLE service_role; " + claim + "\n");
      const [chunk] = await Promise.race([
        import("node:events").then(({once}) => once(worker.stdout, "data")),
        done.then(() => { throw Error("first worker failed"); }),
      ]);
      if (String(chunk).trim() !== "117:4") throw Error("missing claim");
      if (sql("SET statement_timeout=2000; SET ROLE service_role; " + claim).trim()) throw Error("second claim");
    } finally {
      worker.stdin.end("COMMIT;\n");
      if (await done !== 0) throw Error("claim commit failed");
    }
    ctl("restart");
    if (sql("SET ROLE service_role; " + claim).trim() ||
        sql("SELECT state FROM public.assistant_replies WHERE event_key='117:4';").trim() !== "sending") {
      throw Error("ambiguous send replayed");
    }
    console.log("PASS overlapping workers and restart during delivery");
  } else if (process.argv[2] === "--knowledge") {
    console.log(sql(String.raw`\i tests/assistant/knowledge.pg17.sql`));
  } else {
    console.log(sql(String.raw`\i tests/assistant/cashier-events.pg17.sql`));
    ctl("restart");
    console.log(sql(String.raw`\i tests/assistant/verify-events.pg17.sql`));
    // Load the exact operator check from source. Migration 44 independently
    // verifies its catalog fingerprint before it creates either reader.
    const contract = readFileSync(join(root, "supabase/migrations/20270113000011_floor_table_control_v3_final_contract.sql"), "utf8");
    const operators = contract.match(/CREATE OR REPLACE FUNCTION floor_private\.floor_table_v3_actor_is_tournament_operator\([\s\S]*?\$\$;/g);
    if (operators?.length !== 1) throw Error("floor operator contract changed");
    const transactionResults = [];
    const recordTransactions = output => {
      for (const line of output.split(/\r?\n/)) {
        if (line.startsWith("SUPPORT_CHECKS=")) transactionResults.push(line);
        else if (line) console.log(line);
      }
    };
    recordTransactions(sql([
      "CREATE SCHEMA floor_private;",
      operators[0],
      ...(["--food-http","--food-flow-http","--keep-bundle-http","--ticket-http","--ticket-scope-http","--ticket-service-http","--trip-http","--trip-loss-http","--trip-switch-http","--registration-link-race","--food-stock"].includes(process.argv[2]) ? ["\\set food_http 1", "SET fixture.food_http='on';"] : []),
      String.raw`\i tests/assistant/current-seat.pg17.sql`,
    ].join("\n")));
    if (process.argv[2] === "--food-stock") {
      const { raceFoodStock } = await import("./food-stock-race.mjs");
      await raceFoodStock({sql,port,env,password});
    } else if(process.argv[2]==="--registration-link-race"){
      sql(String.raw`\i tests/assistant/trip-http.pg17.sql`);
      const {registrationLinkRace}=await import("./registration-link-race.mjs");
      await registrationLinkRace({sql,root,env,password,port});
    } else if(["--food-http","--food-flow-http","--keep-bundle-http","--ticket-http","--ticket-scope-http","--ticket-service-http","--trip-http","--trip-loss-http","--trip-switch-http"].includes(process.argv[2])){
      if (process.argv[2] === "--trip-loss-http") sql(String.raw`\i supabase/pending-migrations/20270129000081_assistant_split_room_guard.sql
\i supabase/pending-migrations/20270130000077_assistant_sold_out.sql`);
      const food=sql("SELECT upper(reference_code) FROM public.tournament_registrations WHERE status='confirmed' AND club_id='92000000-0000-4000-8000-000000000001';").trim();
      if(!/^VINREG[A-Z0-9]{8}$/.test(food)) throw Error("missing test registration");
      const {httpFixture}=await import("./http-fixture.mjs");
      const keepBundle = process.argv[2] === "--keep-bundle-http";
      if (keepBundle) sql(String.raw`\i tests/assistant/keep-bundle.pg17.sql`);
      const trip = process.argv[2] === "--trip-switch-http" ? "switch" : process.argv[2] === "--trip-loss-http" ? "loss" : process.argv[2] === "--trip-http";
      if (trip) sql(String.raw`\i tests/assistant/trip-http.pg17.sql`);
      if (trip || keepBundle) sql(String.raw`\i supabase/pending-migrations/20270130000014_assistant_quote_ticket.sql`);
      await httpFixture({root,password,port,sql,food,keepBundle,trip,mealFlow:process.argv[2]==="--food-flow-http",ticketMode: process.argv[2] === "--ticket-scope-http" ? "scope" : process.argv[2] === "--ticket-service-http" ? "service" : process.argv[2] === "--ticket-http"});
    } else {
    if(process.argv[2]==="--reentry" || process.argv[2]==="--reentry-http" || process.argv[2]==="--reentry-bundle-http"){
      // Function-only fixture. Production migration guards are not run or changed.
      const source=readFileSync(join(root,"supabase/migrations/20270128000115_cashier_server_priced_reentry_v1.sql"),"utf8");
      const fn=source.slice(source.indexOf("CREATE FUNCTION public.cashier_create_app_reentry_v1"),source.lastIndexOf("COMMIT;"));
      if(!fn.startsWith("CREATE FUNCTION"))throw Error("missing reentry contract");
      recordTransactions(sql([
        "CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,jsonb_build_object('role',auth.role())) $$;",
        fn,
        String.raw`\i tests/assistant/reentry.pg17.sql`
      ].join("\n")));
    }
    const club = "92000000-0000-4000-8000-000000000001";
    const quote = sql(`
      INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
      VALUES('${club}','91000000-0000-4000-8000-000000000002',111,81,now()-interval '1 minute');
      UPDATE public.tournaments SET free_rake_slots=2 WHERE club_id='${club}';
      SELECT public.assistant_register_quote('${club}',111,81,id,99,floor(extract(epoch FROM now()))::bigint)->>'id'
      FROM public.tournaments WHERE club_id='${club}';
    `).trim();
    if(!/^[a-f0-9-]{36}$/.test(quote)) throw Error("missing race quote");
    if(process.argv[2]==="--reentry"){
      const { overlappingTransactions }=await import("./journey-race.mjs");
      const overlap=overlappingTransactions({sql,port,env,password});
      const [journey,registration]=sql(`
        WITH slot AS (INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
          VALUES('${club}',gen_random_uuid(),'ride','Race',now()+interval '1 day',1,80) RETURNING id)
        SELECT public.assistant_journey_quote('${club}',111,81,107,floor(extract(epoch FROM now()))::bigint,ARRAY[slot.id])->>'id',
          public.assistant_register_quote('${club}',111,81,t.id,108,floor(extract(epoch FROM now()))::bigint)->>'id'
        FROM slot CROSS JOIN public.tournaments t WHERE t.club_id='${club}';
      `).trim().split("|");
      if(!journey||!registration) throw Error("missing bundle race quotes");
      const [preview,stale]=await overlap(
        `SET ROLE service_role; SELECT public.assistant_bundle_preview('${club}',111,81,'${journey}','${registration}',NULL);`,
        `SET ROLE service_role; SELECT public.assistant_register_confirm('${club}',111,81,'${registration}');`
      );
      if(preview.read().id!==journey||stale.read().status!=="BUNDLED"||stale.read().id!==journey||
        sql(`SELECT registration_id IS NULL FROM public.assistant_registration_quotes WHERE id='${registration}';`).trim()!=="t")
        throw Error("concurrent standalone registration");
      const [cancel,late]=await overlap(
        `SET ROLE service_role; SELECT public.assistant_bundle_cancel('${club}',111,81,'${journey}');`,
        `SET ROLE service_role; SELECT public.assistant_bundle_confirm('${club}',111,81,'${journey}');`
      );
      if(cancel.read().status!=="CANCELLED" || JSON.stringify(cancel.read())!==JSON.stringify(late.read()) ||
        sql(`SELECT public.assistant_register_confirm('${club}',111,81,'${registration}')->>'status',
          public.assistant_journey_confirm('${club}',111,81,'${journey}')->>'status',
          (SELECT sum(reserved) FROM public.assistant_inventory WHERE club_id='${club}');`).trim()!=="BUNDLED|CANCELLED|0")
        throw Error("cancelled bundle replay");
      console.log("PASS cancellation blocked simultaneous bundle confirm and stale standalone callbacks");
      console.log("PASS standalone confirmation waited for bundle assembly and did not register");
    }
    const confirm = "public.assistant_register_confirm('" + club + "',111,81,'" + quote + "')";
    const worker = spawn("psql", [
      "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
      "-U", "vp_fixture", "-d", "vp_ai_00",
    ], { cwd: root, windowsHide: true, env: { ...env, PGPASSWORD: password }, timeout: 15000 });
    const done = new Promise((resolve, reject) => {
      worker.on("error", reject);
      worker.on("close", resolve);
    });
    let reference;
    try {
      const {once}=await import("node:events");
      const started=once(worker.stdout,"data");
      worker.stdin.write("BEGIN; SET ROLE service_role; SELECT "+confirm+"->>'reference';\n");
      const [chunk]=await Promise.race([started,done.then(()=>{throw Error("first confirmation failed")})]);
      reference=String(chunk).trim();
      if(!/^VINREG[A-F0-9]{8}$/.test(reference))throw Error("unexpected reference");
      sql("SET ROLE service_role; SET lock_timeout='250ms'; DO $$ BEGIN PERFORM "+confirm+
        "; RAISE EXCEPTION 'duplicate did not serialize'; EXCEPTION WHEN lock_not_available THEN NULL; END $$;");
    } finally {
      worker.stdin.end("COMMIT;\n");
      if(await done!==0)throw Error("confirmation commit");
    }
    if(sql("SET ROLE service_role; SELECT "+confirm+"->>'reference';").trim()!==reference||
      sql("SELECT count(*),max(t.free_rake_used) FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id WHERE t.club_id='"+club+"' AND r.used_free_rake;").trim()!=="2|2")
      throw Error("race conservation");
    const reentryBundle=process.argv[2]==="--reentry-bundle-http";
    const reentryHttp=reentryBundle || process.argv[2]==="--reentry-http";
    if(process.argv[2]==="--register-http" || reentryHttp){
      const registration=sql("INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001',12,81,now()-interval '1 minute'); SELECT id FROM public.tournaments WHERE club_id='92000000-0000-4000-8000-000000000002';").trim();
      const {httpFixture}=await import("./http-fixture.mjs");
      if(reentryHttp)sql(`
        UPDATE public.tournaments SET free_rake_slots=5 WHERE id='${registration}';
        INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status)
          VALUES ('${registration}','91000000-0000-4000-8000-000000000001',1,'online','busted');`);
      sql(String.raw`\i supabase/pending-migrations/20270130000014_assistant_quote_ticket.sql`);
      const definitions = () => sql("SELECT pg_get_functiondef(oid),proacl,proowner FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('assistant_register_options','assistant_reentry_options','assistant_register_quote','assistant_reentry_quote') ORDER BY proname");
      const beforeZone = definitions();
      sql(String.raw`ALTER TABLE public.club_settings ADD COLUMN timezone text;
INSERT INTO public.club_settings(club_id,timezone) VALUES
 ('92000000-0000-4000-8000-000000000001','Asia/Tokyo'),
 ('92000000-0000-4000-8000-000000000002','Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
\i supabase/pending-migrations/20270130000094_assistant_registration_zone.sql`);
      await httpFixture({root,password,port,sql,registration,reentryHttp,reentryBundle});
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000094_assistant_registration_zone.sql`);
      if (definitions() !== beforeZone) throw Error("registration clock rollback");
      console.log("PASS registration list, quote and expiry use club B time, four definitions and grants restored");
      sql(String.raw`\i supabase/pending-migrations/ROLLBACK_20270130000014_assistant_quote_ticket.sql`);
      if (sql("SELECT to_regprocedure('public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean)') IS NULL").trim() !== "t")
        throw Error("quote ticket rollback");
      console.log("PASS removed read-only quote lookup");
    }
    console.log("PASS concurrent confirm, retry and one additional free-rake slot");
    if (process.argv[2] === "--reentry") {
      writeSupportChecks("transactions",transactionResults.join("\n"),[...supportIds(181,50),...supportIds(271,30)]);
    }
    }
  }
} finally {
  ctl("stop");
}
