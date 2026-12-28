import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";

export async function correctionRace(context, restart) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const owner = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';";
  const day = sql(`SELECT business_day FROM public.assistant_owner_support_days
    WHERE club_id=${club} AND revision=1 AND business_day=current_date-4;`).trim();
  assert.match(day, /^\d{4}-\d\d-\d\d$/);
  // Disposable invoker wrapper. Unexpected SQL errors must fail the scenario.
  sql(`CREATE FUNCTION public.fixture_correct(n int, req uuid, reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY INVOKER AS $$
    BEGIN
      RETURN public.assistant_correct_support_day(${club},'${day}',n,req,reason);
    EXCEPTION WHEN serialization_failure OR invalid_parameter_value THEN
      RETURN jsonb_build_object('error',SQLSTATE);
    END $$;`);
  const change = (n, id, reason = "late_event") =>
    `${owner} SELECT public.fixture_correct(${n},'${id}','${reason}');`;
  const read = n => JSON.parse(sql(`${owner} SELECT public.assistant_support_version(${club},'${day}',${n});`));
  const original = read(1);
  const first = randomUUID(), second = randomUUID(), loser = randomUUID();
  const [a,b] = await overlap(change(1, first), change(1, first));
  const v2 = a.read();
  assert.equal(v2.revision, 2);
  assert.deepEqual(b.read(), v2);
  const [c,d] = await overlap(change(2, second, "reconciliation"), change(2, loser, "source_fix"));
  const v3 = c.read();
  assert.equal(v3.revision, 3);
  assert.equal(v3.correctionReason, "reconciliation");
  assert.deepEqual(d.read(), { error: "40001" });
  const last = randomUUID();
  const [e,f] = await overlap(change(3, last), change(3, last, "source_fix"));
  const v4 = e.read();
  assert.equal(v4.revision, 4);
  assert.deepEqual(f.read(), { error: "22023" });
  restart();
  assert.deepEqual(JSON.parse(sql(change(1, first))), v2);
  assert.deepEqual(JSON.parse(sql(change(2, second, "reconciliation"))), v3);
  assert.deepEqual(JSON.parse(sql(change(3, last))), v4);
  assert.deepEqual(JSON.parse(sql(change(2, loser, "source_fix"))), { error: "40001" });
  for (const [index, report] of [original,v2,v3,v4].entries()) {
    assert.deepEqual(read(index+1), report);
    for (const key of ["day","start","endExclusive","timezone"]) assert.equal(report[key], original[key]);
  }
  assert.equal(sql(`SELECT count(*),count(correction_request),count(*) FILTER(WHERE correction_request='${loser}')
    FROM public.assistant_owner_support_days WHERE club_id=${club} AND business_day='${day}';`).trim(), "4|3|0");
  console.log("PASS observed competing corrections, duplicate replay, conflicting reason, stale revision and restart recovery");
}
