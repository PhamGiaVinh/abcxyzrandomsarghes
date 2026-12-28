import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "vp-ai-00-"));
const data = join(dir, "pgdata");
const password = randomBytes(32).toString("hex");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
const port = "56483";
function run(program, args, input, client = false) {
  const result = spawnSync(program, args, {
    cwd: root, input, encoding: "utf8", windowsHide: true,
    stdio: program === "pg_ctl" ? "ignore" : "pipe",
    env: client ? { ...env, PGPASSWORD: password } : env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(program + " failed: " + (result.stderr ?? "").replaceAll(password, "[hidden]"));
  return result.stdout;
}
const sql = (query, db = "vp_ai_00") => run("psql", [
  "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port,
  "-U", "vp_fixture", "-d", db,
], query, true);
const ctl = action => run("pg_ctl", ["-D", data, "-w", "-l", join(dir, "postgres.log"), action]);
if (!run("initdb", ["--version"]).includes(" 17.")) throw Error("PostgreSQL 17 required");
console.log("Isolated evidence:", dir);
const bootstrap = join(dir, "bootstrap");
writeFileSync(bootstrap, password, {flag: "wx", mode: 0o600});
try {
  run("initdb", ["-D", data, "-U", "vp_fixture", "-A", "scram-sha-256", "--pwfile=" + bootstrap,
  "--encoding=UTF8", "--locale=C", "-c", "listen_addresses=127.0.0.1", "-c", "port=" + port]);
} finally {
  unlinkSync(bootstrap);
}
ctl("start");
try {
  sql("CREATE DATABASE vp_ai_00;", "postgres");
  console.log(sql(String.raw`\i tests/assistant/cashier-events.pg17.sql`));
  ctl("restart");
  console.log(sql(String.raw`\i tests/assistant/verify-events.pg17.sql`));
} finally {
  ctl("stop");
}
