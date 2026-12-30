import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";

export async function finalPayoutRace(context) {
  const {sql, env, port} = context;
  assert.equal(env.PGHOST,"127.0.0.1");
  assert.equal(port,"56483");
  assert.equal(env.PGDATABASE,"vinpoker_ops_ai_archive");
  const [club,actor,tour,event]=sql(`SELECT club_id,actor_id,final_tournament_id,event_id
    FROM public.multi_day_payout_finalizations_v1
    WHERE current_database()='vinpoker_ops_ai_archive' AND inet_server_port()=56483
      AND inet_server_addr()='127.0.0.1'::inet AND NOT EXISTS(SELECT FROM public.tournament_prize_payments)
      AND NOT EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))`).split("|");
  for(const id of [club,actor,tour,event]) assert.match(id,/^[a-f0-9-]{36}$/);
  const auth=`SET request.jwt.claims='{"role":"authenticated","sub":"${actor}"}'; SET ROLE authenticated;`;
  const overlap=overlappingTransactions(context);
  const balance=()=>sql(`SELECT public.assistant_digest_payout_due('${club}'),count(*),coalesce(sum(prize_amount),0)::bigint
    FROM public.tournament_prize_payments WHERE tournament_id='${tour}';`);
  assert.equal(balance(),"200000|0|0");
  for(const rank of [2,1]){
    const command=request=>auth+` SELECT public.record_multi_day_prize_payment_v1('${event}',
      (p->>'multiDayParticipationId')::uuid,'cash',p->>'confirmationToken','${request}')
      FROM jsonb_array_elements(public.get_tournament_payout_recipients('${tour}')->'places') p
      WHERE p->>'finishedPlace'='${rank}';`;
    const first=command(randomUUID());
    const [a,b]=await overlap(first,rank===2?first:command(randomUUID()));
    assert.equal(a.read().outcome,"recorded");
    if(rank===2) assert.deepEqual(b.read(),a.read());
    else assert.equal(b.read().error,"payout_confirmation_stale");
    assert.equal(balance(),rank===2?"130000|1|70000":"0|2|200000");
  }
  console.log("PASS overlapping same and distinct cash intents, one record per rank, conserved Owner liability");
}
