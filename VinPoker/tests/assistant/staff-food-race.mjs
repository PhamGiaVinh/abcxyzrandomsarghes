import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceStaffFood(context) {
  const { sql } = context;
  const { binding, ticket, order, bad } = JSON.parse(sql("SELECT public.fixture_staff_food();"));
  const confirm = `SET ROLE authenticated;
    SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';
    SELECT public.assistant_my_staff_food('92000000-0000-4000-8000-000000000001',
      '${binding}', '${ticket}', '${order}');`;
  const overlap = overlappingTransactions({ ...context, chain: true });
  const [one, two] = await overlap(confirm, confirm);
  assert.equal(one.read()[0].linked, true);
  assert.deepEqual(two.read(), one.read());
  assert.deepEqual(JSON.parse(sql(confirm)), one.read());
  assert.equal(sql("SELECT count(*) FROM public.assistant_staff_food;").trim(), "1");
  console.log("PASS overlapping player attribution and retry with one staff F&B receipt");

  sql(`CREATE FUNCTION public.fixture_credit_after_unlink() RETURNS jsonb LANGUAGE plpgsql AS $$
    BEGIN
      RETURN public.assistant_my_staff_food('92000000-0000-4000-8000-000000000001',
        '${binding}', '${ticket}', '${bad}');
    EXCEPTION WHEN insufficient_privilege THEN RETURN '{"denied":true}'::jsonb;
    END $$;`);
  const player = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';";
  const [unlink, denied] = await overlap(
    player + `SELECT to_json(public.assistant_unlink('92000000-0000-4000-8000-000000000001','${binding}'));`,
    player + "SELECT public.fixture_credit_after_unlink();",
  );
  assert.equal(unlink.read(), true);
  assert.deepEqual(denied.read(), { denied: true });
  assert.equal(sql("SELECT count(*) FROM public.assistant_staff_food;").trim(), "1");
  console.log("PASS concurrent player unlink prevents a second attribution");
}
