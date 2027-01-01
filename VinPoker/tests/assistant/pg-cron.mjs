import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { httpFixture } from "./http-fixture.mjs";

// Called only by run-local.mjs on its own newly initialized cluster.
export async function verifyCron({ root, port, sql }) {
  const deadline = Date.now() + 17 * 60_000;
  async function waitUntil(query, description) {
    while (Date.now() < deadline) {
      if (sql("SELECT count(*) FROM cron.job_run_details WHERE status='failed'").trim() !== "0") {
        throw Error("scheduled SQL failed");
      }
      const value = sql(query).trim();
      if (value) return value;
      await delay(5000);
    }
    throw Error("timed out awaiting " + description);
  }

  const cronDay = await waitUntil(
    "SELECT business_day FROM public.assistant_owner_support_days", "daily snapshot",
  );
  if (!/^\d{4}-\d\d-\d\d$/.test(cronDay)) throw Error("expected a single daily snapshot");
  console.log("Scheduled snapshot", cronDay);
  // Only this temporary cluster has this NOINHERIT PostgREST login.
  const password = randomBytes(32).toString("hex");
  try {
    sql("CREATE ROLE vp_fixture LOGIN NOINHERIT PASSWORD '" + password +
        "'; GRANT anon,service_role TO vp_fixture;");
  } catch {
    throw Error("temporary PostgREST login setup failed");
  }
  try {
    await httpFixture({ root, port, sql, password, owner: true, cronDay });
  } finally {
    sql("ALTER ROLE vp_fixture NOLOGIN PASSWORD NULL");
  }
  await waitUntil(`SELECT 1 WHERE (SELECT count(*) FROM (
      SELECT jobid FROM cron.job_run_details WHERE status='succeeded'
      GROUP BY jobid HAVING count(*)>=3
    ) completed)=2`, "three executions per job");
  console.log(sql(String.raw`\i tests/assistant/cron-proof.pg17.sql`));
}
