// Exercise the independent audit on copies of the pinned local TEST evidence.
// node tests/assistant/acceptance-checks.local.mjs <local-evidence-root>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkRecovery, checkTransactions, checkJourney, checkTenant, checkCrm, checkSla } from "./acceptance-checks.mjs";

import Papa from "papaparse";
import { managementFile, traceJourneys, traceRetestedCases } from "./acceptance-journeys.mjs";
import { traceOwnerAndCrm } from "./acceptance-owner-crm.mjs";

const pins = JSON.parse(readFileSync(new URL("./acceptance-evidence.json", import.meta.url)));
const windowPath = Object.keys(pins).find(p => p.endsWith("/owner-windows.json"));
const days = JSON.parse(readFileSync(join(process.argv[2],windowPath))).map(({original:r}) =>
  [r.timezone,r.day,r.start,(Date.parse(r.endExclusive)-Date.parse(r.start))/3600000]);

test("Retested cases keep individual receipts separate from shared Owner checks", () => {
  const files=new Map(Object.keys(pins).filter(p=>/tap03-|qloss-|mealpath-|observe07-|cohort07f-service|kpi04-|again04read-|qseat04g-|edt04h-|retry05-food-flow/.test(p))
    .map(p=>[p,readFileSync(join(process.argv[2],p),"utf8")]));
  const refs=traceRetestedCases(files);
  assert.equal(refs.size,116);
  assert.equal(refs.get("T026").direct.length,3);
  assert.equal(refs.get("T019").direct.length,1);
  assert.equal(refs.get("T180").shared.length,14);
  assert.equal(refs.get("T180").cohort.shared.length,21);
  assert.equal(refs.get("T026").cohort.direct.length,3);
  assert.equal(refs.get("T203").cohort,undefined);
  assert.equal(refs.get("T203").revision.slice(0,9),"22995b3bb");
  for(const id of ["T203","T207"]) assert.equal(refs.get(id).refresh.shared.length,5);
  for(const id of ["T203","T207"]) assert.equal(refs.get(id).confirmation.shared.length,13);
  assert.equal(refs.get("T207").shared.length,14);
  assert.equal(refs.get("T279").shared.length,4);
  assert.equal(refs.has("T210"),false);
  for (const [prefix,before,after] of [
    ["cohort07f-service","T026 vi feedback","T026 en feedback"],
    ["cohort07f-service","invitations 390","ratings 390"],
    ["cohort07f-service","ratings 820","ratings 1440"],
    ["cohort07f-service","one late star among 13","one late star among 12"],
    ["observe07","T026 vi feedback","T026 en feedback"],
    ["observe07","reopen-7 820","club-open 820"],
    ["edt04h-register","edited pending receipt, paid","edited pending receipt, revoked"],
    ["edt04h-reentry","replacement pending receipt, relinked","replacement pending receipt, paid"],
    ["edt04h-register","2 each from refreshed","3 each from refreshed"],
    ["qseat04g-register","paid status tap","cancelled status tap"],
    ["qseat04g-reentry","relinked status tap","revoked status tap"],
    ["again04read-register","no Cashier change","unexpected change"],
    ["again04read-register","relinked after restart","paid after restart"],
    ["again04read-reentry","3 from recovery","2 from recovery"],
    ["retry05-food","T279 meal rpc","T279 meal webhook"],
    ["retry05-food","no lookup credit","credited lookup"],
    ["retry05-food","one original account","two accounts"],
  ]) {
    const copy=new Map(files),path=[...files.keys()].find(p=>p.includes(prefix));
    assert(files.get(path).includes(before),before);
    copy.set(path,files.get(path).replace(before,after));
    assert.throws(()=>traceRetestedCases(copy),assert.AssertionError);
  }
});

test("Journey trace verifies language, source, replay and management revision", () => {
  const matrix=Papa.parse(readFileSync(new URL("./acceptance.csv",import.meta.url),"utf8"),
    {header:true,skipEmptyLines:true}).data;
  const files=new Map(Object.keys(pins).filter(p=>/meal05-food-flow|joined01-|recover05-|bunread05-|rideagain05-|service04-|again0[45]-pg-|matched04-pg-|location05-final-pg-|compact05-pg-|pages05-pg-|four05-pg-|choice06-pg-|unlink06-pg-|vote07-windows|invite07c-browser2|reach06-|guard-reminder-|management-eafa2e89a/.test(p))
    .map(p=>[p,readFileSync(join(process.argv[2],p),"utf8")]));
  const refs=traceJourneys(files,matrix,days);
  assert.equal(refs.size,114);
  assert.deepEqual(refs.get("T436").map(r=>r.revision),["23e48eda3"]);
  for(const id of ["T433","T434","T435"]) assert.deepEqual(refs.get(id).map(r=>r.revision),["b92b928d9"]);
  for(const id of ["T237","T238"]) assert.deepEqual(refs.get(id).map(r=>r.revision),["58548572d","8b17ad87a","d3c5b5bb5","e1b5c8a63","a2e353007",...(id==="T237"?["3475d474b"]:[])]);
  for(const id of ["T279","T287"]) assert.equal(refs.get(id).at(-1).revision,"5584466d9");
  assert.equal(refs.get("T005").length,2);
  assert.deepEqual(refs.get("T392").map(r=>r.revision),["77c7e4fa8","5d6a49294","1f66807d3","87ddf9691","eafa2e89a"]);
  assert.equal(refs.get("T184").at(-2).revision,"87ddf9691");
  for(const id of ["T181","T184","T185","T236","T237","T276","T277","T278","T282","T288","T289"])
    assert.equal(refs.get(id).at(-1).revision,"3475d474b");
  assert.deepEqual(refs.get("T398").map(r=>r.revision),["eafa2e89a","1804efd99","a75a2592e","1601a39c4"]);
  for (const incomplete of [days.slice(0,-1),days.toReversed()]) {
    assert.throws(()=>traceJourneys(files,matrix,incomplete),assert.AssertionError);
  }
  const absent = new Map(files);
  absent.delete([...files.keys()].find(p=>p.includes("again05-pg")));
  assert.throws(()=>traceJourneys(absent,matrix,days),/again05-pg/);
  for(const [prefix,before,after] of [
    ["joined01-pg","T005 vi","T005 en"],
    ["joined01-regress","joined public questions ko","joined public questions ja"],
    ["recover05","three stable lookup receipts","one receipt"],
    ["rideagain05","private retry after restart","missing retry"],
    ["bunread05","exact order IDs after restart","missing order"],
    ["bunread05","one original lookup receipt","two receipts"],
    ["service04","one account, 30 ticket","two accounts, 30 ticket"],
    ["again04-pg","33 ticket and 4 food","32 ticket and 4 food"],
    ["again05-pg","33 ticket and 7 food","33 ticket and 4 food"],
    ["unlink06-pg","no delivery after restart","delivery after restart"],
    ["unlink06-pg","one accepted account","two accepted accounts"],
    ["choice06-pg","cannot revive","revives"],
    ["choice06-pg","suppressed peer excluded","suppressed peer counted"],
    ["choice06-pg","no resend after restart","resent after restart"],
    ["four05-pg","one paid meal","two paid meals"],
    ["four05-pg","four order IDs","three order IDs"],
    ["four05-pg","two Cashier receipts","one Cashier receipt"],
    ["four05-pg","no replay after both restarts","replayed"],
    ["pages05-pg","stops order nine","continues sending"],
    ["pages05-pg","inventory unchanged","inventory changed"],
    ["compact05-pg","15 confirmed, 1 sold out","16 confirmed, 0 sold out"],
    ["compact05-pg","1200000 VND","1280000 VND"],
    ["location05-final-pg","seat 4 response discarded","seat 4 response displayed"],
    ["location05-final-pg","move to seat 6","move to seat 4"],
    ["matched04-pg","12 stable receipts","13 stable receipts"],
    ["matched04-pg","45 ticket and 7 food","44 ticket and 8 food"],
    ["matched04-pg","1,000,000 VND","999,999 VND"],
    ["invite07c-browser2","T429 America/New_York 25 following 1440","T429 America/New_York 25 original 1440"],
    ["invite07c-browser2","T395 Asia/Ho_Chi_Minh 24 original 390","T395 Asia/Ho_Chi_Minh 24 original 820"],
    ["vote07-windows","America/New_York 25 2/3","America/New_York 24 2/3"],
    ["reach06","group excluded","group counted"],
    ["guard-reminder","V1 fallback","no fallback"],
  ]){
    const path=[...files.keys()].find(p=>p.includes(prefix));
    const copy=new Map(files);
    copy.set(path,files.get(path).replace(before,after));
    assert.throws(()=>traceJourneys(copy,matrix,days),assert.AssertionError,prefix);
  }
  const claim=JSON.parse(files.get(managementFile));
  for(const change of [{revision:2},{checks:claim.checks.filter(k=>k!=="group")},{delivery:"live"}]){
    const copy=new Map(files);
    copy.set(managementFile,JSON.stringify({...claim,...change}));
    assert.throws(()=>traceJourneys(copy,matrix,days),assert.AssertionError);
  }
});

test("Owner and CRM trace rejects missing or duplicate markers and missing group photos", () => {

  const files = new Map(Object.keys(pins).filter(p => /windows-web-|crm-all-|\.png$/.test(p))
    .map(p => [p,p.endsWith(".png") ? null : readFileSync(join(process.argv[2],p),"utf8")]));
  const refs = traceOwnerAndCrm(files,days);
  assert.equal(refs.get("T391").line,refs.get("T396").line);
  assert.notEqual(refs.get("T397").line,refs.get("T398").line);
  assert.match(refs.get("T434").layer,/PT409/);
  assert.doesNotMatch(refs.get("T446").layer,/Chromium/);
  for (const id of ["T391","T397","T398","T434","T446","T460"]) {
    const {path,line,photo} = refs.get(id);
    const source = files.get(path);
    const marker = source.split(/\r?\n/)[Number(line.slice(1))-1];
    for (const wrong of [source.replace(marker,""),source+"\n"+marker]) {
      assert.throws(() => traceOwnerAndCrm(new Map(files).set(path,wrong),days),assert.AssertionError);
    }
    if (photo) {
      const copy = new Map(files);
      copy.delete(photo);
      assert.throws(() => traceOwnerAndCrm(copy,days),assert.AssertionError);
    }
  }
  assert.throws(() => traceOwnerAndCrm(files,days.toReversed()),assert.AssertionError);
});

function sample(name) {
  const path = Object.keys(pins).find(p => p.endsWith("/"+name+"-checks.json"));
  return JSON.parse(readFileSync(join(process.argv[2],path)));
}
const recovery = sample("recovery");
const transactions = sample("transactions");
test("all 120 saved results agree with fixture rules", () => {
  checkRecovery(recovery);
  checkTransactions(transactions);
});
for (const [id,change] of [
  ["T351",r=>r.mode="opposite"], ["T354",r=>r.status="CANCELLED"],
  ["T355",r=>r.confirmedTotal=0], ["T367",r=>r.stock.pop()],
  ["T375",r=>r.orders[1]=r.orders[0]], ["T376",r=>r.orders[0]=recovery.T351.orders[0]],
  ["T383",r=>r.confirmedTotal=580], ["T385",r=>r.id=recovery.T384.id],
  ["T388",r=>r.stock[2]=1], ["T390",r=>r.orders.push(recovery.T351.orders[0])],
]) test(id+" rejects changed recovery outcome",()=>{
  const copy=structuredClone(recovery);
  change(copy[id]);
  assert.throws(()=>checkRecovery(copy),new RegExp(id));
});
for (const [id,wrong] of [
  ["T182",{payment:"partial",received:"400000",remaining:"600001"}],
  ["T184",{...transactions.T184.observed,remaining:"1000000"}],
  ["T185",{...transactions.T185.observed,seatNumber:5}],
  ["T195",{...transactions.T195.observed,telegram:"current"}],
  ["T204",{pending:2,rakeUsed:1}], ["T215",{rakeUsed:1,reserved:2,reentries:1}],
  ["T223",true],["T277",2],["T281",{unexpected:true}],
  ["T288",{location:"review",coordinates:true}],["T300",{staff:"current",player:"review"}],
]) test(id+" rejects altered financial, access or location evidence",()=>{
  const copy=structuredClone(transactions);
  copy[id].observed=wrong;
  assert.throws(()=>checkTransactions(copy),new RegExp(id));
});
test("missing scenarios cannot be replaced by unrelated entries",()=>{
  const copy=structuredClone(transactions);
  copy.T231=copy.T230;
  delete copy.T230;
  assert.throws(()=>checkTransactions(copy),/T230/);
});

for (const [name,check,changes] of [
  ["journey",checkJourney,[
    ["T237",r=>r.T237=r.T236.order],["T238",r=>r.T238.total=1080],
    ["T260",r=>r.T260=r.T254],["T262",r=>r.T262.ride=r.T233.id],
    ["T267",r=>r.T267.stock[0]--],["T270",r=>r.T270.results.forEach(o=>o.status="CONFIRMED")],
  ]],
  ["tenant",checkTenant,[
    ["T301",r=>r[0].observed="disabled"],["T303",r=>r[2].probe=r[1].probe],
    ["T349",r=>r[48].observed="allowed"],
  ]],
  ["crm",checkCrm,[
    ["T435",r=>r.T435.observed.old=true],["T459",r=>r.T459.observed.oldInbound=true],
    ["T460",r=>r.T460.observed.audits=0],
  ]],
  ["sla",checkSla,[["T448",r=>r.T448.observed=r.T447.observed]]],
]) {
  const original=sample(name);
  test(name+" saved outcomes",()=>check(original));
  for (const [id,change] of changes) test(id+" rejects inconsistent "+name+" outcome",()=>{
    const copy=structuredClone(original);
    change(copy);
    assert.throws(()=>check(copy),new RegExp(id));
  });
}
