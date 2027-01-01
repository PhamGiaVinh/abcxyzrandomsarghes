import { spawnSync } from "node:child_process";
import { rmSync, renameSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyBatch } from "./verify-booking-media.mjs";

const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const bytes = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const row = {
  club: id(1), chat: id(51), sender: id(61), message: id(108),
  oldFile: id(81) + ".png", newFile: id(82) + ".png", bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
};
const batch = [row];
const valid = () => bytes;
test("reads only the bound sender and chat, verifies an independent private copy", () => {
  const calls = [];
  const read = (...args) => { calls.push(args); return bytes; };
  assert.deepEqual(verifyBatch(batch, read), { verified: 1, bytes: bytes.length });
  assert.deepEqual(calls, [
    ["chat-uploads", row.sender, row.chat, row.oldFile],
    ["chat-private-v1", row.sender, "booking", row.chat, row.newFile],
  ]);
  assert.deepEqual(verifyBatch(batch, valid), verifyBatch(batch, valid));
});
for (const [name, change] of Object.entries({
  path: { oldFile: "../receipt.png" }, external: { newFile: "https://fixture.invalid/private.png" },
  extension: { newFile: id(82)+".jpg" }, reused: { newFile: row.oldFile },
  sender: { sender: null }, chat: { chat: "../" }, missing: { club: "" },
  digest: { sha256: "0".repeat(64) }, wrongSize: { bytes: 9 }, oversized: { bytes: 10485761 },
})) test("rejects " + name, () => assert.throws(() => verifyBatch([{...row,...change}], valid)));
test("rejects substitution even with identical byte count, including both copies replaced", () => {
  const altered = Buffer.from(bytes); altered[15] ^= 1;
  for (const side of ["chat-uploads","chat-private-v1","both"])
    assert.throws(() => verifyBatch(batch, bucket => side === "both" || bucket === side ? altered : bytes));
});
test("refuses duplicate bindings and incomplete or unbounded batches", () => {
  const second = {...row,message:id(109),oldFile:id(83)+".png",newFile:id(84)+".png"};
  for (const field of ["message","oldFile","newFile"])
    assert.throws(() => verifyBatch([row,{...second,[field]:row[field]}],valid));
  assert.throws(() => verifyBatch([],valid));
  assert.throws(() => verifyBatch(Array(51).fill(row),valid));
  assert.throws(() => verifyBatch([row,second],(...parts)=>parts.includes(second.newFile)?null:bytes));
  assert.equal(verifyBatch([row,second],valid).verified,2);
});

test("offline command reads actual exports, logs counts only and fails closed on a partial copy", t => {
  const root = mkdtempSync(join(tmpdir(), "vb-media-"));
  // Only synthetic data created under this test's dedicated directory.
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const from = join(root, "chat-uploads", row.sender, row.chat);
  const to = join(root, "chat-private-v1", row.sender, "booking", row.chat);
  for (const dir of [from,to]) mkdirSync(dir, {recursive:true});
  writeFileSync(join(root, "manifest.json"), JSON.stringify(batch));
  writeFileSync(join(from,row.oldFile), bytes);
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL("./verify-booking-media.mjs", import.meta.url))],
    { cwd:root, encoding:"utf8" });
  for (const content of [null, bytes.subarray(1)]) {
    if (content) writeFileSync(join(to,row.newFile),content);
    const failed = run();
    assert.equal(failed.status,1);
    assert.equal(failed.stdout,"");
    assert.equal(failed.stderr.trim(),"booking_media_verification_failed");
  }
  writeFileSync(join(to,row.newFile),bytes);
  const complete = run();
  assert.equal(complete.status,0);
  assert.equal(complete.stderr,"");
  assert.deepEqual(JSON.parse(complete.stdout),{verified:1,bytes:bytes.length});
});

test("supports timestamp names only on the historical public side", () => {
  const oldFile = "1770000000000.png";
  assert.equal(verifyBatch([{...row,oldFile}],valid).verified,1);
  for (const bad of ["0.png","0000000000000.png","1770000000000.svg","1770000000000.png/extra"])
    assert.throws(() => verifyBatch([{...row,oldFile:bad}],valid));
  assert.throws(() => verifyBatch([{...row,newFile:oldFile}],valid));
});

test("multi-batch verification binds the whole reviewed set without logging partial success", t => {
  const root = mkdtempSync(join(tmpdir(), "booking-review-"));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const manifests = join(root, "manifests");
  mkdirSync(manifests);
  const from = join(root, "chat-uploads", row.sender, row.chat);
  const to = join(root, "chat-private-v1", row.sender, "booking", row.chat);
  for (const dir of [from, to]) mkdirSync(dir, {recursive:true});
  const items = Array.from({length:51}, (_, i) => ({
    ...row, message:id(1000+i), oldFile:id(2000+i)+".png", newFile:id(3000+i)+".png",
  }));
  for (const item of items) {
    writeFileSync(join(from,item.oldFile), bytes);
    writeFileSync(join(to,item.newFile), bytes);
  }
  const put = (number, records) => writeFileSync(join(manifests,number+".json"),JSON.stringify(records));
  const run = (...args) => spawnSync(process.execPath,
    [fileURLToPath(new URL("./verify-booking-media.mjs", import.meta.url)),...args],
    {cwd:root,encoding:"utf8"});
  const expected = ["--batches","2","--messages","51"];
  function reject(...args) {
    const result = run(...args);
    assert.equal(result.status,1);
    assert.equal(result.stdout,"");
    assert.equal(result.stderr.trim(),"booking_media_verification_failed");
  }
  put(1,items.slice(0,50));
  reject(...expected);
  const last = items[50];
  put(2,[last]);
  const success = run(...expected);
  assert.equal(success.status,0);
  assert.equal(success.stderr,"");
  assert.deepEqual(JSON.parse(success.stdout),{verified:51,bytes:51*bytes.length});
  reject("--batches","2","--messages","50");
  reject("--batches","1","--messages","50");
  reject("--batches","2");
  for (const key of ["message","oldFile","newFile"]) {
    put(2,[{...last,[key]:items[0][key]}]);
    reject(...expected);
  }
  put(2,[{...last,club:id(2)}]);
  reject(...expected);
  put(2,[last]);
  writeFileSync(join(to,last.newFile),Buffer.alloc(bytes.length));
  reject(...expected);
  writeFileSync(join(to,last.newFile),bytes);
  renameSync(join(manifests,"2.json"),join(manifests,"3.json"));
  reject(...expected);
  renameSync(join(manifests,"3.json"),join(manifests,"2.json"));
  put(3,[]);
  reject(...expected);
  writeFileSync(join(root,"manifest.json"),JSON.stringify([last]));
  reject();
  renameSync(manifests,join(root,"archived"));
  reject("--unknown");
  assert.equal(run().status,0);
});
