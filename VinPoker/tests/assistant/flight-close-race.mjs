import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

// Only called at the end of --staff-food-http on the retained disposable flight.
export async function flightCloseRace(context) {
  const { sql, env, port } = context;
  assert.equal(env.PGHOST, "127.0.0.1");
  assert.equal(port, "56483");
  assert.equal(env.PGDATABASE, "vinpoker_ops_ai_archive");
  const overlap = overlappingTransactions(context);
  const [club, owner, tour, paid] = sql(`SELECT c.id,c.owner_id,t.id,r.id
    FROM public.clubs c JOIN public.tournaments t ON t.club_id=c.id AND t.phase='flight'
    JOIN public.tournament_registrations r ON r.tournament_id=t.id AND r.status='confirmed'
    WHERE current_database()='vinpoker_ops_ai_archive' AND inet_server_port()=56483
      AND inet_server_addr()='127.0.0.1'::inet AND NOT EXISTS(SELECT FROM public.multi_day_flight_ends_v1)`).split("|");
  for (const id of [club,owner,tour,paid]) assert.match(id,/^[a-f0-9-]{36}$/);
  const operator = `SET request.jwt.claims='{"role":"authenticated","sub":"${owner}"}'; SET ROLE authenticated;`;
  const bot = `SET request.jwt.claims='{"role":"service_role"}'; SET ROLE service_role;`;
  const sent = "floor(extract(epoch FROM now()))::bigint";
  const peer = n => `'${club}',111,${n}`;
  const close = `${operator} SELECT public.multi_day_end_flight_v1('${tour}',1,gen_random_uuid());`;
  const quote = new Map();
  for (const chat of [92,93,94,95,96]) {
    const actor = sql("INSERT INTO auth.users(id) VALUES(gen_random_uuid()) RETURNING id");
    sql(`INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
      VALUES('${club}','${actor}',111,${chat},now()-interval '30 seconds')`);
    if (chat===95) {
      sql(`INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,source,status,busted_at)
        VALUES('${tour}','${actor}',1,'staff','busted',now())`);
    }
    const op = chat===95 ? "reentry" : "register";
    const id = sql(`${bot} SELECT public.assistant_${op}_quote(${peer(chat)},'${tour}',${chat},${sent})->>'id'`);
    assert.match(id,/^[a-f0-9-]{36}$/);
    quote.set(chat,id);
  }
  const confirm = chat => `${bot} SELECT coalesce(public.assistant_${chat===95?"reentry":"register"}_confirm(
    ${peer(chat)},'${quote.get(chat)}'),'{"status":"declined"}'::jsonb);`;
  const slot = sql(`${operator} SELECT public.assistant_inventory_save('${club}',gen_random_uuid(),
    'ride','Airport TEST',now()+interval '24 hours',1,80000,0)->>'id'`);
  assert.match(slot,/^[a-f0-9-]{36}$/);
  const journey = sql(`${bot} SELECT public.assistant_journey_quote(${peer(94)},901,${sent},'{${slot}}')->>'id'`);
  assert.match(journey,/^[a-f0-9-]{36}$/);
  assert.ok(sql(`${bot} SELECT public.assistant_bundle_preview(${peer(94)},'${journey}','${quote.get(94)}',NULL)`));
  const bundle = `${bot} SELECT public.assistant_bundle_confirm(${peer(94)},'${journey}');`;
  const noEnd = () => assert.equal(sql(`SELECT count(*) FROM public.multi_day_flight_ends_v1
    WHERE flight_tournament_id='${tour}'`),"0");

  // pg_blocking_pids must show an actual dependency in each overlap.
  const [aborted, admitted] = await overlap(close,confirm(92),{rollbackFirst:true});
  assert.equal(aborted.read().status,"bagging");
  assert.equal(admitted.read().status,"pending");
  noEnd();
  const [first, deferred] = await overlap(confirm(93),"BEGIN; "+close+" ROLLBACK;");
  assert.equal(first.read().status,"pending");
  assert.equal(deferred.read().status,"bagging");
  noEnd();
  console.log("PASS native flight close rollback and both lock orders with two pending registrations");

  const [ended, mixed] = await overlap(close,bundle);
  assert.equal(ended.read().status,"bagging");
  const receipt=mixed.read();
  assert.equal(receipt.status,"PARTIALLY_CONFIRMED");
  assert.equal(receipt.registration.status,"NEEDS_REVIEW");
  assert.equal(receipt.services.status,"CONFIRMED");
  assert.equal(receipt.services.confirmed_total,80000);
  assert.equal(receipt.services.orders.length,1);
  assert.equal(receipt.services.orders[0].kind,"ride");
  assert.deepEqual(JSON.parse(sql(bundle)),receipt);
  assert.equal(sql(`SELECT reserved FROM public.assistant_inventory WHERE id='${slot}'`),"1");
  for (const chat of [95,96]) assert.equal(JSON.parse(sql(confirm(chat))).status,"declined");
  assert.deepEqual(JSON.parse(sql(confirm(92))),admitted.read());
  assert.deepEqual(JSON.parse(sql(confirm(93))),first.read());
  assert.equal(sql(`SELECT count(*),count(*) FILTER(WHERE r.status='pending'),count(DISTINCT r.player_id)
    FROM public.tournament_registrations r WHERE r.tournament_id='${tour}'`),"3|2|3");
  assert.equal(sql(`SELECT count(*),bool_and(registration_id='${paid}'),sum(applied_amount)
    FROM public.cashier_buyin_movements WHERE tournament_id='${tour}'`),"1|t|100000");
  assert.equal(sql(`SELECT count(*),bool_and(e.registration_id='${paid}')
    FROM public.multi_day_flight_roster_v1 f JOIN public.tournament_entries e ON e.id=f.entry_id
    WHERE f.flight_tournament_id='${tour}'`),"1|t");
  assert.equal(sql(`SELECT count(*) FROM public.assistant_registration_quotes
    WHERE id IN ('${quote.get(94)}','${quote.get(95)}','${quote.get(96)}')
      AND registration_id IS NULL AND confirmed_at IS NULL`),"3");
  console.log("PASS closure wins over bundle, one ride on replay, no new charges, stale registration and re-entry refused");
}
