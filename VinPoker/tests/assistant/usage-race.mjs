import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceUsage(context) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const cmd = receipt => `SET ROLE authenticated;
    SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
    SELECT public.fixture_verify_usage('${receipt}');`;
  sql(`CREATE FUNCTION public.fixture_verify_usage(ref text) RETURNS jsonb LANGUAGE plpgsql AS $$
    BEGIN
      RETURN public.assistant_verify_usage('92000000-0000-4000-8000-000000000001',
        '${slotId()}', '${orderId()}', '2024-11-03 12:00Z',ref);
    EXCEPTION WHEN unique_violation THEN
      IF SQLERRM<>'usage receipt conflict' THEN RAISE; END IF;
      RETURN '{"conflict":true}';
    END $$;`);
  function slotId() {
    return sql("SELECT slots[5] FROM public.assistant_journeys WHERE request_id=990;").trim();
  }
  function orderId() {
    return sql("SELECT o->>'id' FROM public.assistant_journeys j CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') o WHERE j.request_id=990 AND o#>>'{slots,0,id}'=j.slots[5]::text;").trim();
  }
  const [first, second] = await overlap(cmd("RIDE-05"),cmd("RIDE-06"));
  assert.equal(first.read().receipt,"RIDE-05");
  assert.deepEqual(second.read(),{conflict:true});
  const [a,b] = await overlap(cmd("RIDE-05"),cmd("RIDE-05"));
  assert.deepEqual(a.read(),first.read());
  assert.deepEqual(b.read(),first.read());
  assert.equal(sql("SELECT count(*) FROM public.assistant_service_usage WHERE receipt IN ('RIDE-05','RIDE-06');").trim(),"1");
  console.log("PASS concurrent owner usage conflict and same-receipt replay");
  const room = sql("SELECT slots[6] FROM public.assistant_journeys WHERE request_id=990;").trim();
  const order = sql("SELECT order_id FROM public.assistant_service_usage WHERE receipt='ROOM-01';").trim();
  sql(`CREATE FUNCTION public.fixture_night(ref text) RETURNS jsonb LANGUAGE plpgsql AS $$
    BEGIN
      RETURN public.assistant_verify_room_night('92000000-0000-4000-8000-000000000001','${room}','${order}',ref);
    EXCEPTION WHEN unique_violation THEN
      IF SQLERRM<>'night receipt conflict' THEN RAISE; END IF;
      RETURN '{"conflict":true}';
    END $$;`);
  const night = receipt => cmd(receipt).replace("fixture_verify_usage","fixture_night");
  const [won,lost] = await overlap(night("NIGHT-B"),night("NIGHT-C"));
  const verified = won.read();
  assert.equal(verified.receipt,"NIGHT-B");
  assert.deepEqual(lost.read(),{conflict:true});
  const [x,y] = await overlap(night("NIGHT-B"),night("NIGHT-B"));
  assert.deepEqual(x.read(),verified);
  assert.deepEqual(y.read(),verified);
  assert.equal(sql(`SELECT count(*) FROM public.assistant_room_nights WHERE order_id='${order}';`).trim(),"2");
  console.log("PASS two verified room nights, concurrent proof conflict and identical retry");
}
