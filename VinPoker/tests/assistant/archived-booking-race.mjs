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
  const report=JSON.parse(sql(`INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
    VALUES('${club}',current_date,jsonb_build_object('start',now()-interval '1 hour',
      'endExclusive',now()+interval '1 hour','timezone','Asia/Ho_Chi_Minh','revision',1))
    RETURNING report`));
  assert.deepEqual(report.bookings.rooms,{[roomId]:2});
  assert.deepEqual(report.bookings.rides,[rideId]);
  assert.deepEqual(report.bookings.review,[reviewId]);
  assert.deepEqual(report.bookings.journeys,{[roomId]:journey,[reviewId]:journey,[rideId]:ride});
  assert.equal(report.registrations.bot.length,2);
  assert.equal(report.registrations.players.length,2);
  assert.deepEqual(report.registrations.paid,[]);
  console.log("PASS archived concurrent ride vs bundle, two room nights, pending registration, partial receipt replay and owner reconciliation");
}
