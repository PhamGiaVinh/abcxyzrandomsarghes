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
  // Start a clean bot for every page. Only the first command comes from the test.
  const ordered=JSON.parse(sql(`SELECT jsonb_agg(j.id ORDER BY j.expires_at DESC,j.id)
    FROM public.assistant_journeys j JOIN public.assistant_links l ON j.binding=l.id
    WHERE l.club_id='92000000-0000-4000-8000-000000000001' AND l.bot=411 AND l.chat=81 AND l.revoked_at IS NULL`));
  assert.equal(ordered.length,40);
  const found=new Map();
  let command="/journeys";
  for(let page=1;page<=8;page++){
    const response=runWebhook("--history",String(page),command);
    assert.equal(response.status,0,"history page "+page);
    const buttons=JSON.parse(response.stdout);
    const slice=ordered.slice((page-1)*5,page*5);
    const expected=slice.map(id=>"/journey "+id);
    if(page<8)expected.push("/journeys "+slice.at(-1));
    assert.deepEqual(buttons,expected);
    command=buttons.at(-1);
    for(const button of buttons.slice(0,5))found.set(button.slice("/journey ".length),page);
    assert.ok(state()===original,"history page mutated bookings");
  }
  assert.equal(found.size,40);
  assert.deepEqual([...found.keys()].sort(),[...ids].sort());
  console.log("PASS eight protected history pages across restarts, five unique journeys per page");
  // Exercise equal timestamps, an intervening newer row, and revocation in a rolled-back fixture.
  sql(`BEGIN;
    DO $$ DECLARE c uuid:='92000000-0000-4000-8000-000000000001'; link uuid; anchor uuid;
      sent bigint:=floor(extract(epoch FROM statement_timestamp())); ids uuid[]; page jsonb;
    BEGIN
      SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=c AND bot=411 AND chat=81 AND revoked_at IS NULL;
      UPDATE public.assistant_journeys SET expires_at=now()+interval '4 minutes' WHERE binding=link;
      SELECT array_agg(id ORDER BY id) INTO ids FROM public.assistant_journeys WHERE binding=link;
      IF public.assistant_journey_older(c,411,81,sent,(SELECT j.id FROM public.assistant_journeys j
        JOIN public.assistant_links l ON j.binding=l.id WHERE l.bot=411 AND l.chat=81 AND l.revoked_at IS NOT NULL
        ORDER BY j.id LIMIT 1)) IS NOT NULL THEN RAISE EXCEPTION 'cursor from former link'; END IF;
      anchor:=(public.assistant_journey_recent(c,411,81,sent)#>>'{4,id}')::uuid;
      IF anchor IS DISTINCT FROM ids[5] THEN RAISE EXCEPTION 'tie ordering'; END IF;
      UPDATE public.assistant_journeys SET expires_at=now()+interval '5 minutes' WHERE id=ids[40];
      page:=public.assistant_journey_older(c,411,81,sent,anchor);
      IF (SELECT array_agg((item->>'id')::uuid ORDER BY pos) FROM jsonb_array_elements(page)
           WITH ORDINALITY x(item,pos)) IS DISTINCT FROM ids[6:10]
        OR public.assistant_journey_older(c,411,81,sent,gen_random_uuid()) IS NOT NULL
        OR public.assistant_journey_older(c,411,81,sent-121,anchor) IS NOT NULL
        OR public.assistant_journey_older(c,411,81,sent+10,anchor) IS NOT NULL
        OR public.assistant_journey_older(c,411,82,sent,anchor) IS NOT NULL
        OR public.assistant_journey_older(c,12,81,sent,anchor) IS NOT NULL
        OR public.assistant_journey_older('92000000-0000-4000-8000-000000000002',411,81,sent,anchor) IS NOT NULL
        OR has_function_privilege('service_role','public.assistant_journey_recent_before_pages(uuid,bigint,bigint,bigint)','execute')
      THEN RAISE EXCEPTION 'page identity'; END IF;
      UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
      IF public.assistant_journey_older(c,411,81,sent,anchor) IS NOT NULL THEN RAISE EXCEPTION 'revoked'; END IF;
      INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
        SELECT club_id,actor,bot,chat,now()-interval '5 seconds' FROM public.assistant_links WHERE id=link;
      IF public.assistant_journey_recent(c,411,81,sent) IS DISTINCT FROM '[]'::jsonb
         OR public.assistant_journey_older(c,411,81,sent,anchor) IS NOT NULL THEN RAISE EXCEPTION 'old link'; END IF;
    END $$;
    ROLLBACK;`);
  assert.ok(state()===original,"history fixture did not roll back");
  console.log("PASS equal expiry, newer row, stale time, peer, club, stop and new link");
  const phases=[0,1,2].map(phase=>{
    const sequence=phase===0?[...found.keys()]:ids;
    const result=runWebhook("--recovery",String(phase),...sequence);
    assert.equal(result.status,0,"recovery webhook phase "+phase+" "+(result.error?.code??""));
    const replies=JSON.parse(result.stdout);
    assert.equal(replies.length,40);
    assert.ok(state()===original,"journey or inventory changed during recovery phase "+phase);
    const byId=new Map(sequence.map((id,i)=>[id,replies[i]]));
    return ids.map(id=>byId.get(id));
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
    console.log("PASS",key,"history page",found.get(row.id),"restored",row.status,"stock unchanged");
    console.log("PASS",key,"recovery webhook",row.op,row.mode,row.nights,row.rides,row.status,row.confirmedTotal??"none");
  }
  console.log("PASS 40 protected lookups and 80 terminal callbacks after restart, journeys and inventory unchanged");
}
