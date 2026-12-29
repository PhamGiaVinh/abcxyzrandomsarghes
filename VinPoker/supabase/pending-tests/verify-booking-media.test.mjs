import { spawnSync } from "node:child_process";
import { rmSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
