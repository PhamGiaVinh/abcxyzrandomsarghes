import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceFood(context) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const owner = "'91000000-0000-4000-8000-000000000001'";
  const cashier = "'91000000-0000-4000-8000-000000000002'";
  // Synthetic cashier assignment for this disposable fixture only.
  sql(`CREATE OR REPLACE FUNCTION public.is_club_fnb_kind(uuid,uuid,text)
    RETURNS boolean LANGUAGE sql AS $$ SELECT $1=${cashier} AND $2=${club} AND $3='cashier' $$;
    CREATE FUNCTION public.fixture_pay(oid uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
    BEGIN RETURN public.fnb_mark_paid(oid);
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM <> 'ASSISTANT_QUOTE_CHANGED' THEN RAISE; END IF;
      RETURN jsonb_build_object('rejected',SQLERRM);
    END $$;`);
  const actor = id => `SET ROLE authenticated; SET request.jwt.claim.sub=${id};`;
  const uuid = () => "'"+randomUUID()+"'";
  let request = 800;
  for (const [first, second, state, paid, reversed] of [
    ["pay", "retry", "paid", 1, 0],
    ["edit", "pay", "pending", 0, 0],
    ["pay", "edit", "paid", 1, 0],
    ["pay", "cancel", "cancelled", 1, 1],
    ["cancel", "pay", "cancelled", 0, 0],
  ]) {
    const oid=uuid(), menu=uuid(), ing=uuid(), quote=uuid();
    sql(`BEGIN;
      INSERT INTO public.fnb_ingredients(id,club_id,name,on_hand,avg_unit_cost) VALUES(${ing},${club},'TEST',10,3000);
      INSERT INTO public.fnb_menu_items VALUES(${menu},${club},20000,true);
      INSERT INTO public.fnb_recipe_items VALUES(${menu},${ing},2);
      INSERT INTO public.fnb_orders(id,club_id,client_request_id,status,subtotal_vnd)
        VALUES(${oid},${club},'assistant:'||${quote},'pending',40000);
      INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_price_snapshot)
        VALUES(${oid},${club},${menu},'TEST',2,20000);
      INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
        SELECT ${quote},binding,registration_id,${++request},'{}',jsonb_build_object(
          'currency','VND','method','cash','total',40000,'lines',jsonb_build_array(
          jsonb_build_object('menu_item_id',${menu},'qty',2,'name','TEST','price',20000))),
          now()+interval '1 hour',${oid},now() FROM public.assistant_fnb_quotes WHERE request_id=1;
      COMMIT;`);
    const cmd = {
      pay: actor(owner)+` SELECT public.fixture_pay(${oid});`,
      retry: actor(cashier)+` SELECT public.fixture_pay(${oid});`,
      cancel: actor(cashier)+` SELECT public.fnb_cancel_order(${oid},'TEST');`,
      edit: `UPDATE public.fnb_menu_items SET price_vnd=21000 WHERE id=${menu} RETURNING price_vnd;`,
    };
    const [a,b] = await overlap(cmd[first], cmd[second]);
    const result = { [first]: a.read(), [second]: b.read() };
    if (result.edit) assert.equal(result.edit,21000);
    if (result.cancel) assert.equal(result.cancel.status,"ok");
    if (second==="retry") assert.equal(result.retry.idempotent,true);
    if (first==="edit") assert.equal(result.pay.rejected,"ASSISTANT_QUOTE_CHANGED");
    else if (first==="cancel") assert.equal(result.pay.error,"BAD_STATE");
    else {
      assert.equal(result.pay.idempotent,false);
      assert.equal(result.pay.subtotal_vnd,40000);
    }
    const snapshot=()=>sql(`SELECT status,subtotal_vnd,paid_at IS NOT NULL,paid_by IS NOT DISTINCT FROM ${paid?owner:"NULL"}::uuid,
      (SELECT on_hand FROM public.fnb_ingredients WHERE id=${ing}),
      (SELECT count(*) FROM public.fnb_stock_movements WHERE ref_id=${oid}),
      (SELECT count(*) FROM floor_private.fnb_paid_line_snapshot_v1 WHERE order_id=${oid}),
      (SELECT count(*) FROM public.fnb_order_events WHERE order_id=${oid} AND action='paid'),
      (SELECT count(*) FROM public.fnb_order_events WHERE order_id=${oid} AND action='cancelled')
      FROM public.fnb_orders WHERE id=${oid};`).trim();
    const expected=[state,40000,paid?"t":"f","t",10-4*(paid-reversed),paid+reversed,paid,paid,Number(state==="cancelled")].join("|");
    assert.equal(snapshot(),expected);
    const retry=JSON.parse(sql(cmd.retry));
    if (state==="paid") assert.equal(retry.idempotent,true);
    if (state==="pending") assert.equal(retry.rejected,"ASSISTANT_QUOTE_CHANGED");
    if (state==="cancelled") assert.equal(retry.error,"BAD_STATE");
    assert.equal(snapshot(),expected);
    console.log("PASS observed F&B lock and retry", first, second, state);
  }
}

// Hold exclusive locks on assistant data in a separate connection. A normal
// cashier transaction must complete before the locks are released.
export async function operationsWithoutAssistant({ sql, port, env, password }) {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const locker = spawn("psql", ["-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1",
    "-p",port,"-U","vp_fixture","-d","vp_ai_00"], {
    windowsHide:true, timeout:30000, env:{...env,PGPASSWORD:password},
  });
  const done = once(locker, "close");
  try {
    const ready = once(locker.stdout,"data");
    const tables = sql(`SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace
      AND relkind IN ('r','p') AND relname ~ '^assistant_' ORDER BY relname;`).trim().split(/\r?\n/);
    for (const name of tables) assert.match(name,/^assistant_[a-z0-9_]+$/);
    for (const key of ["links","registration_quotes","fnb_quotes","owner_support_days"])
      assert.ok(tables.includes("assistant_"+key));
    locker.stdin.write(`BEGIN;
      LOCK TABLE ${tables.map(name=>"public."+name).join(",")} IN ACCESS EXCLUSIVE MODE;
      SELECT pg_backend_pid();\n`);
    const [chunk] = await Promise.race([ready,done.then(()=>{throw Error("failed to hold assistant tables");})]);
    const pid = Number(chunk.toString().trim());
    assert.ok(Number.isSafeInteger(pid) && pid>0);
    const check = () => assert.equal(sql(`SELECT count(*) FROM pg_locks
      WHERE pid=${pid} AND granted AND mode='AccessExclusiveLock'
      AND relation IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace
        AND relkind IN ('r','p') AND relname ~ '^assistant_');`).trim(),String(tables.length));
    check();
    sql(String.raw`\i tests/assistant/food-isolation.pg17.sql`);
    check();
    console.log("PASS walk-in payment, cancellation and native report while assistant tables unavailable");
    sql(String.raw`\i tests/assistant/cashier-isolation.pg17.sql`);
    check();
    console.log("PASS registration, partial payment, retry and seating recovery with locked assistant tables",tables.length);
  } finally {
    locker.stdin.end("ROLLBACK;\n");
    assert.equal((await done)[0],0);
  }
}
