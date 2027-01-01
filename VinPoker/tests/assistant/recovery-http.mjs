import assert from "node:assert/strict";
import { checkRecovery } from "./acceptance-checks.mjs";

// The booking race and rollback run on separate PG connections. Each subsequent
// pass starts a new grammY runtime against the same disposable PostgREST database.
export function recoveryHttp(sql, runWebhook, rows) {
  checkRecovery(rows);
  const state=()=>sql(`SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.assistant_journeys j;
    SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.assistant_inventory i;`);
  const original=state();
  const entries=Object.entries(rows);
  const ids=entries.map(([,r])=>r.id);
  const stored=JSON.parse(sql(`SELECT jsonb_object_agg(j.id,j.result)
    FROM public.assistant_journeys j JOIN public.assistant_links l ON j.binding=l.id
    WHERE l.club_id='92000000-0000-4000-8000-000000000001' AND l.bot=411 AND l.chat=81
      AND j.request_id BETWEEN 351 AND 390`));
  assert.equal(Object.keys(stored).length,40);
  const phases=[0,1,2].map(phase=>{
    const result=runWebhook("--recovery",String(phase),...ids);
    assert.equal(result.status,0,"recovery webhook phase "+phase+" "+(result.error?.code??""));
    const replies=JSON.parse(result.stdout);
    assert.equal(replies.length,40);
    assert.ok(state()===original,"journey or inventory changed during recovery phase "+phase);
    return replies;
  });
  for (const [i,[key,row]] of entries.entries()) {
    const persisted=stored[row.id];
    assert.equal(persisted.id,row.id,key);
    assert.equal(persisted.status,row.status,key);
    const lines=[];
    if(row.status==="CANCELLED") {
      lines.push("Đã hủy báo giá. Chưa đặt chỗ.");
    } else {
      assert.deepEqual(persisted.orders.map(o=>o.id),row.orders,key);
      assert.equal(persisted.confirmed_total,row.confirmedTotal,key);
      const kinds=[];
      for(const order of persisted.orders){
        kinds.push(order.kind);
        const ride=order.kind==="ride";
        assert.equal(order.status,"CONFIRMED",key);
        assert.equal(order.price,ride?80:row.nights*500,key);
        assert.equal(order.slots.length,ride?1:row.nights,key);
        lines.push((ride?"Airport":"Twin")+" · Đã đặt",order.id,
          order.slots.map(s=>new Date(s.start*1000).toISOString().slice(0,16).replace("T"," ")+" UTC").join(" · "),
          (ride?"🚐 ":"🏨 ")+order.price.toLocaleString("en-US")+" VND",
          "/cancelservice "+order.id);
        if(ride) lines.push("/arrival "+order.id);
      }
      assert.deepEqual(kinds.sort(),[...(row.rides?["ride"]:[]),...(row.nights?["room"]:[])],key);
      lines.push("Giá trị đặt chỗ, chưa xác minh thanh toán · "+row.confirmedTotal.toLocaleString("en-US")+" VND");
    }
    const body=lines.join("\n");
    assert.equal(phases[0][i],row.status==="CANCELLED"?body:body+"\n/journey "+row.id,key+" lookup");
    for(const n of [1,2]) assert.equal(phases[n][i],body+"\n/journey "+row.id,key+" replay "+n);
    console.log("PASS",key,"recovery webhook",row.op,row.mode,row.nights,row.rides,row.status,row.confirmedTotal??"none");
  }
  console.log("PASS 40 protected lookups and 80 terminal callbacks after restart, journeys and inventory unchanged");
}
