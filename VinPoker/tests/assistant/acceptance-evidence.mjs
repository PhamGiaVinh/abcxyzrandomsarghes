// Offline reconciliation only. No DB connections, test replay or UAT status writes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { gzipSync } from "node:zlib";
import { managementFile, traceJourneys, traceRetestedCases } from "./acceptance-journeys.mjs";
import { traceOwnerAndCrm } from "./acceptance-owner-crm.mjs";
import { checkTransactions, checkRecovery, checkJourney, checkTenant, checkCrm, checkSla } from "./acceptance-checks.mjs";

const validators = new Map([
  ["transactions-checks.json",checkTransactions], ["recovery-checks.json",checkRecovery],
  ["journey-checks.json",checkJourney], ["tenant-checks.json",checkTenant],
  ["crm-checks.json",checkCrm], ["sla-checks.json",checkSla],
]);

const [root, output] = process.argv.slice(2);
assert(root && output, "Supply the local evidence root and a NEW output CSV path");
const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const matrix = Papa.parse(read("acceptance.csv"), { header: true, skipEmptyLines: true });
assert.deepEqual(matrix.errors, []);
assert.equal(matrix.data.length, 500);
const pins = JSON.parse(read("acceptance-evidence.json"));
const files = new Map();
for (const [path, sha] of Object.entries(pins)) {
  const data = readFileSync(join(root, path));
  assert.equal(createHash("sha256").update(data).digest("hex"), sha, path);
  files.set(path, path.endsWith(".png") ? null : data.toString("utf8"));
}

const records = new Map();
function add(id, path, pointer, layer, shared = "") {
  assert.match(id, /^T\d{3}$/);
  assert(!records.has(id), "Duplicate " + id);
  records.set(id, { path, pointer, layer, shared });
}
function log(prefix, checks) {
  const paths = [...files.keys()].filter(path => path.split("/").at(-1).startsWith(prefix));
  assert.equal(paths.length, 1, prefix);
  for (const check of checks) assert(files.get(paths[0]).includes(check), check);
  return paths[0];
}
// Keep validating the original browser and archived fixtures independently.
log("thread-web-", ["PASS 52 accepted events, 12 intake IDs", "PASS owner delivery once, 12 peers",
  "PASS owner intake costs, six sources, late adjustment, protected prior version at 390/820/1440",
  "PASS per-intake costs, no hold, historical evidence and rollback"]);
log("schedule-archive-", ["PASS T489-T500 12 consented handoffs, 12 refusals",
  "PASS 12 protected staff deliveries", "12 linked receipts and zero AI resolutions"]);
const topic = log("topic-http-", [
  "PASS club 1 six locales, 26 replies", "PASS club 2 six locales, 26 replies",
  "PASS 52 accepted events, 12 intake IDs", "12 peers served in support, 13 queued",
  "6 independent requests, 3 confirmed and 3 open", "PASS per-intake costs",
]);
const handoff = log("handoff-20261230104518", [
  "PASS T489-T500 12 consented handoffs, 12 refusals", "PASS 12 protected staff deliveries",
  "12 linked receipts and zero AI resolutions", "PASS blocked stale take after return 99 to 100",
]);
// Service-language assertions ran alongside the transport tests. Count them
// once and retain their own file and line, including the exact suite header.
for (const faq of [
  log("faq-current-", ["ok | 261 passed | 0 failed"]),
  log("registry-service-", ["ok | 106 passed | 0 failed"]),
]) {
  let suite;
  for (const [index, line] of files.get(faq).split(/\r?\n/).entries()) {
    const header = line.match(/^running \d+ tests? from \.\/(\w+_test\.ts)$/);
    if (header) suite = header[1];
    const id = line.match(/^(T\d{3}) /)?.[1];
    if (!id) continue;
    const n = Number(id.slice(1));
    assert(n >= 1 && n <= 180 || n >= 461 && n <= 500, id);
    assert.match(line, / \.\.\. ok \([^)]+\)$/, id);
    const slot = (n - 1) % 30 + 1;
    const switched = n <= 180 && [7, 12].includes(slot);
    const expected = switched ? "conversation_test.ts" : matrix.data[n - 1]["Tệp kiểm thử"].split(" + ")[0];
    assert.equal(suite, expected, id);
    if (n <= 180) assert(line.split(" ").includes(matrix.data[n - 1]["Điều kiện TEST"].split(" ")[0]), id);
    add(id, faq, "L" + (index + 1), "Deno", switched ? topic : n >= 489 ? handoff : "");
  }
}
assert.equal(records.size, 220);
// Supplement the original Deno lines and earlier topic transitions without adding IDs.
const dialog = log("dialog-", ["PASS 72 conversation outcomes, 54 context receipts, 6 locales, two clubs"]);
const calendar = log("calmatrix-", ["PASS 36 calendar outcomes, 6 locales, two clubs"]);
const service = log("svcflow-", ["PASS 72 service outcomes, 108 receipts, 12 waiting cases, 6 locales"]);
const turns = new Map();
for (const [path,lo,hi] of [[dialog,1,12],[calendar,13,18],[service,19,30]]) {
  for (const [i,line] of files.get(path).split(/\r?\n/).entries()) {
    const match = /^PASS (T\d{3}) (\S+) webhook and replay$/.exec(line);
    if (!match) continue;
    const [,id,locale] = match;
    const n = Number(id.slice(1)), slot = (n-1)%30+1;
    assert(n >= 1 && n <= 180 && slot >= lo && slot <= hi && !turns.has(id), id);
    assert.equal(matrix.data[n-1]["Điều kiện TEST"].split(" ")[0], locale, id);
    assert.equal(records.get(id)?.layer, "Deno", id);
    turns.set(id,{path,line:"L"+(i+1)});
  }
}
assert.equal(turns.size,180);

// Preserve the unit result and require both club decisions plus the PG17 source checks.
function qualityLines(path, first, last, current) {
  const lines=files.get(path).split(/\r?\n/);
  const all=[];
  for (let n=first; n<=last; n++) {
    const id="T"+n;
    assert.equal(records.get(id)?.layer,"Deno",id);
    const locale=matrix.data[n-1]["Thao tác"].split(" · ")[0];
    const expected=["offer","decision"].flatMap(phase=>[1,2].map(club=>
      n<489 ? "PASS "+id+" selector "+phase+" club "+club+" replay suppressed"
        : "PASS "+id+" "+locale+" "+phase+" club "+club+" no model, replay suppressed"));
    expected.push(n<489 ? "PASS "+id+" both clubs, FAQ unchanged, consent and Owner cost source verified"
      : "PASS "+id+" "+locale+" consent, refusal, staff receipt and Owner day checked");
    all.push(...expected);
    const pointers=expected.map(item=>{
      const i=lines.indexOf(item);
      assert(i>=0 && i===lines.lastIndexOf(item), item);
      return "L"+(i+1);
    });
    if(current) {
      assert(!turns.has(id),id);
      turns.set(id,{path,line:pointers.join(", ")});
    }
  }
  assert.deepEqual(lines.filter(line=>/^PASS T\d{3} /.test(line)).sort(),all.sort());
}
qualityLines(log("selectorflow-",[]),475,488,false);
qualityLines(log("kbflow-http-",[]),461,488,true);
qualityLines(log("kbflow-handoff-",["PASS T489-T500 12 consented handoffs, 12 refusals",
  "PASS 12 protected staff deliveries", "12 linked receipts and zero AI resolutions"]),489,500,false);
const handoffs = log("handoff-pg-20270101131712",[
  "PASS T489-T500 12 consented handoffs, 12 refusals", "PASS 12 protected staff deliveries",
  "12 linked receipts and zero AI resolutions",
  "PASS owner delivery once with 12 new, 10 closed, 2 waiting including carryover, 1 assigned",
]);
qualityLines(handoffs,489,500,true);
const handoffLines = files.get(handoffs).split(/\r?\n/);
const screens = ["case-staff","backlog"].flatMap(group=>[390,820,1440].map(width=>{
  const line = "PASS revision and list after login "+group+" "+width;
  const i = handoffLines.indexOf(line);
  assert(i>=0 && i===handoffLines.lastIndexOf(line),line);
  return "L"+(i+1);
})).join(", ");
assert.equal(turns.size,220);
const ticketTrace = log("tickettrace-http-",["PASS protected Telegram ticket: partial, paid waiting",
  "PASS receipt refunded vi en zh-CN ja ko th"]);
const ticketLines = files.get(ticketTrace).split(/\r?\n/);
const outcomes = ["unverified","partial","refunded","waiting","original",
  ...Array(10).fill("review restored original")];
for (const [offset,state] of outcomes.entries()) {
  const id = "T"+(181+offset);
  const expected = "PASS "+id+" ticket webhook "+state;
  const line = ticketLines.indexOf(expected);
  assert(line>=0 && line===ticketLines.lastIndexOf(expected) && !turns.has(id), id);
  assert.equal(matrix.data[180+offset]["Bộ chạy"],"--reentry + --ticket-http");
  turns.set(id,{path:ticketTrace,line:"L"+(line+1)});
}
assert.equal(ticketLines.filter(line=>/^PASS T\d{3} /.test(line)).length,15);
assert.equal(turns.size,235);
function registrationTrace(prefix, mode, cases, markers = ["PASS concurrent private Telegram confirmation and Cashier receipt",
    "PASS "+mode+" Owner snapshot, 3 accepted button lookups", "PASS removed read-only quote lookup"]) {
  const path = log(prefix,markers);
  const lines = files.get(path).split(/\r?\n/);
  assert.equal(lines.filter(l => /^PASS T\d{3} registration webhook /.test(l)).length,cases.length);
  for (const [n,label] of cases) {
    const id = "T"+n, expected = "PASS "+id+" registration webhook "+label;
    const line = lines.indexOf(expected);
    assert(line>=0 && line===lines.lastIndexOf(expected) && !turns.has(id),id);
    assert.equal(matrix.data[n-1]["Bộ chạy"],"--reentry + --"+mode+"-http");
    turns.set(id,{path,line:"L"+(line+1)});
  }
}
const registrationSql = new Map();
for (const [id,mode,prefix,expected] of [
  ["T196","register","qloss-first-","browser roles excluded from both confirmations"],
  ["T207","reentry","qloss-again-","wrong mode leaves webhook quote unused"],
]) {
  const path = log(prefix,["PASS "+mode+" two lost Cashier responses recovered with two reads and no extra confirmation"]);
  const lines = files.get(path).split(/\r?\n/);
  const marker = "PASS "+id+" registration SQL "+expected;
  const line = lines.indexOf(marker);
  assert(line>=0 && line===lines.lastIndexOf(marker),id);
  assert.equal(matrix.data[Number(id.slice(1))-1]["Bộ chạy"],"--reentry + --"+mode+"-http");
  registrationSql.set(id,{path,line:"L"+(line+1)});
}
registrationTrace("qloss-first-","register",[
  [197,"foreign tournament withheld"],[198,"same quote and price after replay"],
  [199,"different chat denied"],[200,"preview leaves Cashier unchanged"],
  [201,"changed fee rejected"],[202,"expired quote rejected"],
  [203,"concurrent confirmations share one updated receipt"],
  [204,"one pending registration and unchanged waiver count"],
  [205,"revoked retry withheld prior receipt"],
]);
registrationTrace("qloss-again-","reentry",[
  [206,"active entry denied"],[208,"late registration closed"],[209,"changed source entry rejected"],
]);
assert.equal(turns.size,247);
registrationTrace("rebundle-http-","reentry-bundle",[
  [210,"multiple quotes require clarification"],[211,"one active quote and room with total"],
  [212,"standalone redirected to bundle"],[213,"concurrent replay shares one receipt"],
  [214,"recovered room and full price from second entry"],[215,"one room one reentry unchanged rake and movements"],
],["PASS removed read-only quote lookup"]);
assert.equal(turns.size,253);
const ticketApi = new Map();
const scopePath = log("tscope-http-",["PASS Owner six accepted tickets one account unchanged Cashier"]);
const scopeLines = files.get(scopePath).split(/\r?\n/);
const scopeLabels = [
  "cancelled without refund","bound reply and three exclusions","no coordinates without proof",
  "current session and seat agree","actor denied without coordinates","actor denied without coordinates",
  "prior seat rejected and new seat shown","owner excluded from personal view","closed session suppresses seat",
  "unlinked receipt withheld","future timestamp rejected","malformed code requests correction",
  "unknown code withheld","no timestamp no ticket","prior binding unavailable after relink",
];
assert.equal(scopeLines.filter(l=>/^PASS T\d{3} ticket /.test(l)).length,scopeLabels.length);
scopeLabels.forEach((label,i)=>{
  const n=216+i, id="T"+n, apiOnly=[220,221,223].includes(n);
  const expected="PASS "+id+" ticket "+(apiOnly?"rpc":"webhook")+" "+label;
  const line=scopeLines.indexOf(expected);
  assert(line>=0 && line===scopeLines.lastIndexOf(expected) && !turns.has(id),id);
  assert.equal(matrix.data[n-1]["Bộ chạy"],"--reentry + --ticket-scope-http");
  (apiOnly?ticketApi:turns).set(id,{path:scopePath,line:"L"+(line+1)});
});
assert.equal(turns.size,265);
assert.equal(ticketApi.size,3);
const journeyPath = log("etaflow-http-",[
  "PASS recent list after restart recovered identical partial receipt and stock",
  "PASS private booking, concurrent retries, stored receipt, inventory and status via PostgREST",
  "PASS recent journey scope, stale request, revoke, fresh link and rollback",
]);
const journeyLines = files.get(journeyPath).split(/\r?\n/);
const bookingLabels = [
  "other club slot refused","three linked slots only","identical preview one quote",
  "private preview restored","other chat no preview or confirmation","ride receipt after lost response",
  "repeat read preserves receipt after restart","two nights retained after lost response and sold out ride",
  "empty menu without sale","exactly three additional reservations",
  "changed room price requires review","repeated expired lookup unchanged",
  "expired confirmation offers fresh quote","duplicate night requests reselection",
  "missing slot requests reselection","empty selection prompts guest","future menu refused",
  "menu before link refused","departed ride refused","inconsistent check-in times refused",
  "missing middle night refused","renamed nonconsecutive room refused",
];
assert.equal(journeyLines.filter(l=>/^PASS T\d{3} journey webhook /.test(l)).length,bookingLabels.length);
bookingLabels.forEach((label,i)=>{
  const id="T"+(231+i), marker="PASS "+id+" journey webhook "+label;
  const line=journeyLines.indexOf(marker);
  assert(line>=0 && line===journeyLines.lastIndexOf(marker) && !turns.has(id),id);
  assert.equal(matrix.data[230+i]["Bộ chạy"],"--journey + --journey-http");
  turns.set(id,{path:journeyPath,line:"L"+(line+1)});
});
assert.equal(turns.size,287);
const dispatchApi = new Map();
const arrivalLabels = [
  "other chat withheld","one unconfirmed arrival draft","draft absent from pickup list and manifest",
  "other club denied","replayed consent one current arrival","edited and superseded consent refused",
  "previous ETA retained until new consent","revised ETA confirmed for same ride",
  "only latest arrival flagged for review","manifest agrees without moving pickup",
  "pending cancellation retains ride","approved cancellation releases one ride and removes arrival",
];
assert.equal(journeyLines.filter(l=>/^PASS T\d{3} arrival /.test(l)).length,arrivalLabels.length);
arrivalLabels.forEach((label,i)=>{
  const n=253+i, id="T"+n, apiOnly=[255,256,259,261,262].includes(n);
  const marker="PASS "+id+" arrival "+(apiOnly?"rpc":"webhook")+" "+label;
  const line=journeyLines.indexOf(marker);
  assert(line>=0 && line===journeyLines.lastIndexOf(marker) && !turns.has(id),id);
  assert.equal(matrix.data[n-1]["Bộ chạy"],"--journey + --journey-http");
  (apiOnly?dispatchApi:turns).set(id,{path:journeyPath,line:"L"+(line+1)});
});
assert.equal(turns.size,294);
assert.equal(dispatchApi.size,5);

const mealPath=log("mealpath-http-20270101125122",["PASS one synthetic food order across customer staff and kitchen"]);
const mealLines=files.get(mealPath).split(/\r?\n/);
const mealApi=new Map();
const mealMarkers=[
  "PASS T271 meal webhook no menu without Floor proof",
  "PASS T272 meal webhook empty menu and scoped recipe availability",
  "PASS T273 meal webhook another chat withheld quote and order",
  "PASS T274 meal webhook price change and shared ingredient shortage refused",
  "PASS T275 meal webhook expired quote offers fresh menu",
  "PASS T276 meal webhook cash receipt matches order and total",
  "PASS T277 meal webhook two lost responses and replay retain one pending order",
  "PASS T278 meal webhook private pending receipt at current seat",
  "PASS T279 meal rpc staff sees location without total",
  "PASS T280 meal rpc other club cannot read destination",
  "PASS T281 meal rpc pending order absent from kitchen",
  "PASS T282 meal rpc paid order ready for kitchen at verified seat",
  "PASS T283 meal rpc other club cannot read kitchen",
  "PASS T284 meal webhook ordering off hides menu",
  "PASS T285 meal webhook old quote refused after move",
  "PASS T286 meal webhook old ticket menu withheld",
  "PASS T287 meal rpc staff must verify new destination",
  "PASS T288 meal webhook customer sees paid status without stale coordinates",
  "PASS T289 meal rpc kitchen must verify destination",
  "PASS T290 meal rpc shipped order removed from kitchen",
  "PASS T291 meal webhook delivered receipt without destination",
  "PASS T292 meal webhook unlink hides lookup and confirmation replay",
  "PASS T293 meal webhook changed seat hides both destinations",
  "PASS T294 meal webhook changed table hides both destinations",
  "PASS T295 meal webhook changed QR hides both destinations",
  "PASS T296 meal webhook revoked QR hides both destinations",
  "PASS T297 meal webhook inactive QR hides both destinations",
  "PASS T298 meal webhook missing seat hides both destinations",
  "PASS T299 meal webhook missing table hides both destinations",
  "PASS T300 meal webhook missing QR hides both destinations"
];
assert.equal(mealLines.filter(l=>/^PASS T\d{3} meal /.test(l)).length,30);
mealMarkers.forEach((marker,i)=>{
  const n=271+i,id="T"+n,apiOnly=[279,280,281,282,283,287,289,290].includes(n);
  const line=mealLines.indexOf(marker);
  assert(marker.startsWith("PASS "+id+" meal "+(apiOnly?"rpc ":"webhook ")) &&
    line>=0 && line===mealLines.lastIndexOf(marker) && !turns.has(id),id);
  assert.equal(matrix.data[n-1]["Bộ chạy"],"--reentry + --food-flow-http");
  (apiOnly?mealApi:turns).set(id,{path:mealPath,line:"L"+(line+1)});
});
assert.equal(turns.size,316);
assert.equal(mealApi.size,8);

// The original PG run is still the primary evidence. Bind each subsequent
// private webhook observation to its own 40-case run, not the old UUIDs.
const recoveryHttp=log("restore40-http-",[
  "PASS 40 protected lookups and 80 terminal callbacks after restart, journeys and inventory unchanged",
]);
function linkedChecks(run,name) {
  const lines=files.get(run).replaceAll("\\","/").split(/\r?\n/);
  const [folder,...extra]=lines.filter(l=>l.startsWith("Isolated evidence: ")).map(l=>l.slice("Isolated evidence: ".length));
  assert(folder && !extra.length,run);
  const output=folder+"/"+name+"-checks.json";
  assert.equal(lines.filter(l=>l===output).length,1,run);
  const matches=[...files.keys()].filter(p=>output.endsWith("/"+p));
  assert.equal(matches.length,1,run);
  return matches[0];
}
const historyLog=log("older05-history-",[
  "PASS eight protected history pages across restarts, five unique journeys per page",
  "PASS equal expiry, newer row, stale time, peer, club, stop and new link",
  "PASS 40 protected lookups and 80 terminal callbacks after restart, journeys and inventory unchanged",
]);
const historyFile=linkedChecks(historyLog,"recovery");
const historyChecks=JSON.parse(files.get(historyFile));
checkRecovery(historyChecks);
const historyLines=files.get(historyLog).split(/\r?\n/);
const pages=new Map();
for(const [i,line] of historyLines.entries()){
  const hit=/^PASS (T\d{3}) history page ([1-8]) restored (CONFIRMED|CANCELLED) stock unchanged$/.exec(line);
  if(!hit)continue;
  const [,id,page,status]=hit;
  const sample=historyChecks[id];
  assert(!pages.has(id) && sample && sample.status===status,id);
  const marker=["PASS",id,"recovery webhook",sample.op,sample.mode,sample.nights,sample.rides,status,sample.confirmedTotal??"none"].join(" ");
  assert.equal(historyLines[i+1],marker,id);
  pages.set(id,{page,line:"L"+(i+1)+"–L"+(i+2)});
}
assert.equal(pages.size,40);
for(let n=1;n<=8;n++)assert.equal([...pages.values()].filter(p=>Number(p.page)===n).length,5);

const recoveryFile=linkedChecks(recoveryHttp,"recovery");
const httpCases=JSON.parse(files.get(recoveryFile));
checkRecovery(httpCases);
const recovered=files.get(recoveryHttp).split(/\r?\n/);
assert.equal(recovered.filter(l=>/^PASS T\d{3} recovery webhook /.test(l)).length,40);
for (const [id,row] of Object.entries(httpCases)) {
  const marker=["PASS",id,"recovery webhook",row.op,row.mode,row.nights,row.rides,row.status,row.confirmedTotal??"none"].join(" ");
  const line=recovered.indexOf(marker);
  assert(line>=0 && line===recovered.lastIndexOf(marker) && !turns.has(id),id);
  assert.equal(matrix.data[Number(id.slice(1))-1]["Bộ chạy"],"--recovery + --recovery-http");
  turns.set(id,{path:recoveryHttp,line:"L"+(line+1)});
}
assert.equal(turns.size,356);

const raceHttp=log("triprace-http-",["PASS six race outcomes matched private reads and dispatch"]);
const raceFile=linkedChecks(raceHttp,"journey");
checkJourney(JSON.parse(files.get(raceFile)));
const raceLines=files.get(raceHttp).split(/\r?\n/);
const raceChecks=[
  "dispatch rpc withdrawn ETA absent in both lock orders",
  "journey race webhook declined room and ride retained",
  "journey race webhook cancelled room and active ride",
  "journey race webhook both revoked peers withheld",
  "journey race webhook cancelled confirmed and bundle only",
  "journey race webhook one winner and two sold out items",
];
raceChecks.forEach((message,i)=>{
  const id="T"+(265+i), marker="PASS "+id+" "+message;
  const line=raceLines.indexOf(marker);
  assert(line>=0 && line===raceLines.lastIndexOf(marker) && !turns.has(id) && !dispatchApi.has(id),id);
  assert.equal(matrix.data[264+i]["Bộ chạy"],"--journey + --journey-race-http");
  (i===0?dispatchApi:turns).set(id,{path:raceHttp,line:"L"+(line+1)});
});
assert.equal(turns.size,361);
assert.equal(dispatchApi.size,6);

// Eight distinct assertions per frozen Owner day. Check actual outputs independently of SQL.
const days = [
  ["Asia/Ho_Chi_Minh", "2024-01-02", "2024-01-01T23:00Z", 24],
  ["Asia/Kathmandu", "2024-01-02", "2024-01-02T00:15Z", 24],
  ["Pacific/Kiritimati", "2024-01-02", "2024-01-01T16:00Z", 24],
  ["America/New_York", "2024-03-09", "2024-03-09T11:00Z", 23],
  ["America/New_York", "2024-11-02", "2024-11-02T10:00Z", 25],
];
function checkWindow({ n, original: r, reread, following: next }, i, path) {
  assert.equal(n, 391 + i * 8);
  const [zone, date, start, hours] = days[i];
  function check(offset, field, actual, expected) {
    const id = "T" + (n + offset);
    assert.deepEqual(actual, expected, id + " " + field);
    add(id, path, "[" + i + "] " + field, "PG17 · đối chiếu lại số liệu");
  }
  const hi = Date.parse(start) + hours * 3600000;
  check(0, "original.start/endExclusive", [r.timezone, r.day, Date.parse(r.start), Date.parse(r.endExclusive)],
    [zone, date, Date.parse(start), hi]);
  check(1, "original.activity.contacts", r.activity.contacts, ["991:1", "991:3"]);
  check(2, "original.activity.answers/unconfirmed", [r.activity.answers, r.activity.unconfirmed], [["991:1", "991:2"], ["991:3"]]);
  check(3, "original.quality.vi", r.quality, {vi: {answers:2, offers:0, clarifications:0, resolved:1,
    unresolved:0, medianMs:2500, timed:2, events:["991:1", "991:2"]}});
  check(4, "original.invitations", r.invitations, {sent:["991:1","991:2","991:5"], unknown:[],
    confirmed:["991:1"], unresolved:[], rated:["991:1","991:5"]});
  check(5, "original.feedback", r.feedback, {resolved:["991:1"], unresolved:[], ratings:{"991:1":5,"991:5":2}, csat:3.5});
  check(6, "following.activity.contacts/feedback", [next.day, Date.parse(next.start), next.activity.contacts, next.feedback],
    [new Date(Date.parse(date) + 86400000).toISOString().slice(0,10), hi, ["991:4"],
      {resolved:[], unresolved:["991:2"], ratings:{"991:2":1}, csat:1}]);
  check(7, "reread = original", reread, r);
}

for (const [path, text] of files) {
  if (!path.endsWith(".json") || path===managementFile || path===historyFile || path===recoveryFile || path===raceFile) continue;
  const rows = JSON.parse(text);
  if (path.endsWith("/owner-windows.json")) {
    assert.equal(rows.length, days.length);
    rows.forEach((row, i) => checkWindow(row, i, path));
    continue;
  }
  const name = path.split("/").at(-1);
  const validate = validators.get(name);
  assert(validate, "Unexpected or duplicate evidence file " + name);
  validate(rows);
  validators.delete(name);
  for (const [key, row] of Object.entries(rows)) {
    const id = Array.isArray(rows) ? "T" + row.n : key;
    assert(row != null && JSON.stringify(row) !== "{}", id);
    add(id, path, Array.isArray(rows) ? "[" + key + "]" : key, "PG17 · đối chiếu kết quả đã lưu");
  }
}
assert.equal(validators.size, 0);
assert.equal(records.size, 500);
const ownerAndCrm=traceOwnerAndCrm(files,days);
const journeys=traceJourneys(files,matrix.data,days);
// Additional service probes never replace the original two-source or withdrawal cases.
const serviceDay=log("tap03-service-",[
  "PASS 72 service outcomes, 6 joined and 6 partial checks, 126 receipts, 18 waiting cases, 6 locales",
  "PASS 30 webhook votes, 12 resolved, 6 unresolved, 12 ratings, CSAT 3.5 by event",
  "PASS service sources 72 peers, 84 requests, 12 verified, 0 unknown, 54 open, 18 staff including 3 closed, 3 assigned, 12 waiting plus 1 carried",
  "PASS Owner V1, 69 known open requests, 16 outstanding tickets, 5 revision links and delivery replay",
]);
const serviceLines=files.get(serviceDay).split(/\r?\n/);
const serviceEvidence=new Map();
const tapLine=expected=>{
  const i=serviceLines.indexOf(expected);
  assert(i>=0 && serviceLines.lastIndexOf(expected)===i,expected);
  return "L"+(i+1);
};
for(let lang=0;lang<6;lang++) for(let slot=19;slot<=30;slot++){
  const n=lang*30+slot,id="T"+String(n).padStart(3,"0");
  const locale=matrix.data[n-1]["Điều kiện TEST"].split(" ")[0];
  const prefix="PASS "+id+" "+locale+" ";
  const base=30000+n*10;
  const lines=[tapLine(prefix+"webhook and replay")];
  const keys=["716:"+base];
  if(slot===26 || slot===30){
    lines.push(tapLine(prefix+(slot===26?"room, menu and policy with replay":
      "withdrawn room, retained menu and policy, consent and replay")));
    keys.push("716:"+(base+4));
  }
  const votes=({25:"yes,5",26:"yes",27:"no,2"})[slot];
  const feedback=votes?tapLine(prefix+"feedback "+(slot===26?base+4:base)+" "+votes+
    " replay and changed choice retained first"):"";
  serviceEvidence.set(id,{lines:lines.join(", "),keys:keys.join(", "),feedback});
}
assert.equal(serviceEvidence.size,72);
assert.equal(serviceLines.filter(line=>/^PASS T\d{3} /.test(line)).length,102);

const retested=traceRetestedCases(files);
const result = matrix.data.map((row, i) => {
  const id = "T" + String(i + 1).padStart(3, "0");
  assert.equal(row["Mã"], id);
  const {path, pointer, layer, shared} = records.get(id);
  const detail=ownerAndCrm.get(id);
  const probe=serviceEvidence.get(id);
  const later=retested.get(id);
  const extra=journeys.get(id)??[];
  const claim=extra.some(r=>r.revision==="eafa2e89a")?managementFile:"";
  const ref = row["Tham chiếu bằng chứng"];
  if (path.endsWith(".json")) assert(path.endsWith(ref), id);
  assert(row.UAT?.trim(), id);
  return { ...row, "Lớp bằng chứng":layer, "Tệp":path, "Vị trí":pointer,
    "SHA256":pins[path], "Bằng chứng nhóm":shared, "SHA256 nhóm":pins[shared] ?? "",
    "Kiểm tra Owner và CRM":detail?.layer??"", "Revision bổ sung":detail?.revision??"",
    "Log Owner và CRM":detail?.path??"", "Dòng Owner và CRM":detail?.line??"",
    "SHA256 log Owner và CRM":pins[detail?.path]??"",
    "Ảnh của nhóm kiểm thử":detail?.photo??"", "SHA256 ảnh nhóm":pins[detail?.photo]??"",
    "Revision CSKH đến Owner":probe?"c631c4a5030c99047c0ef1594fb48f0fc090865e":"",
    "Log CSKH đến Owner":probe?serviceDay:"","SHA256 CSKH đến Owner":probe?pins[serviceDay]:"",
    "Tin yêu cầu TEST":probe?.keys??"","Dòng yêu cầu TEST":probe?.lines??"",
    "Dòng phản hồi qua nút":probe?.feedback??"",
    "Webhook hội thoại":turns.get(id)?.path??"", "Dòng webhook":turns.get(id)?.line??"",
    "SHA256 webhook":turns.has(id)?pins[turns.get(id).path]:"",
    "Trang lịch sử TEST":pages.get(id)?.page??"",
    "Revision lịch sử":pages.has(id)?"1931a234bdafa8520afbd3d2fa6c89bae1aed2be":"",
    "Webhook lịch sử mô phỏng":pages.has(id)?historyLog:"","Dòng lịch sử":pages.get(id)?.line??"",
    "SHA256 lịch sử":pages.has(id)?pins[historyLog]:"",
    "Kết quả PG17 lịch sử":pages.has(id)?historyFile:"","SHA256 PG17 lịch sử":pages.has(id)?pins[historyFile]:"",
    "Đối chiếu đơn sau khởi động lại":turns.get(id)?.path===recoveryHttp?recoveryFile:"",
    "SHA256 đơn sau khởi động lại":turns.get(id)?.path===recoveryHttp?pins[recoveryFile]:"",
    "Đối chiếu đồng thời":(turns.get(id)??dispatchApi.get(id))?.path===raceHttp?raceFile:"",
    "SHA256 đồng thời":(turns.get(id)??dispatchApi.get(id))?.path===raceHttp?pins[raceFile]:"",
    "Dòng nhóm chuyển người và tồn trên web":turns.get(id)?.path===handoffs?screens:"",
    "API vé riêng":ticketApi.get(id)?.path??"", "Dòng API vé":ticketApi.get(id)?.line??"",
    "SHA256 API vé":ticketApi.has(id)?pins[scopePath]:"",
    "API điều phối":dispatchApi.get(id)?.path??"", "Dòng API điều phối":dispatchApi.get(id)?.line??"",
    "SHA256 API điều phối":dispatchApi.has(id)?pins[dispatchApi.get(id).path]:"",
    "API F&B":mealApi.get(id)?.path??"", "Dòng API F&B":mealApi.get(id)?.line??"",
    "SHA256 API F&B":mealApi.has(id)?pins[mealPath]:"",
    "SQL đăng ký":registrationSql.get(id)?.path??"", "Dòng SQL đăng ký":registrationSql.get(id)?.line??"",
    "SHA256 SQL đăng ký":registrationSql.has(id)?pins[registrationSql.get(id).path]:"",
    "Kiểm tra liên quan":extra.map(r=>r.layer).join("\n"),
    "Revision liên quan":extra.map(r=>r.revision).join("\n"),
    "Tệp và dòng liên quan":extra.map(r=>r.path+" · "+r.line).join("\n"),
    "SHA256 liên quan":extra.map(r=>pins[r.path]).join("\n"),
    "Revision kiểm thử bổ sung":later?.revision??"", "Log kiểm thử bổ sung":later?.path??"",
    "SHA256 kiểm thử bổ sung":pins[later?.path]??"", "Dòng riêng từng mã":later?.direct.join(", ")??"",
    "Dòng dùng chung cả bộ thử":later?.shared.join(", ")??"",
    "Revision biên nhận xác nhận và tin thay thế":later?.confirmation?.revision??"",
    "Log biên nhận xác nhận và tin thay thế":later?.confirmation?.path??"",
    "SHA256 biên nhận xác nhận và tin thay thế":pins[later?.confirmation?.path]??"",
    "Dòng riêng biên nhận xác nhận và tin thay thế":later?.confirmation?.direct.join(", ")??"",
    "Dòng chung biên nhận xác nhận và tin thay thế":later?.confirmation?.shared.join(", ")??"",
    "Revision tra lại từ biên nhận":later?.refresh?.revision??"",
    "Log tra lại từ biên nhận":later?.refresh?.path??"",
    "SHA256 tra lại từ biên nhận":pins[later?.refresh?.path]??"",
    "Dòng riêng tra lại từ biên nhận":later?.refresh?.direct.join(", ")??"",
    "Dòng chung tra lại từ biên nhận":later?.refresh?.shared.join(", ")??"",
    "Revision đối chiếu khảo sát":later?.cohort?.revision??"",
    "Log đối chiếu khảo sát":later?.cohort?.path??"",
    "SHA256 đối chiếu khảo sát":pins[later?.cohort?.path]??"",
    "Dòng riêng trong lần đối chiếu khảo sát":later?.cohort?.direct.join(", ")??"",
    "Dòng chung khảo sát và bản tin":later?.cohort?.shared.join(", ")??"",
    "Bản tin quản lý mô phỏng":claim,"SHA256 bản tin":pins[claim]??"" };
});
const csv="\uFEFF" + Papa.unparse(result, {escapeFormulae:true});
writeFileSync(output, output.endsWith(".csv.gz") ? gzipSync(csv) : csv, {flag:"wx"});
console.log("Evidence references", result.length, "shared supplements", result.filter(r=>r["Bằng chứng nhóm"]).length,
  "UAT", Object.fromEntries(Object.entries(Object.groupBy(result, r=>r.UAT)).map(([key, rows])=>[key, rows.length])));
