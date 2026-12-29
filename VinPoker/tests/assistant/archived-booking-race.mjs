import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

// Follows waiverRace in the same disposable archive. Chat 82 lost the waiver.
export async function archivedBookingRace({sql,env,password,port}) {
  const [club,owner,tour]=sql("SELECT c.id,c.owner_id,t.id FROM public.clubs c JOIN public.tournaments t ON t.club_id=c.id").split("|");
  const room=sql("SELECT gen_random_uuid()");
  const slots=sql(`SET request.jwt.claim.sub='${owner}'; SET ROLE authenticated;
    SELECT public.assistant_inventory_save('${club}',gen_random_uuid(),'ride','Airport',now()+interval '24 hours',1,80000,0)->>'id';
    SELECT public.assistant_inventory_save('${club}','${room}','room','Twin',now()+n*interval '24 hours',1,500000,0)->>'id'
      FROM generate_series(2,3) n ORDER BY n;`).split(/\r?\n/);
  assert.equal(slots.length,3);
  const service="SET ROLE service_role; ";
  const sent="floor(extract(epoch FROM now()))::bigint";
  const peer=chat=>`'${club}',111,${chat}`;
  const quote=(chat,ids)=>sql(service+`SELECT public.assistant_journey_quote(${peer(chat)},901,${sent},'{${ids.join(",")}}')->>'id'`);
  const ride=quote(81,[slots[0]]), journey=quote(82,slots);
  const registration=JSON.parse(sql(service+`SELECT public.assistant_register_quote(${peer(82)},'${tour}',902,${sent})`));
  assert.equal(Number(registration.total),117000);
  const preview=sql(service+`SELECT public.assistant_bundle_preview(${peer(82)},'${journey}','${registration.id}',NULL)`);
  assert.ok(preview);
  const first=service+`SELECT public.assistant_journey_confirm(${peer(81)},'${ride}')`;
  const second=service+`SELECT public.assistant_bundle_confirm(${peer(82)},'${journey}')`;
  // Exercise the all-available path before replaying the same preview under contention.
  const [full,replay,totals]=sql(`BEGIN; ${second}; ${second}; RESET ROLE;
    SELECT count(*), (SELECT sum(reserved) FROM public.assistant_inventory),
      (SELECT count(*) FROM public.cashier_buyin_movements)
    FROM public.tournament_registrations WHERE player_id=(
      SELECT actor FROM public.assistant_links WHERE chat=82 AND revoked_at IS NULL);
    ROLLBACK;`).split(/\r?\n/);
  const receipt=JSON.parse(full);
  assert.deepEqual(JSON.parse(replay),receipt);
  assert.equal(receipt.status,"CONFIRMED");
  assert.equal(receipt.registration.status,"pending");
  assert.equal(receipt.services.confirmed_total,1080000);
  assert.deepEqual(receipt.services.orders.map(o=>o.kind).sort(),["ride","room"]);
  assert.equal(new Set(receipt.services.orders.map(o=>o.id)).size,2);
  assert.equal(totals,"1|3|0");
  console.log("PASS full registration, two-night room and ride with duplicate confirmation");
  const overlap=overlappingTransactions({sql,env,password,port,archive:true});
  const [a,b]=await overlap(first+";",second+";");
  const result=b.read();
  assert.equal(a.read().confirmed_total,80000);
  assert.equal(result.status,"PARTIALLY_CONFIRMED");
  assert.equal(result.registration.status,"pending");
  assert.equal(result.services.confirmed_total,1000000);
  assert.equal(result.services.orders.find(o=>o.kind==="room").status,"CONFIRMED");
  assert.equal(result.services.orders.find(o=>o.kind==="ride").status,"NEEDS_REVIEW");
  assert.deepEqual(JSON.parse(sql(second)),result);
  assert.deepEqual(JSON.parse(sql(service+`SELECT public.assistant_bundle_status(${peer(82)},'${journey}')->'result'`)),result);
  assert.equal(sql(service+`SELECT public.assistant_bundle_status(${peer(81)},'${journey}')`),"");
  assert.equal(sql("SELECT count(*),sum(reserved),bool_and(reserved=capacity) FROM public.assistant_inventory"),"3|3|t");
  assert.equal(sql("SELECT count(*),sum(total_pay),(SELECT count(*) FROM public.cashier_buyin_movements) FROM public.tournament_registrations"),"2|222000|0");
  const roomId=result.services.orders.find(o=>o.kind==="room").id;
  const reviewId=result.services.orders.find(o=>o.kind==="ride").id;
  const rideId=a.read().orders[0].id;
  assert.equal(new Set([roomId,reviewId,rideId]).size,3);
  const timestamp=sql("SELECT floor(extract(epoch FROM now()))::bigint");
  const decision=(action,chat,offer,update)=>service+
    `SELECT to_json(public.assistant_${action}(${peer(chat)},'${journey}',${offer},${update},910,${timestamp},'vi'));`;
  const keep=decision("keep_journey",82,911,912);
  const help=decision("request_journey_help",82,913,914);
  assert.equal(sql(decision("request_journey_help",81,913,914)),"false");
  assert.equal(sql(keep),"true");
  assert.equal(sql("SELECT count(*) FROM public.assistant_support_cases"),"0");
  const replies=await overlap(help,decision("request_journey_help",82,913,915));
  assert.deepEqual(replies.map(reply=>reply.read()),[true,true]);
  const ticket=sql(`SELECT ticket FROM public.assistant_journey_help WHERE journey='${journey}'`);
  assert.match(ticket,/^[0-9a-f-]{36}$/);
  assert.equal(sql(`SELECT body FROM public.assistant_case_content WHERE event_key='111:914'`),
    `Hành trình ${journey} · Cần kiểm tra: ride ${reviewId}`);
  const staff=`SET request.jwt.claim.sub='${owner}'; SET ROLE authenticated; `;
  const request=sql("SELECT gen_random_uuid()");

  sql(staff+`SELECT public.assistant_case_action('${club}','${ticket}','take','0')`);
  const assignment=sql(`SELECT id FROM public.assistant_case_events WHERE case_id='${ticket}' ORDER BY id DESC LIMIT 1`);
  const send=staff+`SELECT public.assistant_staff_send('${club}','${ticket}','${request}','TEST ride support','${assignment}')`;
  sql(send);
  sql(send);
  const claim=service+`SELECT public.assistant_claim_staff_reply('${club}',111)`;
  const job=JSON.parse(sql(claim));
  assert.equal(job.key,request);
  assert.equal(String(job.chatId),"82");
  assert.equal(job.text,"TEST ride support");
  sql(service+`SELECT public.assistant_finish_staff_reply('${club}','${request}','${job.attempt}',916)`);
  sql(staff+`SELECT public.assistant_case_action('${club}','${ticket}','close','${assignment}')`);
  assert.equal(sql(help),"true");
  assert.equal(sql(claim),"");
  assert.equal(sql("SELECT count(*),min(state::text) FROM public.assistant_support_cases"),"1|closed");
  assert.equal(sql("SELECT count(*) FROM public.assistant_staff_outbox"),"1");
  assert.equal(sql("SELECT count(*) FROM public.assistant_case_inbound"),"1");
  const kept={...result,services:{...result.services,keep_state:"recorded"}};
  assert.deepEqual(JSON.parse(sql(second)),kept);
  assert.deepEqual(JSON.parse(sql(service+`SELECT public.assistant_bundle_status(${peer(82)},'${journey}')->'result'`)),kept);
  assert.deepEqual(JSON.parse(sql(`SELECT result FROM public.assistant_bundles WHERE journey='${journey}'`)),result);
  assert.equal(sql("SELECT count(*),sum(reserved) FROM public.assistant_inventory"),"3|3");
  assert.equal(sql("SELECT count(*) FROM public.cashier_buyin_movements"),"0");
  console.log("PASS partial receipt kept, concurrent help, unique staff reply and closed ticket replay");
  const report=JSON.parse(sql(`INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
    VALUES('${club}',current_date,jsonb_build_object('start',now()-interval '1 hour',
      'endExclusive',now()+interval '1 hour','timezone','Asia/Ho_Chi_Minh','revision',1))
    RETURNING report`));
  assert.deepEqual(report.bookings.rooms,{[roomId]:2});
  assert.deepEqual(report.bookings.rides,[rideId]);
  assert.deepEqual(report.bookings.review,[reviewId]);
  assert.deepEqual(report.bookings.reviewEvidence,{[reviewId]:{kind:"ride",tickets:{[ticket]:"closed"}}});
  // The reporting window is half open. Later actions must not leak into prior snapshots.
  for(const [boundary,expected,offset] of [["i.received_at",{},1],["c.closed_at",{[ticket]:"open"},2]]) {
    const evidence=JSON.parse(sql(`INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
      SELECT '${club}',current_date-${offset},jsonb_build_object('start',now()-interval '1 hour',
        'endExclusive',${boundary},'timezone','Asia/Ho_Chi_Minh','revision',1)
      FROM public.assistant_support_cases c JOIN public.assistant_case_inbound i ON i.case_id=c.id
      WHERE c.id='${ticket}' RETURNING report#>'{bookings,reviewEvidence}'`));
    assert.deepEqual(evidence,{[reviewId]:{kind:"ride",tickets:expected}});
  }
  const counts = bookings => JSON.parse(sql(`SELECT public.assistant_booking_support_counts(
    '${JSON.stringify(bookings)}'::jsonb)`));
  assert.deepEqual(counts(report.bookings),{total:1,open:0,closed:1,none:0,missing:0});
  assert.deepEqual(counts({
    review:["a","b","c","d","e"], journeys:{a:"j",b:"j",c:"k",d:"l",e:"m"},
    reviewEvidence:{a:{tickets:{one:"open",two:"closed"}},b:{tickets:{one:"open",two:"closed"}},
      c:{tickets:{}},d:{tickets:{three:"closed"}}}
  }),{total:4,open:1,closed:1,none:1,missing:1});
  assert.deepEqual(report.bookings.journeys,{[roomId]:journey,[reviewId]:journey,[rideId]:ride});
  assert.equal(report.registrations.bot.length,2);
  assert.equal(report.registrations.players.length,2);
  assert.deepEqual(report.registrations.paid,[]);
  // The old partial receipt remains immutable. Rebook only the missing ride.
  const before=sql(`SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_registrations r`);
  const alternate=sql(staff+`SELECT public.assistant_inventory_save('${club}',gen_random_uuid(),
    'ride','Airport later',now()+interval '26 hours',1,95000,0)->>'id'`);
  const fresh=JSON.parse(sql(service+`SELECT public.assistant_journey_quote(
    ${peer(82)},920,${sent},'{${alternate}}')`));
  assert.notEqual(fresh.id,journey);
  assert.equal(fresh.orders.length,1);
  assert.equal(fresh.orders[0].kind,"ride");
  assert.equal(fresh.orders[0].price,95000);
  const confirmRide=service+`SELECT public.assistant_journey_confirm(${peer(82)},'${fresh.id}')`;
  const status=chat=>service+`SELECT public.assistant_journey_status(${peer(chat)},'${fresh.id}')`;
  assert.equal(sql(status(81)),"");
  assert.equal(JSON.parse(sql(status(82))).status,"AWAITING_CONFIRMATION");
  assert.equal(sql(`SELECT reserved FROM public.assistant_inventory WHERE id='${alternate}'`),"0");
  sql(confirmRide); // Discard the response and recover from a fresh psql connection.
  const recovered=JSON.parse(sql(status(82)));
  assert.equal(recovered.status,"CONFIRMED");
  assert.equal(recovered.confirmed_total,95000);
  assert.equal(recovered.orders.length,1);
  assert.equal(recovered.orders[0].id,fresh.orders[0].id);
  assert.deepEqual(JSON.parse(sql(confirmRide)),recovered);
  assert.deepEqual(JSON.parse(sql(second)),kept);
  assert.equal(sql("SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.tournament_registrations r"),before);
  assert.equal(sql("SELECT count(*),sum(reserved),bool_and(reserved=capacity) FROM public.assistant_inventory"),"4|4|t");
  assert.equal(sql("SELECT count(*) FROM public.cashier_buyin_movements"),"0");
  assert.deepEqual(JSON.parse(sql("SELECT report FROM public.assistant_owner_support_days WHERE business_day=current_date")),report);
  console.log("PASS ride-only replacement and lost receipt recovery preserve room, registrations and snapshot");
  console.log("PASS archived concurrent ride vs bundle, two room nights, pending registration, partial receipt replay and owner reconciliation");
}
