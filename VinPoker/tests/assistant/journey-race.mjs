import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

export async function raceJourneys({ sql, port, env, password, channel }) {
  const club = "'92000000-0000-4000-8000-000000000001'";
  const slots = sql(`
    INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
    SELECT ${club}, ('91000000-0000-4000-8000-00000000000'||i)::uuid,411,80+i,now()-interval '1 minute'
    FROM generate_series(1,2) i;
    SELECT array_agg(id ORDER BY starts_at) FROM public.assistant_inventory WHERE club_id=${club};
  `).trim();
  const quote = (chat,request=101) => sql(`SET ROLE service_role;
    SELECT public.assistant_journey_quote(${club},411,${chat},${request},floor(extract(epoch FROM now()))::bigint,'${slots}')->>'id';`).trim();
  const confirm = chat => `SET ROLE service_role; SELECT public.assistant_journey_confirm(${club},411,${chat},'${quote(chat)}');`;
  const first = confirm(81), second = confirm(82);
  const overlap = overlappingTransactions({ sql, port, env, password });
  const cancelled=quote(81,102);
  const cmd=(op,id,chat=81)=>`SET ROLE service_role; SELECT public.assistant_journey_${op}(${club},411,${chat},'${id}');`;
  assert.equal(sql(cmd("cancel",cancelled,82)).trim(),"");
  const [x,y]=await overlap(cmd("cancel",cancelled),cmd("confirm",cancelled));
  assert.equal(x.read().status,"CANCELLED");
  assert.deepEqual(y.read(),x.read());
  assert.deepEqual(JSON.parse(sql(cmd("status",cancelled))),x.read());
  const bundled=quote(81,103);
  sql(`WITH parent AS (INSERT INTO public.assistant_registration_quotes VALUES(gen_random_uuid()) RETURNING id)
    INSERT INTO public.assistant_bundles(journey,registration,preview,expires_at)
    SELECT '${bundled}',id,'{}',now()+interval '1 minute' FROM parent;`);
  const grouped=JSON.parse(sql(cmd("confirm",bundled)));
  assert.deepEqual(grouped,{id:bundled,status:"BUNDLED"});
  assert.equal(JSON.parse(sql(cmd("cancel",bundled))).status,"BUNDLED");
  assert.equal(JSON.parse(sql(cmd("status",bundled))).status,"AWAITING_CONFIRMATION");
  const [a,b]=await overlap(first,second);
  const ride=a.read().orders.find(o=>o.kind==="ride").id;
  const scope=club+",411,81,";
  const withdrawal = [], unlinkRace = [];
  for(const n of [201,203]){
    const draft=sql(`SET ROLE service_role; SELECT public.assistant_arrival_preview(${scope}'${ride}',${n},
      floor(extract(epoch FROM now()))::bigint,'VN123',now())->>'id';`).trim();
    assert.match(draft,/^[0-9a-f-]{36}$/);
    const approve=`SET ROLE service_role; SELECT to_json(public.assistant_arrival_confirm(${scope}'${draft}'));`;
    const withdraw=`SET ROLE service_role; SELECT to_json(public.assistant_arrival_withdraw(${scope}'${ride}',${n+1},floor(extract(epoch FROM now()))::bigint));`;
    const [one,two]=n===201?await overlap(withdraw,approve):await overlap(approve,withdraw);
    assert.equal(one.read(),true);
    assert.equal(two.read(),n===203);
    await channel?.withdrawn(a.read(),n);
    withdrawal.push({withdrawFirst:n===201,first:one.read(),second:two.read()});
    assert.equal(sql(`SELECT count(*) FROM public.assistant_arrivals WHERE ride='${ride}';`).trim(),"0");
  }
  console.log("PASS flight withdrawal vs approval under both lock orders");
  const last=quote(82,104);
  if(last)throw Error("inventory exhausted");

  assert.deepEqual(JSON.parse(sql(cmd("cancel",a.read().id))),a.read());
  assert.equal(a.read().status, "CONFIRMED");
  assert.equal(a.read().confirmed_total, 1081);
  assert.equal(b.read().status, "DRAFT");
  assert.equal(b.read().confirmed_total, 0);
  assert.deepEqual(JSON.parse(sql(first)), a.read());
  assert.deepEqual(JSON.parse(sql(second)), b.read());
  const stock = () => JSON.parse(sql(`SELECT json_agg(reserved ORDER BY starts_at) FROM public.assistant_inventory WHERE club_id=${club};`));
  const sold = stock();
  assert.deepEqual(sold,[2,2,2]);
  for (const [receipt,state] of [[a.read(),"CONFIRMED"],[b.read(),"NEEDS_REVIEW"]]) {
    const original=JSON.parse(sql(`SELECT quote FROM public.assistant_journeys WHERE id='${receipt.id}';`));
    assert.deepEqual(receipt.orders,original.orders.map(item=>({...item,status:state,...(state==="CONFIRMED"?{}:{reason:"SOLD_OUT"})})));
  }
  channel?.sold(a.read(),b.read());
  sql(`UPDATE public.assistant_inventory SET capacity=3 WHERE club_id=${club};`);
  assert.deepEqual(JSON.parse(sql(second)), b.read());
  const extra=quote(82,105);
  const [winner,late]=await overlap(cmd("confirm",extra,82),cmd("cancel",extra,82));
  assert.equal(winner.read().status,"CONFIRMED");
  assert.deepEqual(winner.read(),late.read());
  assert.equal(sql(`SELECT sum(reserved) FROM public.assistant_inventory WHERE club_id=${club};`).trim(),"9");
  channel?.decisions(cancelled,bundled,winner.read());
  const room=a.read().orders.find(o=>o.kind==="room").id;
  const request=(chat,submit)=>`SET ROLE service_role; SELECT public.assistant_service_cancel_request(${club},411,${chat},'${room}',floor(extract(epoch FROM now()))::bigint,${submit});`;
  assert.equal(sql(request(82,true)).trim(),"");
  assert.equal(JSON.parse(sql(request(81,false))).state,"PREVIEW");
  assert.equal(sql("SELECT count(*) FROM public.assistant_service_cancellations").trim(),"0");
  const [ask,retry]=await overlap(request(81,true),request(81,true));
  assert.equal(ask.read().state,"REQUESTED");
  assert.deepEqual(retry.read(),ask.read());
  const auth=`SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';`;
  const approve=`SELECT to_json(public.assistant_service_cancel_decide(${club},'${room}',true,'TEST-123'));`;
  const queue=JSON.parse(sql(auth+` SELECT public.assistant_service_cancel_queue(${club});`));
  assert.equal(queue.length,1);
  assert.equal(queue[0].units,2);
  assert.equal(queue[0].id,room);
  sql(auth+` DO $$ BEGIN
    BEGIN PERFORM public.assistant_service_cancel_decide(${club},'${room}',true,NULL);
    RAISE EXCEPTION 'missing evidence'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
    BEGIN PERFORM public.assistant_service_cancel_decide(${club},'${room}',true,'TEST-123');
    RAISE EXCEPTION 'foreign approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END $$;`);
  // Simulate inventory drift in a rolled-back transaction; no partial release.
  sql(`BEGIN;
    UPDATE public.assistant_inventory SET reserved=0 WHERE id=(SELECT id FROM public.assistant_inventory
      WHERE club_id=${club} AND kind='room' ORDER BY starts_at DESC LIMIT 1);
    ${auth}
    DO $check$ BEGIN
      BEGIN PERFORM public.assistant_service_cancel_decide(${club},'${room}',true,'TEST-123');
      RAISE EXCEPTION 'inconsistent stock accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
    END $check$;
    RESET ROLE;
    DO $check$ BEGIN
      IF (SELECT sum(reserved) FROM public.assistant_inventory WHERE club_id=${club})<>6
      OR (SELECT state FROM public.assistant_service_cancellations WHERE order_id='${room}')<>'REQUESTED'
      THEN RAISE EXCEPTION 'partial release'; END IF;
    END $check$; ROLLBACK;`);
  const [decision,replay]=await overlap(auth+approve,auth+approve);
  assert.equal(decision.read(),"CANCELLED");
  assert.equal(replay.read(),"CANCELLED");
  const current=JSON.parse(sql(cmd("status",a.read().id)));
  assert.equal(current.active_total,80);
  assert.equal(current.orders.find(o=>o.id===room).cancellation,"CANCELLED");
  assert.deepEqual(JSON.parse(sql(first)),current);
  assert.deepEqual(JSON.parse(sql(`SELECT result FROM public.assistant_journeys WHERE id='${a.read().id}';`)),a.read());
  const released=stock();
  assert.deepEqual(released,[3,2,2]);
  assert.equal(current.orders.find(o=>o.id===ride).status,"CONFIRMED");
  const retained=winner.read().orders.find(o=>o.kind==="room").id;
  assert.equal(JSON.parse(sql(request(82,true).replace(room,retained))).state,"REQUESTED");
  assert.equal(sql(auth+`SELECT public.assistant_service_cancel_decide(${club},'${retained}',false,NULL);`).trim(),"DECLINED");
  const denied=JSON.parse(sql(cmd("status",winner.read().id,82)));
  assert.equal(denied.active_total,1081);
  assert.equal(denied.orders.find(o=>o.id===retained).cancellation,"DECLINED");
  assert.equal(JSON.parse(sql(auth+`SELECT public.assistant_service_cancel_queue(${club});`)).length,0);
  channel?.cancellations(current,denied);
  console.log("PASS inventory drift rolls back and declined cancellation retains the booking");
  console.log("PASS two concurrent requests and approvals release two room nights once and retain the ride");
  for(const [chat,order] of [[81,a.read()],[82,winner.read()]]){
    const ticket=order.orders.find(o=>o.kind==="ride").id;
    const draft=sql(`SET ROLE service_role; SELECT public.assistant_arrival_preview(${club},411,${chat},'${ticket}',300,
      floor(extract(epoch FROM now()))::bigint,'VN789',now())->>'id';`).trim();
    assert.match(draft,/^[0-9a-f-]{36}$/);
    const binding=sql(`SELECT binding FROM public.assistant_journeys WHERE id='${order.id}';`).trim();
    const approve=`SET ROLE service_role; SELECT to_json(public.assistant_arrival_confirm(${club},411,${chat},'${draft}'));`;
    const unlink=`SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-00000000000${chat-80}';
      SELECT to_json(public.assistant_unlink(${club},'${binding}'));`;
    const [one,two]=chat===81?await overlap(unlink,approve):await overlap(approve,unlink);
    assert.equal(one.read(),true);
    assert.equal(two.read(),chat===82);
    channel?.unlinked(chat,order.id);
    unlinkRace.push({unlinkFirst:chat===81,first:one.read(),second:two.read()});
    assert.equal(sql(`SELECT count(*) FROM public.assistant_arrivals WHERE ride='${ticket}';`).trim(),"0");
    assert.equal(sql(`SELECT sum(reserved) FROM public.assistant_inventory WHERE club_id=${club};`).trim(),"7");
  }
  console.log("PASS unlink and arrival confirmation in both lock orders");
  console.log("PASS cancel-first, confirm-first, wrong chat and bundled quote guard");
  console.log("PASS observed blocked confirmation, last ride and two nights sold once, both receipts replayed");
  return {
    T265:withdrawal,
    T266:{status:denied.orders.find(o=>o.id===retained).cancellation,total:denied.active_total},
    T267:{room,ride,active:current.active_total,stock:released,decision:decision.read()},
    T268:unlinkRace,
    T269:{cancelFirst:x.read().status,confirmFirst:winner.read().status,grouped:grouped.status},
    T270:{stock:sold,results:[a,b].map(result=>({
      id:result.read().id,status:result.read().status,total:result.read().confirmed_total,
    }))},
  };
}

export function overlappingTransactions({ sql, port, env, password, archive=false, chain=false }) {
  function client(name) {
    const child = spawn("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
      "-p", port, "-U", archive || chain ? "postgres" : "vp_fixture", "-d", archive?"vinpoker_ops_ai_archive":"vp_ai_00"],
      { windowsHide: true, timeout: 20000, env: { ...env, PGPASSWORD: password, PGAPPNAME: name } });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    const done = once(child, "close");
    return { child, done, read: () => JSON.parse(output) };
  }
  return async function overlap(first,second,{rollbackFirst=false}={}) {
    const a = client("journeyA"), b = client("journeyB");
    try {
      const ready = once(a.child.stdout, "data");
      a.child.stdin.write("BEGIN; " + first + "\n");
      await Promise.race([ready, a.done.then(() => { throw Error("first confirmation failed"); })]);
      b.child.stdin.end(second + "\n");
      const blocked = sql(`DO $$ BEGIN
        FOR i IN 1..100 LOOP
          PERFORM pg_stat_clear_snapshot();
          IF EXISTS (SELECT FROM pg_stat_activity a, pg_stat_activity b WHERE a.application_name='journeyA'
            AND b.application_name='journeyB' AND a.pid=ANY(pg_blocking_pids(b.pid))) THEN RETURN; END IF;
          PERFORM pg_sleep(0.03);
        END LOOP;
        RAISE EXCEPTION 'no overlapping inventory lock';
      END $$; SELECT 1;`);
      assert.equal(blocked.trim(), "1");
    } finally {
      a.child.stdin.end(rollbackFirst ? "ROLLBACK;\n" : "COMMIT;\n");
      if (!b.child.stdin.writableEnded) b.child.stdin.end();
      const results = await Promise.all([a.done, b.done]);
      for (const [code] of results) assert.equal(code, 0);
    }
    return [a,b];
  };
}
