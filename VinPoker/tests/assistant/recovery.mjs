import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";

export async function recovery(context) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const actor = "'91000000-0000-4000-8000-000000000001'";
  const scope = club + ",411,81";
  sql(`INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
       VALUES(${club},${actor},411,81,now()-interval '1 minute');`);
  const observations = {};
  let test = 350;
  for (const [nights, rides] of [[0,1],[1,0],[2,0],[1,1],[2,1]]) {
    for (const op of ["confirm","cancel"]) {
      for (const mode of ["disconnect","lost-response","double-click","opposite"]) {
        test++;
        const room = randomUUID();
        const ids = Array.from({length:nights+rides}, () => randomUUID());
        const rows = ids.map((id,i) => i < nights
          ? `('${id}',${club},'${room}','room','Twin',current_date+${i+2},1,500)`
          : `('${id}',${club},gen_random_uuid(),'ride','Airport',current_date+1,1,80)`);
        const slots = `'{${ids}}'::uuid[]`;
        const quote = JSON.parse(sql(`INSERT INTO public.assistant_inventory
          (id,club_id,resource,kind,label,starts_at,capacity,price) VALUES ${rows};
          SET ROLE service_role;
          SELECT public.assistant_journey_quote(${scope},${test},floor(extract(epoch FROM now()))::bigint,${slots});`));
        const cmd = action => `SET ROLE service_role; SELECT public.assistant_journey_${action}(${scope},'${quote.id}');`;
        const run = action => JSON.parse(sql(cmd(action)));
        const checkStock = expected => {
          const stock = JSON.parse(sql(`SELECT json_agg(reserved ORDER BY array_position(${slots},id))
            FROM public.assistant_inventory WHERE id=ANY(${slots});`));
          assert.deepEqual(stock,ids.map(()=>expected));
          return stock;
        };
        let receipt;
        if (mode === "disconnect") {
          // psql exits with an open transaction. The next connection observes rollback.
          const tentative = JSON.parse(sql("BEGIN; " + cmd(op)));
          assert.equal(tentative.status, op === "confirm" ? "CONFIRMED" : "CANCELLED");
          assert.equal(run("status").status, "AWAITING_CONFIRMATION");
          checkStock(0);
          receipt = run(op);
        } else if (mode === "lost-response") {
          sql(cmd(op)); // Autocommit succeeds but caller discards the reply.
          receipt = run("status");
        } else {
          const other = mode === "double-click" ? op : op === "confirm" ? "cancel" : "confirm";
          const [a,b] = await overlap(cmd(op),cmd(other));
          receipt = a.read();
          assert.deepEqual(b.read(),receipt);
        }
        assert.equal(receipt.id,quote.id);
        assert.equal(receipt.status,op === "confirm" ? "CONFIRMED" : "CANCELLED");
        if (op === "confirm") {
          assert.equal(receipt.confirmed_total,nights*500+rides*80);
          assert.deepEqual(receipt.orders,quote.orders.map(o => ({...o,status:"CONFIRMED"})));
        }
        assert.deepEqual(run(op),receipt);
        assert.deepEqual(run("status"),receipt);
        const stock = checkStock(op === "confirm" ? 1 : 0);
        observations["T"+test] = {
          nights, rides, op, mode, stock, id:receipt.id, status:receipt.status,
          confirmedTotal:receipt.confirmed_total ?? null,
          orders:receipt.orders?.map(item => item.id) ?? [],
        };
        console.log("PASS T"+test,nights,"nights",rides,"rides",op,mode);
      }
    }
  }
  assert.equal(test,390);
  return observations;
}
