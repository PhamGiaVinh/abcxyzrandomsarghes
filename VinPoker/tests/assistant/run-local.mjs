import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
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
  if (process.argv[2] === "--knowledge") {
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
    console.log(sql([
      "CREATE SCHEMA floor_private;",
      operators[0],
      String.raw`\i tests/assistant/current-seat.pg17.sql`,
    ].join("\n")));
  }
} finally {
  ctl("stop");
}
