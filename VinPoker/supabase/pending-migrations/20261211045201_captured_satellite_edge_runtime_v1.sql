-- CLI scaffold20261211045201. CRITICAL source-only full canonical396 LF successor.
-- Exact scheduler bodies are byte-proved equal to captured original CRLF.
-- Entire original396 installer retained except two raw encoding preimages.
-- Existing feature gate, runner authority, immutable history and ACLs retained.
-- No Edge deployment, cron creation, network calls or feature activation here.
-- Recovery: hold new consumers and retain committed hands/actions/receipts;
-- use separately reviewed forward recovery, never restore an older database.
BEGIN;
DO $admit$
DECLARE dependency record;expected_new record;
 pins constant jsonb:='[{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"4520253d98fc943da452b15f6c947689","owner":"postgres","config":["search_path=\"\""],"signature":"centerpoint_private.assert_tournament_ops_release_v1(uuid)"},{"acl":["postgres=X/postgres"],"hash":"9c8d21643594cba9e23569f17ae0d951","owner":"postgres","config":["search_path=\"\""],"signature":"online_tournament_private.assert_runner_v1(uuid, uuid, uuid, bigint, bigint, bigint)"},{"acl":["postgres=X/postgres"],"hash":"7c5352adb6d2b6e513895153b0d8bf54","owner":"postgres","config":["search_path=\"\""],"signature":"online_tournament_private.assert_scope_v1(uuid, uuid, uuid)"},{"acl":["postgres=X/postgres","anon=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"61ae9468403a4ca81a5e1d2ebd5841c4","owner":"postgres","config":["search_path=\"\""],"signature":"online_tournament_private.can_read_table_v1(uuid)"},{"acl":["postgres=X/postgres"],"hash":"be149a153160ce49d0022c49fc0af193","owner":"postgres","config":["search_path=\"\""],"signature":"online_tournament_private.clock_context_v1(uuid)"},{"acl":["postgres=X/postgres"],"hash":"7f15660f2c90d4fb5f7f1d786878085b","owner":"postgres","config":["search_path=\"\""],"signature":"online_tournament_private.open_round_v1(uuid, uuid, bigint, bigint, uuid)"},{"acl":["=X/postgres","postgres=X/postgres","anon=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"28967d0f86ef7c2ed5c583884a67214c","owner":"postgres","config":["search_path=public"],"signature":"public.is_club_floor(uuid, uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"6e1b08a68d8763e026e5ca59862a23e0","owner":"postgres","config":["search_path=public"],"signature":"public.op_is_enabled()"},{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"c65f98fb06701577b047d608e78f2d6a","owner":"postgres","config":["search_path=public"],"signature":"public.op_load_action_context(uuid)"},{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"04f7c4305f56fd422cf430882ddce17e","owner":"postgres","config":["search_path=public"],"signature":"public.op_run_due_table_ticks(integer)"},{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"2fe6bfac6a13773356f24e2f17b5f9f9","owner":"postgres","config":["search_path=public"],"signature":"public.op_table_runner_diag(integer)"},{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"91160499edde023f8943db5fdf613d78","owner":"postgres","config":["search_path=\"\""],"signature":"public.op_tournament_start_context_v1(uuid, uuid, uuid, bigint, bigint, bigint)"}]'::jsonb;
 names constant jsonb:='[{"schema":"online_tournament_private","name":"assert_player_v1"},{"schema":"public","name":"op_tournament_runner_jobs_v1"},{"schema":"public","name":"op_tournament_prepare_tick_v1"},{"schema":"public","name":"op_tournament_table_state_v1"},{"schema":"public","name":"op_tournament_action_context_v1"},{"schema":"public","name":"op_tournament_get_action_receipt_v1"}]'::jsonb;
BEGIN
 IF current_user<>'postgres'THEN RAISE EXCEPTION 'captured_edge396_parent_drift';END IF;
 FOR dependency IN SELECT * FROM jsonb_to_recordset(pins)AS x(signature text,hash text,owner text,acl text[],config text[]) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(dependency.signature)AND p.proowner=dependency.owner::regrole AND p.proacl::text[]=dependency.acl AND p.proconfig IS NOT DISTINCT FROM dependency.config AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=dependency.hash)OR(SELECT count(*)FROM pg_proc p WHERE p.pronamespace=(SELECT pronamespace FROM pg_proc WHERE oid=to_regprocedure(dependency.signature))AND p.proname=(SELECT proname FROM pg_proc WHERE oid=to_regprocedure(dependency.signature)))<>1 THEN RAISE EXCEPTION 'captured_edge396_parent_drift';END IF;
 END LOOP;
 FOR expected_new IN SELECT * FROM jsonb_to_recordset(names)AS x(schema text,name text) LOOP
  IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE ns.nspname=expected_new.schema AND p.proname=expected_new.name)THEN RAISE EXCEPTION 'captured_edge396_collision';END IF;
 END LOOP;
END $admit$;
-- BEGIN EXACT EDGE396 INSTALLER
-- WIP: actual manual Edge / automatic runner consumers. Isolated TEST only.
-- Rollback: stop new Edge consumers, retain immutable receipts/history; never
-- restore an older database over hands/actions already committed by this path.


CREATE FUNCTION online_tournament_private.assert_player_v1(p_actor uuid,p_entry uuid,p_tournament uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
  IF p_actor IS NULL OR NOT EXISTS(
    SELECT 1 FROM online_tournament_private.entries_v1 frozen
    JOIN public.tournament_entries e ON e.id=frozen.entry_id AND e.player_id=frozen.player_id AND e.tournament_id=frozen.tournament_id
    JOIN public.tournament_registrations reg ON reg.id=frozen.registration_id AND reg.player_id=frozen.player_id AND reg.tournament_id=frozen.tournament_id
    JOIN public.tournaments t ON t.id=e.tournament_id AND t.club_id=reg.club_id
    JOIN online_tournament_private.runtimes_v1 rt ON rt.tournament_id=t.id AND rt.club_id=t.club_id
    WHERE frozen.entry_id=p_entry AND frozen.tournament_id=p_tournament AND frozen.player_id=p_actor
      AND e.status<>'cancelled' AND reg.status='confirmed'
  )THEN RAISE EXCEPTION 'tournament_edge_player_not_allowed' USING ERRCODE='42501';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_player_v1(uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;

-- Never creates, renews or takes over an operator's lease. A cron caller can
-- use only an existing currently authorized Floor/owner session.
CREATE FUNCTION public.op_tournament_runner_jobs_v1(p_limit int DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE jobs jsonb;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'tournament_edge_limit_invalid' USING ERRCODE='22023';END IF;
  SELECT coalesce(jsonb_agg(job ORDER BY table_id),'[]'::jsonb)INTO jobs FROM(
    SELECT tb.online_table_id table_id,jsonb_build_object('tableId',tb.online_table_id,'actorId',l.actor_id,'sessionId',l.session_id,
      'runtimeEpoch',rt.runtime_epoch::text,'tableEpoch',tb.table_epoch::text,'leaseEpoch',l.lease_epoch::text)job
    FROM online_tournament_private.table_bindings_v1 tb
    JOIN online_tournament_private.runtimes_v1 rt ON rt.tournament_id=tb.tournament_id
    JOIN public.tournaments t ON t.id=rt.tournament_id AND t.club_id=rt.club_id
    JOIN public.clubs c ON c.id=rt.club_id
    JOIN online_tournament_private.runner_leases_v1 l ON l.online_table_id=tb.online_table_id
      AND l.runtime_epoch=rt.runtime_epoch AND l.table_epoch=tb.table_epoch
    WHERE rt.phase='running'AND l.expires_at>clock_timestamp()
      AND(c.owner_id=l.actor_id OR public.is_club_floor(l.actor_id,c.id))
    ORDER BY tb.online_table_id LIMIT p_limit
  )due;
  RETURN jsonb_build_object('version',1,'jobs',jobs);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_runner_jobs_v1(int)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_runner_jobs_v1(int)TO service_role;

CREATE FUNCTION public.op_tournament_prepare_tick_v1(p_authority jsonb,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;tour uuid;
  rd online_tournament_private.rounds_v1%ROWTYPE;prior online_tournament_private.start_requests_v1%ROWTYPE;
  phase text;context jsonb;opened jsonb;clock jsonb;
BEGIN
  IF p_request_id IS NULL OR jsonb_typeof(p_authority)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>6
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch'])THEN
    RAISE EXCEPTION 'tournament_edge_authority_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;le:=(p_authority->>'leaseEpoch')::bigint;
  IF tab IS NULL OR actor IS NULL OR session IS NULL OR re IS NULL OR te IS NULL OR le IS NULL OR least(re,te,le)<1 THEN
    RAISE EXCEPTION 'tournament_edge_authority_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT b.tournament_id,r.phase INTO tour,phase FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-start:'||actor::text||':'||p_request_id::text,0));
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT * INTO prior FROM online_tournament_private.start_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload->>'tableId'IS DISTINCT FROM tab::text OR prior.payload->>'runtimeEpoch'IS DISTINCT FROM re::text
      OR prior.payload->>'tableEpoch'IS DISTINCT FROM te::text THEN
      RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('status','replayed','receipt',prior.receipt||jsonb_build_object('replayed',true));
  END IF;
  clock:=online_tournament_private.clock_context_v1(tour);
  IF phase<>'running'OR clock->>'status'IS DISTINCT FROM 'running'THEN
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('status','waiting','reason','clock_not_running');END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1((SELECT club_id FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour));
  SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=tour ORDER BY round_no DESC LIMIT 1;
  IF rd.round_no IS NULL OR rd.state='complete'THEN
    opened:=online_tournament_private.open_round_v1(actor,tour,re,coalesce(rd.round_no,0),p_request_id);
    IF opened->>'status'IS DISTINCT FROM 'round_opened'THEN
      PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
      RETURN jsonb_build_object('status','waiting','reason',opened->>'status');END IF;
  END IF;
  context:=public.op_tournament_start_context_v1(tab,actor,session,re,te,le);
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  RETURN context;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_prepare_tick_v1(jsonb,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_prepare_tick_v1(jsonb,uuid)TO service_role;

-- Current table metadata only. Player intent captures these epochs; neither
-- hole cards nor the operator's opaque session identity is sent to a player.
CREATE FUNCTION public.op_tournament_table_state_v1(p_table_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour uuid;club uuid;result jsonb;operator boolean;
BEGIN
  SELECT b.tournament_id,r.club_id INTO tour,club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  IF actor IS NULL OR tour IS NULL OR NOT online_tournament_private.can_read_table_v1(p_table_id)THEN
    RAISE EXCEPTION 'tournament_edge_table_not_allowed' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id FOR SHARE;
  operator:=EXISTS(SELECT 1 FROM public.clubs WHERE id=club AND owner_id=actor)OR public.is_club_floor(actor,club);
  SELECT jsonb_build_object('version',1,'tableId',p_table_id,'tournamentId',tour,'phase',r.phase,
    'runtimeEpoch',r.runtime_epoch::text,'tableEpoch',b.table_epoch::text,'roundNo',rd.round_no::text,
    'handId',m.hand_id,'memberState',m.state,'operator',operator,
    'lease',CASE WHEN l.online_table_id IS NOT NULL THEN jsonb_build_object('leaseEpoch',l.lease_epoch::text,'expiresAt',l.expires_at,
      'current',l.runtime_epoch=r.runtime_epoch AND l.table_epoch=b.table_epoch AND l.expires_at>clock_timestamp())
      ||CASE WHEN operator THEN jsonb_build_object('actorId',l.actor_id,'sessionId',l.session_id)ELSE '{}'::jsonb END END,
    'entry',(SELECT jsonb_build_object('entryId',s.entry_id,'entryEpoch',s.entry_epoch::text,'seat',s.seat_no)
      FROM online_tournament_private.seat_bindings_v1 s JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
      WHERE s.online_table_id=p_table_id AND e.player_id=actor))INTO result
  FROM online_tournament_private.table_bindings_v1 b JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id
  LEFT JOIN online_tournament_private.runner_leases_v1 l ON l.online_table_id=b.online_table_id
  LEFT JOIN LATERAL(SELECT * FROM online_tournament_private.rounds_v1 WHERE tournament_id=tour ORDER BY round_no DESC LIMIT 1)rd ON true
  LEFT JOIN online_tournament_private.round_tables_v1 m ON m.tournament_id=tour AND m.round_no=rd.round_no AND m.online_table_id=b.online_table_id
  WHERE b.online_table_id=p_table_id;
  IF NOT online_tournament_private.can_read_table_v1(p_table_id)OR(operator AND NOT(
    EXISTS(SELECT 1 FROM public.clubs WHERE id=club AND owner_id=actor)OR public.is_club_floor(actor,club)))THEN
    RAISE EXCEPTION 'tournament_edge_table_not_allowed' USING ERRCODE='42501';END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_table_state_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_table_state_v1(uuid)TO authenticated;

CREATE FUNCTION public.op_tournament_action_context_v1(p_player_id uuid,p_hand_id uuid,p_expectation jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab uuid;tour uuid;club uuid;entry uuid;ee bigint;re bigint;te bigint;rn bigint;le bigint;
  l online_tournament_private.runner_leases_v1%ROWTYPE;context jsonb;authority jsonb;
BEGIN
  IF p_player_id IS NULL OR p_hand_id IS NULL OR jsonb_typeof(p_expectation)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_expectation))<>7
    OR NOT(p_expectation?&ARRAY['tableId','entryId','entryEpoch','runtimeEpoch','tableEpoch','roundNo','leaseEpoch'])THEN
    RAISE EXCEPTION 'tournament_edge_expectation_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_expectation->>'tableId')::uuid;entry:=(p_expectation->>'entryId')::uuid;ee:=(p_expectation->>'entryEpoch')::bigint;
  re:=(p_expectation->>'runtimeEpoch')::bigint;te:=(p_expectation->>'tableEpoch')::bigint;
  rn:=(p_expectation->>'roundNo')::bigint;le:=(p_expectation->>'leaseEpoch')::bigint;
  SELECT b.tournament_id,r.club_id INTO tour,club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  PERFORM online_tournament_private.assert_player_v1(p_player_id,entry,tour);
  SELECT * INTO l FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=tab;
  IF l.online_table_id IS NULL OR l.lease_epoch IS DISTINCT FROM le THEN
    RAISE EXCEPTION 'tournament_edge_runner_stale' USING ERRCODE='40001';END IF;
  PERFORM online_tournament_private.assert_runner_v1(l.actor_id,tab,l.session_id,re,te,le);
  PERFORM online_tournament_private.assert_player_v1(p_player_id,entry,tour);
  IF NOT EXISTS(SELECT 1 FROM online_tournament_private.seat_bindings_v1 b
    JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=b.online_table_id AND m.hand_id=p_hand_id AND m.round_no=rn
    JOIN public.tournament_entries e ON e.id=b.entry_id
    WHERE b.online_table_id=tab AND b.entry_id=entry AND b.entry_epoch=ee AND e.player_id=p_player_id AND e.status='seated')THEN
    RAISE EXCEPTION 'tournament_action_entry_stale' USING ERRCODE='40001';END IF;
  IF NOT EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour AND phase='running')THEN
    PERFORM online_tournament_private.assert_runner_v1(l.actor_id,tab,l.session_id,re,te,le);
    PERFORM online_tournament_private.assert_player_v1(p_player_id,entry,tour);
    RETURN jsonb_build_object('outcome','waiting');END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(club);
  context:=public.op_load_action_context(p_hand_id);
  authority:=jsonb_build_object('tableId',tab,'actorId',l.actor_id,'sessionId',l.session_id,
    'runtimeEpoch',re::text,'tableEpoch',te::text,'leaseEpoch',le::text,'roundNo',rn::text,'entryId',entry,'entryEpoch',ee::text);
  PERFORM online_tournament_private.assert_runner_v1(l.actor_id,tab,l.session_id,re,te,le);
  PERFORM online_tournament_private.assert_player_v1(p_player_id,entry,tour);
  RETURN context||jsonb_build_object('authority',authority);
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_action_context_v1(uuid,uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_action_context_v1(uuid,uuid,jsonb)TO service_role;

CREATE FUNCTION public.op_tournament_get_action_receipt_v1(p_hand_id uuid,p_expectation jsonb,p_action jsonb,p_expected_state_version int,p_request_key text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();entry uuid;tour uuid;intent jsonb;prior online_tournament_private.action_requests_v1%ROWTYPE;
BEGIN
  IF p_hand_id IS NULL OR p_expected_state_version IS NULL OR p_expected_state_version<0
    OR length(coalesce(p_request_key,''))NOT BETWEEN 1 AND 128 OR jsonb_typeof(p_expectation)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_expectation))<>7
    OR NOT(p_expectation?&ARRAY['tableId','entryId','entryEpoch','runtimeEpoch','tableEpoch','roundNo','leaseEpoch'])THEN
    RAISE EXCEPTION 'tournament_edge_expectation_invalid' USING ERRCODE='22023';END IF;
  entry:=(p_expectation->>'entryId')::uuid;
  SELECT tournament_id INTO tour FROM online_tournament_private.entries_v1 WHERE entry_id=entry;
  PERFORM online_tournament_private.assert_player_v1(actor,entry,tour);
  PERFORM 1 FROM public.tournaments WHERE id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour FOR SHARE;
  PERFORM online_tournament_private.assert_player_v1(actor,entry,tour);
  intent:=jsonb_build_object('handId',p_hand_id,'playerId',actor,'entryId',entry,
    'entryEpoch',((p_expectation->>'entryEpoch')::bigint)::text,'tableId',(p_expectation->>'tableId')::uuid,
    'runtimeEpoch',((p_expectation->>'runtimeEpoch')::bigint)::text,'tableEpoch',((p_expectation->>'tableEpoch')::bigint)::text,
    'roundNo',((p_expectation->>'roundNo')::bigint)::text,'action',p_action,'expectedStateVersion',p_expected_state_version);
  SELECT * INTO prior FROM online_tournament_private.action_requests_v1 WHERE player_id=actor AND request_key=p_request_key;
  IF NOT FOUND THEN
    PERFORM online_tournament_private.assert_player_v1(actor,entry,tour);
    RETURN jsonb_build_object('status','missing');END IF;
  IF prior.payload IS DISTINCT FROM intent OR prior.hand_id IS DISTINCT FROM p_hand_id THEN
    RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_player_v1(actor,entry,tour);
  RETURN jsonb_build_object('status','found','receipt',jsonb_build_object('outcome','ok','hand_id',p_hand_id,
    'state_version',(prior.receipt->>'state_version')::int,'replayed',true));
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_get_action_receipt_v1(uuid,jsonb,jsonb,int,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_action_receipt_v1(uuid,jsonb,jsonb,int,text)TO authenticated;

-- Keep controlled tournament tables off the legacy cash-game scheduler.
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_run_due_table_ticks(integer)'::regprocedure))IS DISTINCT FROM '04f7c4305f56fd422cf430882ddce17e'THEN RAISE EXCEPTION 'tournament_edge_legacy_scheduler_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_run_due_table_ticks(p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cooldown_secs constant int := 4;   -- inter-hand cooldown (let players see the result)
  v_tables jsonb;
BEGIN
  IF NOT public.op_is_enabled() THEN
    RETURN jsonb_build_object('outcome', 'disabled', 'tables', '[]'::jsonb);
  END IF;

  WITH candidates AS (
    SELECT t.id AS table_id, t.bb AS bb,
           lh.button_seat AS last_button_seat,
           COALESCE(lh.hand_no, 0) AS last_hand_no
    FROM public.online_poker_tables t
    LEFT JOIN LATERAL (
      SELECT h.hand_no, h.button_seat, h.updated_at
      FROM public.online_poker_hands h
      WHERE h.table_id = t.id
      ORDER BY h.hand_no DESC
      LIMIT 1
    ) lh ON true
    WHERE t.status = 'open'
      AND NOT EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 controlled WHERE controlled.online_table_id=t.id)
      -- no active hand on this table
      AND NOT EXISTS (
        SELECT 1 FROM public.online_poker_hands h2
        WHERE h2.table_id = t.id AND h2.status IN ('dealing', 'betting')
      )
      -- inter-hand cooldown
      AND (lh.updated_at IS NULL OR lh.updated_at < now() - make_interval(secs => v_cooldown_secs))
      -- at least 2 funded seated players (stack > 0)
      AND (SELECT count(*) FROM public.online_poker_seats s
           WHERE s.table_id = t.id AND s.status = 'sitting' AND s.stack > 0) >= 2
    ORDER BY t.id
    LIMIT GREATEST(p_limit, 0)
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'table_id', c.table_id,
           'bb', c.bb::text,
           'last_button_seat', c.last_button_seat,
           'last_hand_no', c.last_hand_no
         ) ORDER BY c.table_id), '[]'::jsonb)
  INTO v_tables
  FROM candidates c
  -- Best-effort per-table advisory lock (xact-scoped) over the already-LIMITed candidate
  -- set so overlapping cron ticks pick disjoint tables. This RELEASES when this function's
  -- transaction ends (before the Edge deals), so it cannot span the deal — the partial
  -- unique index on online_poker_hands is the HARD double-deal guard (op_start_hand →
  -- 'already_active'). Applied last so no table outside the result is ever locked.
  WHERE pg_try_advisory_xact_lock(hashtext('op_table_runner:' || c.table_id::text));

  RETURN jsonb_build_object('outcome', 'ok', 'tables', COALESCE(v_tables, '[]'::jsonb));
END;
$function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_table_runner_diag(integer)'::regprocedure))IS DISTINCT FROM '2fe6bfac6a13773356f24e2f17b5f9f9'THEN RAISE EXCEPTION 'tournament_edge_legacy_scheduler_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_table_runner_diag(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cooldown_secs constant int := 4;
  v_rows jsonb;
BEGIN
  IF NOT public.op_is_enabled() THEN
    RETURN jsonb_build_object('outcome', 'disabled', 'tables', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'table_id', sub.id,
           'bucket', CASE
             WHEN sub.has_active THEN 'active_hand'
             WHEN sub.funded < 2 THEN 'no_quorum'
             WHEN sub.last_upd IS NOT NULL
                  AND sub.last_upd >= now() - make_interval(secs => v_cooldown_secs) THEN 'cooldown'
             ELSE 'eligible' END,
           'funded', sub.funded,
           'has_active_hand', sub.has_active
         ) ORDER BY sub.id), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT t.id,
      EXISTS (SELECT 1 FROM public.online_poker_hands h
              WHERE h.table_id = t.id AND h.status IN ('dealing', 'betting')) AS has_active,
      (SELECT count(*) FROM public.online_poker_seats s
       WHERE s.table_id = t.id AND s.status = 'sitting' AND s.stack > 0) AS funded,
      (SELECT max(h.updated_at) FROM public.online_poker_hands h WHERE h.table_id = t.id) AS last_upd
    FROM public.online_poker_tables t
    WHERE t.status = 'open'
      AND NOT EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 controlled WHERE controlled.online_table_id=t.id)
    ORDER BY t.id
    LIMIT GREATEST(p_limit, 0)
  ) sub;

  RETURN jsonb_build_object('outcome', 'ok', 'tables', v_rows);
END;
$function$;
-- END EXACT EDGE396 INSTALLER
COMMIT;
