import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceCampaigns(context) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const manager = "'91000000-0000-4000-8000-000000000003'";
  const owner = "'91000000-0000-4000-8000-000000000001'";
  const as = actor => `SET ROLE authenticated; SET request.jwt.claim.sub=${actor};`;
  const grant = () => sql(`${as(owner)}
    SELECT public.assistant_campaign_delegate(${club},${manager},true,NULL)->>${manager}::text;`).trim();
  const revoke = id => `${as(owner)}
    SELECT public.assistant_campaign_delegate(${club},${manager},false,'${id}');`;
  const preview = () => {
    const id = sql(`INSERT INTO public.marketing_posts(id,club_id,source_kind,body)
      VALUES(gen_random_uuid(),${club},'auto_event','race') RETURNING id;`).trim();
    const rev = sql(`${as(manager)}
      SELECT public.assistant_campaign_preview(${club},'${id}',NULL)->>'id';`).trim();
    assert.match(rev, /^[a-f0-9-]{36}$/);
    return { id, rev };
  };
  // Normalize only the expected authorization and conflicting-decision errors.
  // The wrapper uses invoker rights and exists solely in the disposable database.
  sql(`CREATE FUNCTION public.fixture_campaign_decide(r uuid, choice boolean) RETURNS jsonb
    LANGUAGE plpgsql AS $$
    BEGIN RETURN public.assistant_campaign_decide(${club},r,choice);
    EXCEPTION WHEN insufficient_privilege THEN RETURN '{"status":"denied"}';
    WHEN invalid_parameter_value THEN RETURN '{"status":"conflict"}';
    END $$;`);
  const decide = (rev, choice=true) => `${as(manager)} SELECT public.fixture_campaign_decide('${rev}',${choice});`;
  const audit = id => sql(`SELECT m.status,count(r.approved_at),count(r.rejected_at)
    FROM public.marketing_posts m JOIN public.assistant_campaign_reviews r ON r.post_id=m.id
    WHERE m.id='${id}' GROUP BY m.status;`).trim();

  for (const revokeFirst of [true,false]) {
    const key = grant();
    const { id, rev } = preview();
    const commands = [revoke(key),decide(rev)];
    const result = revokeFirst ? await overlap(...commands) : await overlap(commands[1],commands[0]);
    assert.deepEqual(result[revokeFirst ? 0 : 1].read(), {});
    assert.equal(result[revokeFirst ? 1 : 0].read().status, revokeFirst ? "denied" : "ok");
    assert.equal(audit(id), revokeFirst ? "draft|0|0" : "scheduled|1|0");
    if (!revokeFirst) {
      assert.equal(sql(`UPDATE public.marketing_posts SET status='processing',claimed_at=clock_timestamp()
        WHERE id='${id}';
        SELECT public.assistant_campaign_can_send(id,claimed_at,'telegram','TEST-B',
          jsonb_build_object('title',title,'body',body,'media_urls',media_urls,'hashtags',hashtags,
            'club_id',club_id,'channels',channels))
        FROM public.marketing_posts WHERE id='${id}';`).trim(),"f");
    }
  }
  console.log("PASS observed revoke/approve locks in both orders, revoked decision cannot dispatch");
  grant();
  for (const [first,second] of [[true,true],[true,false],[false,true]]) {
    const {id,rev} = preview();
    const [a,b] = await overlap(decide(rev,first),decide(rev,second));
    assert.equal(a.read().status,first ? "ok" : "rejected");
    assert.equal(b.read().status,first===second ? "recorded" : "conflict");
    assert.equal(audit(id),first ? "scheduled|1|0" : "draft|0|1");
  }
  console.log("PASS simultaneous repeated and opposing decisions preserve exactly one outcome");
  const { id, rev } = preview();
  sql(decide(rev));
  sql(`UPDATE public.marketing_posts SET status='processing',claimed_at=clock_timestamp() WHERE id='${id}';`);
  const attempt = followup => `SET ROLE service_role; SELECT to_json(public.assistant_campaign_begin_send(
    '${id}', current_setting('fixture.claim')::timestamptz,'telegram','TEST-B',
    '{"title":null,"body":"race","media_urls":[],"hashtags":[],"club_id":${JSON.stringify(club.slice(1,-1))},"channels":["telegram"]}',
    ${followup}));`;
  const claim = () => "SET fixture.claim='" + sql(`SELECT claimed_at FROM public.marketing_posts WHERE id='${id}'`).trim() + "';";
  const original = claim();
  assert.equal(sql(original + attempt(true)).trim(),"false");
  for(const followup of [false,true]) {
    const command = original + attempt(followup);
    const [winner,replay] = await overlap(command,command);
    assert.equal(winner.read(),true);
    assert.equal(replay.read(),false);
  }
  sql(`UPDATE public.marketing_posts SET claimed_at=clock_timestamp() WHERE id='${id}'`);
  assert.equal(sql(claim() + attempt(false)).trim(),"false");
  assert.equal(sql(claim() + attempt(true)).trim(),"false");
  assert.equal(sql("SELECT count(*) FROM public.assistant_campaign_attempts").trim(),"1");
  console.log("PASS concurrent main and follow-up reservations, no replay on lost receipt or new claim");
  const attemptId = sql("SELECT attempt_id FROM public.assistant_campaign_attempts").trim();
  const review = outcome => `${as(owner)} SELECT to_json(public.assistant_campaign_review_delivery(${club},
    '${attemptId}','${outcome}','TEST-123'));`;
  const list = history => JSON.parse(sql(`${as(owner)} SELECT public.assistant_campaign_delivery_list(${club},${history});`));
  assert.equal(list(false).items[0].ready,false);
  assert.equal(sql(review("partial")).trim(),"false");
  sql(`UPDATE public.assistant_campaign_attempts SET attempted_at=now()-interval '10 minutes';
    UPDATE public.assistant_campaign_attempts SET followup_at=now()-interval '8 minutes';`);
  assert.equal(list(false).items[0].ready,false);
  sql(`UPDATE public.assistant_campaign_attempts SET attempted_at=now();
    UPDATE public.assistant_campaign_attempts SET followup_at=now()-interval '8 minutes';
    UPDATE public.assistant_campaign_attempts SET attempted_at=now()-interval '10 minutes';`);
  assert.equal(list(false).items[0].ready,true);
  const [left,right] = await overlap(review("partial"),review("absent"));
  assert.equal(left.read(),true);
  assert.equal(right.read(),false);
  assert.equal(sql(review("partial")).trim(),"true");
  assert.equal(list(false).items.length,0);
  assert.equal(list(true).items[0].outcome,"partial");
  sql(`INSERT INTO public.post_channel_status(post_id,channel,club_id,status,sent_at,external_message_id)
    VALUES('${id}','telegram',${club},'sent',now(),'late-receipt');`);
  const late = list(true).items[0];
  assert.equal(late.receipt,"late-receipt");
  assert.equal(late.outcome,"partial");
  assert.equal(sql(claim()+attempt(false)).trim(),"false");
  sql(`${as(manager)} DO $$ BEGIN
    BEGIN PERFORM public.assistant_campaign_delivery_list(${club},true);
    RAISE EXCEPTION 'foreign history'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM public.assistant_campaign_review_delivery(${club},'${attemptId}','partial','TEST-123');
    RAISE EXCEPTION 'foreign review'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END $$;`);
  console.log("PASS owner reconciliation grace period, concurrent conflict, replay, late receipt and restricted staff");
}

// One fresh private-http audience per ordering. No provider is contacted.
export async function racePrivateStop(context, stopFirst) {
  const { sql } = context;
  const overlap = overlappingTransactions(context);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const owner = "SET ROLE authenticated; SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';";
  const worker = "SET ROLE service_role;";
  const batch = sql("SELECT id FROM public.assistant_private_batches WHERE bot=411").trim();
  assert.match(batch, /^[a-f0-9-]{36}$/);
  const claim = `${worker} SELECT public.assistant_private_claim(${club},'${batch}',411);`;
  const job = JSON.parse(sql(claim));
  assert.match(job.attempt, /^[a-f0-9-]{36}$/);
  assert.equal(job.chat,81);
  const stop = `${owner} SELECT to_json(public.assistant_private_stop(${club},'${batch}'));`;
  const authorize = `${worker} SELECT coalesce(to_json(public.assistant_private_authorize(
    ${club},411,'${job.attempt}',81,'${job.body.replaceAll("'","''")}')),'null'::json);`;
  const [first,second] = stopFirst ? await overlap(stop,authorize) : await overlap(authorize,stop);
  assert.equal(first.read(),true);
  assert.equal(second.read(),stopFirst ? false : true);
  assert.equal(sql(claim).trim(),"");
  assert.equal(sql(authorize).trim(),stopFirst ? "false" : "null");
  assert.equal(sql(stop).trim(),"true");
  const finish = `${worker} SELECT public.assistant_private_finish(${club},'${job.attempt}','accepted',701);`;
  assert.equal(sql(finish).trim(),stopFirst ? "f" : "t");
  const summary = JSON.parse(sql(`${owner} SELECT public.assistant_private_summary(${club},'${batch}');`));
  assert.equal(summary.stopped,stopFirst ? 5 : 4);
  assert.equal(summary.accepted,stopFirst ? 0 : 1);
  assert.equal(summary.total,5);
  assert.equal(sql(`SELECT count(*) FROM public.assistant_private_recipients WHERE batch='${batch}'
    AND finished_at IS NOT NULL AND ((state='suppressed' AND authorized_at IS NULL AND message_id IS NULL)
    OR (state='accepted' AND authorized_at IS NOT NULL AND message_id=701 AND attempt='${job.attempt}'));`).trim(),"5");
  console.log("PASS observed blocking, stop replay, authorization replay and receipt conservation",
    stopFirst ? "stop first" : "authorization first");
}
