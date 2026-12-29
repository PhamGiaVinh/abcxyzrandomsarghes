// Exercise the independent audit on copies of the pinned local TEST evidence.
// node tests/assistant/acceptance-checks.local.mjs <local-evidence-root>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkRecovery, checkTransactions, checkJourney, checkTenant, checkCrm, checkSla } from "./acceptance-checks.mjs";

const pins = JSON.parse(readFileSync(new URL("./acceptance-evidence.json", import.meta.url)));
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
