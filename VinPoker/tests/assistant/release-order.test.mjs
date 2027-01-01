import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { reviewSequence } from "./release-order.mjs";

const root = fileURLToPath(new URL("../../supabase/", import.meta.url));
const dir = join(root,"pending-migrations");
const files = readdirSync(dir);
const catalog = readdirSync(join(root,"migrations"));
const digest = name => createHash("sha256").update(readFileSync(join(dir,name),"utf8").replaceAll("\r\n","\n")).digest("hex");

test("targeted archive sequence never mixes replacement, activation or rollback", () => {
  const plan = reviewSequence(files,catalog,digest);
  const staged = [...plan.base,...plan.extensions];
  assert.equal(staged.length,271);
  assert.equal(new Set(staged).size,271);
  assert.deepEqual(staged.slice(81,84).map(x=>x.slice(8,14)),["000084","000111","000086"]);
  assert.deepEqual(plan.activations.map(x=>x.slice(8,14)),["000106","000107"]);
  assert.deepEqual(plan.excluded.map(x=>x.slice(8,14)),["000017","000048","000085"]);
  assert.deepEqual(plan.rollbacks,plan.extensions.toReversed().map(file=>"ROLLBACK_"+file));
  assert.ok([...plan.activations,...plan.excluded,...plan.rollbacks].every(x=>!staged.includes(x)));
});
for(const [before,after] of [
  ["20270130000112_assistant_tour_dealer_days.sql","20270130000113_assistant_overnight_pt.sql"],
  ["20270130000113_assistant_overnight_pt.sql","20270130000114_assistant_delayed_pt.sql"],
])test(after+" guard matches both reader bodies and rollback restores the original",()=>{
  const read=name=>readFileSync(join(dir,name),"utf8").replaceAll("\r\n","\n");
  const body=sql=>sql.split("AS $$")[1].split("$$;")[0];
  const previous=read(before);
  const current=read(after);
  const restored=read("ROLLBACK_"+after);
  for(const [source,target] of [[previous,current],[current,restored]]){
    assert.ok(target.includes("DO $$ BEGIN") && target.includes("END $$;"));
    assert.ok(target.includes(createHash("sha256").update(body(source)).digest("hex")));
  }
  assert.equal(body(previous),body(restored));
});
test("reject missing, duplicate, renamed, changed, promoted and unreviewed SQL", () => {
  const one = files.find(f=>f.startsWith("20270129000111_"));
  for (const input of [
    files.filter(f=>f!==one),
    files.filter(f=>!f.startsWith("ROLLBACK_20270130000015_")),
    [...files,"20270129000111_extra.sql"],
    [...files,"20270130000089_next.sql"],
    files.map(f=>f===one?one.replace("private","other"):f),
  ]) assert.throws(()=>reviewSequence(input,catalog,digest),/inventory/);
  assert.throws(()=>reviewSequence(files,[...catalog,"20270129000111_different.sql"],digest),/collision/);
  assert.throws(()=>reviewSequence(files,catalog,f=>f===one?"0".repeat(64):digest(f)),/digest/);
});
