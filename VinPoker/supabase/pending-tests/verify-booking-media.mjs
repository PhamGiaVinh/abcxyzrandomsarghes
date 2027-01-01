// Offline only. Run in a restricted, read-only, independently exported snapshot.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const maxBytes = 10485760;

function check(ok) {
  if (!ok) throw new Error("booking_media_verification_failed");
}

export function verifyBatch(rows, read) {
  return verifySet([rows], read);
}

function verifySet(batches, read) {
  const seen = new Set();
  const clubs = new Map();
  let verified = 0, bytes = 0;
  for (const rows of batches) {
    bytes += verifyRows(rows, read, seen, clubs);
    verified += rows.length;
  }
  return {verified, bytes};
}

function verifyRows(rows, read, seen, clubs) {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 50);
  let total = 0;
  for (const {club, chat, sender, message, oldFile, newFile, bytes, sha256} of rows) {
    for (const key of [club, chat, sender, message]) check(typeof key === "string" && uuid.test(key));
    check(!clubs.has(chat) || clubs.get(chat) === club);
    clubs.set(chat, club);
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
  return total;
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

function readManifest(path) {
  const meta = lstatSync(path);
  check(meta.isFile() && meta.nlink === 1 && meta.size <= 65536);
  return JSON.parse(readFileSync(path, "utf8"));
}

function* manifests(args) {
  if (!args.length) {
    check(!lstatSync("manifests", {throwIfNoEntry:false}));
    yield readManifest("manifest.json");
    return;
  }
  check(args.length === 4 && args[0] === "--batches" && args[2] === "--messages");
  for (const count of [args[1], args[3]]) {
    check(/^[1-9][0-9]*$/.test(count) && Number.isSafeInteger(Number(count)));
  }
  check(!lstatSync("manifest.json", {throwIfNoEntry:false}) && lstatSync("manifests").isDirectory());
  const files = new Set(readdirSync("manifests"));
  check(files.size === Number(args[1]));
  for (let n = 1; n <= files.size; n++) {
    const name = n + ".json";
    check(files.has(name));
    yield readManifest(join("manifests", name));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const result = verifySet(manifests(args), readSnapshot);
    if (args.length) check(result.verified === Number(args[3]));
    console.log(JSON.stringify(result));
  } catch {
    // Paths, private identifiers, file contents and hashes must not reach operator logs.
    console.error("booking_media_verification_failed");
    process.exitCode = 1;
  }
}
