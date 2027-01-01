-- WIP isolated TEST only. Controlled timeout uses current authority and server time.
-- Owner-gated production apply/Edge/cron activation is not approved.
-- Rollback: stop the new timeout consumer, retain immutable history and receipts.
BEGIN;
DO $parents$
DECLARE target record;
BEGIN
  FOR target IN SELECT * FROM(VALUES
    ('public.op_timeout_sweep()','a80cb2e687857a7cce86382cd69201e6'),
    ('public.op_tournament_action_context_v1(uuid,uuid,jsonb)','06e4a6894a1ccb1da6c180d08b33cc7a'),
    ('public.op_tournament_submit_action_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,integer,text)','cb7ede29f6007b033cc4e584fa194db9')
  )p(signature,digest)LOOP
    IF to_regprocedure(target.signature)IS NULL OR md5(pg_get_functiondef(to_regprocedure(target.signature)))IS DISTINCT FROM target.digest THEN
      RAISE EXCEPTION 'tournament_timeout_parent_drift: %',target.signature;END IF;
  END LOOP;
END $parents$;

CREATE TABLE online_tournament_private.timeout_requests_v1(
  hand_id uuid NOT NULL REFERENCES public.online_poker_hands(id),
  expected_state_version int NOT NULL CHECK(expected_state_version>=0),
  player_id uuid NOT NULL REFERENCES auth.users(id),
  request_key text NOT NULL UNIQUE,
  receipt jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(hand_id,expected_state_version)
);
ALTER TABLE online_tournament_private.timeout_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE online_tournament_private.timeout_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER timeout_requests_freeze_v1 BEFORE UPDATE OR DELETE
  ON online_tournament_private.timeout_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION public.op_tournament_timeout_jobs_v1(p_limit int DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE jobs jsonb;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'tournament_timeout_limit_invalid' USING ERRCODE='22023';END IF;
  SELECT coalesce(jsonb_agg(job ORDER BY deadline,hand_id),'[]'::jsonb)INTO jobs FROM(
    SELECT h.id hand_id,h.act_deadline deadline,jsonb_build_object('handId',h.id,'expectedStateVersion',h.state_version)job
    FROM public.online_poker_hands h
    JOIN online_tournament_private.round_tables_v1 m ON m.hand_id=h.id AND m.online_table_id=h.table_id AND m.state='running'
    JOIN online_tournament_private.table_bindings_v1 tb ON tb.online_table_id=h.table_id AND tb.table_epoch=m.table_epoch
    JOIN online_tournament_private.runtimes_v1 rt ON rt.tournament_id=m.tournament_id AND rt.phase='running'
    JOIN public.clubs c ON c.id=rt.club_id
    JOIN online_tournament_private.runner_leases_v1 l ON l.online_table_id=h.table_id
      AND l.runtime_epoch=rt.runtime_epoch AND l.table_epoch=tb.table_epoch
    WHERE public.op_is_enabled()AND h.status='betting'AND h.act_deadline<clock_timestamp()
      AND l.expires_at>clock_timestamp()AND(c.owner_id=l.actor_id OR public.is_club_floor(l.actor_id,c.id))
      AND online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'='running'
    ORDER BY h.act_deadline,h.id LIMIT p_limit
  )due;
  RETURN jsonb_build_object('version',1,'jobs',jobs);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_timeout_jobs_v1(int)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_timeout_jobs_v1(int)TO service_role;

CREATE FUNCTION public.op_tournament_timeout_context_v1(p_hand_id uuid,p_expected_state_version int)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.online_poker_hands%ROWTYPE;m online_tournament_private.round_tables_v1%ROWTYPE;
  rt online_tournament_private.runtimes_v1%ROWTYPE;l online_tournament_private.runner_leases_v1%ROWTYPE;
  player uuid;entry uuid;ee bigint;expectation jsonb;context jsonb;
BEGIN
  IF p_hand_id IS NULL OR p_expected_state_version IS NULL OR p_expected_state_version<0 THEN
    RAISE EXCEPTION 'tournament_timeout_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO m FROM online_tournament_private.round_tables_v1 WHERE hand_id=p_hand_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_timeout_hand_not_controlled' USING ERRCODE='42501';END IF;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=m.tournament_id;
  SELECT * INTO l FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=m.online_table_id;
  PERFORM online_tournament_private.assert_runner_v1(l.actor_id,m.online_table_id,l.session_id,rt.runtime_epoch,m.table_epoch,l.lease_epoch);
  SELECT * INTO h FROM public.online_poker_hands WHERE id=p_hand_id AND table_id=m.online_table_id FOR SHARE;
  IF h.state_version IS DISTINCT FROM p_expected_state_version THEN RETURN jsonb_build_object('outcome','race_lost');END IF;
  IF NOT public.op_is_enabled()OR rt.phase<>'running'
    OR online_tournament_private.clock_context_v1(m.tournament_id)->>'status'IS DISTINCT FROM 'running'THEN
    RETURN jsonb_build_object('outcome','waiting');END IF;
  IF h.status IS DISTINCT FROM 'betting'OR h.act_deadline IS NULL OR h.act_deadline>clock_timestamp()
    OR h.to_act_seat IS NULL THEN RETURN jsonb_build_object('outcome','not_due');END IF;
  SELECT (s->>'playerId')::uuid INTO player FROM jsonb_array_elements(h.state->'seats')s
    WHERE(s->>'seat')::int=h.to_act_seat AND s->>'status'='active';
  SELECT b.entry_id,b.entry_epoch INTO entry,ee FROM online_tournament_private.seat_bindings_v1 b
    JOIN online_tournament_private.entries_v1 e ON e.entry_id=b.entry_id AND e.player_id=player
    WHERE b.online_table_id=m.online_table_id AND b.seat_no=h.to_act_seat;
  IF player IS NULL OR entry IS NULL THEN RAISE EXCEPTION 'tournament_timeout_entry_invalid' USING ERRCODE='42501';END IF;
  expectation:=jsonb_build_object('tableId',m.online_table_id,'entryId',entry,'entryEpoch',ee::text,
    'runtimeEpoch',rt.runtime_epoch::text,'tableEpoch',m.table_epoch::text,'roundNo',m.round_no::text,'leaseEpoch',l.lease_epoch::text);
  context:=public.op_tournament_action_context_v1(player,p_hand_id,expectation);
  PERFORM online_tournament_private.assert_runner_v1(l.actor_id,m.online_table_id,l.session_id,rt.runtime_epoch,m.table_epoch,l.lease_epoch);
  RETURN context||jsonb_build_object('actorUserId',player);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_timeout_context_v1(uuid,int)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_timeout_context_v1(uuid,int)TO service_role;

CREATE FUNCTION public.op_tournament_timeout_commit_v1(p_authority jsonb,p_hand_id uuid,p_actor_user_id uuid,
  p_action jsonb,p_new_state jsonb,p_board_future jsonb,p_events jsonb,p_expected_state_version int)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE h public.online_poker_hands%ROWTYPE;prior online_tournament_private.timeout_requests_v1%ROWTYPE;
  tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;tour uuid;context jsonb;seat jsonb;
  forced text;key text;result jsonb;
BEGIN
  IF jsonb_typeof(p_authority)IS DISTINCT FROM 'object'OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>9
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch','roundNo','entryId','entryEpoch'])
    OR p_hand_id IS NULL OR p_actor_user_id IS NULL OR p_expected_state_version IS NULL OR p_expected_state_version<0 THEN
    RAISE EXCEPTION 'tournament_timeout_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;le:=(p_authority->>'leaseEpoch')::bigint;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  -- Lease lock above serializes the receipt lookup with every controlled writer.
  SELECT * INTO prior FROM online_tournament_private.timeout_requests_v1
    WHERE hand_id=p_hand_id AND expected_state_version=p_expected_state_version;
  IF FOUND THEN
    IF prior.player_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    result:=public.op_tournament_submit_action_v1(p_authority,p_hand_id,p_actor_user_id,p_action,p_new_state,
      p_board_future,p_events,p_expected_state_version,prior.request_key);
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN result;
  END IF;
  context:=public.op_tournament_action_context_v1(p_actor_user_id,p_hand_id,
    p_authority-ARRAY['actorId','sessionId']);
  IF context->'authority'IS DISTINCT FROM p_authority THEN
    RAISE EXCEPTION 'tournament_timeout_authority_stale' USING ERRCODE='PT409';END IF;
  SELECT * INTO h FROM public.online_poker_hands WHERE id=p_hand_id AND table_id=tab FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_timeout_hand_invalid' USING ERRCODE='42501';END IF;
  IF h.state_version IS DISTINCT FROM p_expected_state_version THEN RETURN jsonb_build_object('outcome','race_lost');END IF;
  SELECT tournament_id INTO tour FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=tab;
  IF context->>'outcome'IS DISTINCT FROM 'ok'OR NOT public.op_is_enabled()
    OR online_tournament_private.clock_context_v1(tour)->>'status'IS DISTINCT FROM 'running'THEN
    RETURN jsonb_build_object('outcome','waiting');END IF;
  IF h.status IS DISTINCT FROM 'betting'OR h.act_deadline IS NULL OR h.act_deadline>clock_timestamp()
    OR h.to_act_seat IS NULL THEN RETURN jsonb_build_object('outcome','not_due');END IF;
  SELECT s INTO seat FROM jsonb_array_elements(h.state->'seats')s WHERE(s->>'seat')::int=h.to_act_seat;
  IF seat->>'playerId'IS DISTINCT FROM p_actor_user_id::text OR seat->>'status'IS DISTINCT FROM 'active'THEN
    RAISE EXCEPTION 'tournament_timeout_actor_invalid' USING ERRCODE='42501';END IF;
  forced:=CASE WHEN(h.state->>'currentBet')::bigint-(seat->>'committed')::bigint<=0 THEN 'check'ELSE 'fold'END;
  IF p_action IS DISTINCT FROM jsonb_build_object('type',forced,'seat',h.to_act_seat)THEN
    RAISE EXCEPTION 'tournament_timeout_forced_action_invalid' USING ERRCODE='22023';END IF;
  key:='timeout_'||gen_random_uuid()::text;
  result:=public.op_tournament_submit_action_v1(p_authority,p_hand_id,p_actor_user_id,p_action,p_new_state,
    p_board_future,p_events,p_expected_state_version,key);
  IF result->>'outcome'IS DISTINCT FROM 'ok'THEN
    RAISE EXCEPTION 'tournament_timeout_commit_rejected' USING ERRCODE='PT409';END IF;
  INSERT INTO online_tournament_private.timeout_requests_v1(hand_id,expected_state_version,player_id,request_key,receipt)
    VALUES(p_hand_id,p_expected_state_version,p_actor_user_id,key,result);
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_timeout_commit_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,int)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_timeout_commit_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,int)TO service_role;

-- Generic sweep must never attempt the legacy writer for a controlled hand.
DO $generic$
DECLARE definition text;anchor text;
BEGIN
  definition:=pg_get_functiondef('public.op_timeout_sweep()'::regprocedure);
  anchor:='AND status = ''betting'' AND act_deadline IS NOT NULL AND act_deadline < now()';
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'tournament_timeout_generic_anchor_drift';END IF;
  definition:=replace(definition,anchor,anchor||E'\n        AND NOT EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 controlled WHERE controlled.online_table_id=online_poker_hands.table_id)');
  EXECUTE definition;
END $generic$;
COMMIT;
