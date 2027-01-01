// Offline only. Run in a restricted, read-only, independently exported snapshot.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const maxBytes = 10485760;

function check(ok) {
  if (!ok) throw new Error("booking_media_verification_failed");
}

export function verifyBatch(rows, read) {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 50);
  const seen = new Set();
  let total = 0;
  for (const {club, chat, sender, message, oldFile, newFile, bytes, sha256} of rows) {
    for (const key of [club, chat, sender, message]) check(typeof key === "string" && uuid.test(key));
    check(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= maxBytes);
    check(typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256));
    for (const file of [oldFile, newFile]) {
      check(typeof file === "string" && /[.](png|jpg)$/.test(file));
      const stem = file.slice(0, -4);
      check(uuid.test(stem) || (file === oldFile && /^[1-9][0-9]{12}$/.test(stem)));
    }
    check(oldFile.slice(-4) === newFile.slice(-4));
    for (const key of [message, sender + "/" + chat + "/" + oldFile, sender + "/" + chat + "/" + newFile]) {
      check(!seen.has(key));
      seen.add(key);
    }
    for (const parts of [
      ["chat-uploads", sender, chat, oldFile],
      ["chat-private-v1", sender, "booking", chat, newFile],
    ]) {
      const buf = read(...parts);
      check(Buffer.isBuffer(buf) && buf.length === bytes);
      check(createHash("sha256").update(buf).digest("hex") === sha256);
    }
    total += bytes;
  }
  return {verified: rows.length, bytes: total};
}

function readSnapshot(...parts) {
  let path = ".";
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    const meta = lstatSync(path);
    if (i < parts.length - 1) check(meta.isDirectory());
    else check(meta.isFile() && meta.nlink === 1 && meta.size <= maxBytes);
  }
  return readFileSync(path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const meta = lstatSync("manifest.json");
    check(meta.isFile() && meta.size <= 65536);
    const rows = JSON.parse(readFileSync("manifest.json", "utf8"));
    console.log(JSON.stringify(verifyBatch(rows, readSnapshot)));
  } catch {
    // Paths, private identifiers, file contents and hashes must not reach operator logs.
    console.error("booking_media_verification_failed");
    process.exitCode = 1;
  }
}
