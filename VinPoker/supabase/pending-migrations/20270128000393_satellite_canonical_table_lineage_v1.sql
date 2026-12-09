-- WIP: exact canonical Floor table/session/seat links. Isolated TEST only.
BEGIN;
CREATE TABLE online_tournament_private.physical_tables_v1(
  online_table_id uuid PRIMARY KEY REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  tournament_table_id uuid NOT NULL REFERENCES public.tournament_tables(id),
  table_session_id uuid NOT NULL REFERENCES public.table_sessions(id),
  game_table_id uuid NOT NULL REFERENCES public.game_tables(id),
  control_epoch bigint NOT NULL CHECK(control_epoch>0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tournament_id,tournament_table_id),UNIQUE(table_session_id)
);
CREATE TABLE online_tournament_private.physical_table_requests_v1(
  actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  receipt jsonb NOT NULL,PRIMARY KEY(actor_id,request_id),UNIQUE(tournament_id)
);
ALTER TABLE online_tournament_private.physical_tables_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.physical_table_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.physical_tables_v1,online_tournament_private.physical_table_requests_v1
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER physical_table_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.physical_tables_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER physical_table_request_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.physical_table_requests_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.assert_physical_table_v1(p_table_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE link online_tournament_private.physical_tables_v1%ROWTYPE;
  runtime online_tournament_private.runtimes_v1%ROWTYPE;expected integer;
BEGIN
  SELECT * INTO link FROM online_tournament_private.physical_tables_v1 WHERE online_table_id=p_table_id;
  SELECT r.* INTO runtime FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  IF link.online_table_id IS NULL OR runtime.tournament_id IS DISTINCT FROM link.tournament_id THEN
    RAISE EXCEPTION 'tournament_physical_table_link_required' USING ERRCODE='23514';END IF;
  -- Completed sources retain their immutable mapping for receipt recovery.
  -- Their tables/seats were legitimately closed by the result bridge.
  IF runtime.phase='complete'THEN RETURN;END IF;
  PERFORM 1 FROM public.game_tables WHERE id=link.game_table_id FOR SHARE;
  PERFORM 1 FROM public.table_sessions WHERE id=link.table_session_id FOR SHARE;
  PERFORM 1 FROM public.tournament_tables WHERE id=link.tournament_table_id FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM public.tournament_tables tt JOIN public.table_sessions ts ON ts.id=tt.table_session_id
    JOIN public.game_tables g ON g.id=tt.game_table_id WHERE tt.id=link.tournament_table_id
      AND tt.tournament_id=runtime.tournament_id AND tt.status='active'
      AND tt.game_table_id=link.game_table_id AND tt.table_session_id=link.table_session_id
      AND ts.game_table_id=g.id AND ts.tournament_id=runtime.tournament_id AND ts.closed_at IS NULL
      AND ts.control_epoch=link.control_epoch AND g.club_id=runtime.club_id
      AND tt.max_seats=(runtime.rules->>'maxSeats')::int)THEN
    RAISE EXCEPTION 'tournament_physical_table_session_stale' USING ERRCODE='40001';END IF;
  SELECT count(*)INTO expected FROM online_tournament_private.seat_bindings_v1 WHERE online_table_id=p_table_id;
  IF expected=0 OR(SELECT count(*)FROM online_tournament_private.seat_bindings_v1 b
    JOIN online_tournament_private.entries_v1 saved ON saved.entry_id=b.entry_id AND saved.tournament_id=runtime.tournament_id
    JOIN public.tournament_entries e ON e.id=b.entry_id AND e.tournament_id=saved.tournament_id AND e.player_id=saved.player_id
    JOIN public.tournament_seats s ON s.id=e.seat_id AND s.entry_id=e.id AND s.player_id=e.player_id
    JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no AND ps.user_id=e.player_id
    WHERE b.online_table_id=p_table_id AND s.tournament_id=runtime.tournament_id
      AND s.tournament_table_id=link.tournament_table_id AND s.table_session_id=link.table_session_id
      AND s.seat_number=b.seat_no AND s.chip_count=e.current_stack AND ps.stack=e.current_stack
      AND((e.status='seated'AND e.current_stack>0 AND s.status='active'AND s.is_active)
        OR(e.status='busted'AND e.current_stack=0 AND s.status='busted'AND NOT s.is_active)))<>expected
    OR EXISTS(SELECT 1 FROM public.tournament_seats s WHERE s.tournament_table_id=link.tournament_table_id
      AND s.table_session_id=link.table_session_id AND s.is_active AND NOT EXISTS(
        SELECT 1 FROM online_tournament_private.seat_bindings_v1 b WHERE b.online_table_id=p_table_id
          AND b.entry_id=s.entry_id AND b.seat_no=s.seat_number))THEN
    RAISE EXCEPTION 'tournament_physical_seat_layout_stale' USING ERRCODE='40001';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_physical_table_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_open_canonical_tables_v1(p_tournament_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();runtime online_tournament_private.runtimes_v1%ROWTYPE;
  prior online_tournament_private.physical_table_requests_v1%ROWTYPE;layout jsonb;proof jsonb;item jsonb;
  physical uuid;session uuid;asset uuid;epoch bigint;tab uuid;links jsonb;
BEGIN
  SELECT * INTO runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,runtime.club_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'tournament_physical_layout_intent_invalid' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,runtime.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_physical:'||actor||':'||p_request_id,0));
  SELECT * INTO prior FROM online_tournament_private.physical_table_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.tournament_id<>p_tournament_id THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,runtime.club_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF runtime.phase<>'prepared'OR EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_physical_layout_already_prepared' USING ERRCODE='23505';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(runtime.club_id);
  PERFORM 1 FROM public.game_tables g JOIN public.tournament_tables tt ON tt.game_table_id=g.id
    WHERE tt.tournament_id=p_tournament_id AND tt.status='active'ORDER BY g.id FOR SHARE OF g;
  PERFORM 1 FROM public.table_sessions ts JOIN public.tournament_tables tt ON tt.table_session_id=ts.id
    WHERE tt.tournament_id=p_tournament_id AND tt.status='active'ORDER BY ts.game_table_id,ts.id FOR SHARE OF ts;
  PERFORM 1 FROM public.tournament_tables WHERE tournament_id=p_tournament_id AND status='active'ORDER BY id FOR SHARE;
  PERFORM 1 FROM public.tournament_entries e JOIN online_tournament_private.entries_v1 saved ON saved.entry_id=e.id
    WHERE saved.tournament_id=p_tournament_id ORDER BY e.id FOR SHARE OF e;
  PERFORM 1 FROM public.tournament_seats s JOIN online_tournament_private.entries_v1 saved ON saved.entry_id=s.entry_id
    WHERE saved.tournament_id=p_tournament_id ORDER BY s.id FOR SHARE OF s;
  IF(SELECT count(*)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)<2
    OR EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 saved LEFT JOIN public.tournament_entries e ON e.id=saved.entry_id
      LEFT JOIN public.tournament_seats s ON s.id=e.seat_id LEFT JOIN public.tournament_tables tt ON tt.id=s.tournament_table_id
      LEFT JOIN public.table_sessions ts ON ts.id=s.table_session_id LEFT JOIN public.game_tables g ON g.id=tt.game_table_id
      WHERE saved.tournament_id=p_tournament_id AND(e.id IS NULL OR e.status IS DISTINCT FROM 'seated'
        OR e.tournament_id IS DISTINCT FROM p_tournament_id OR e.player_id IS DISTINCT FROM saved.player_id
        OR s.entry_id IS DISTINCT FROM e.id OR s.player_id IS DISTINCT FROM e.player_id OR s.tournament_id IS DISTINCT FROM p_tournament_id
        OR s.status IS DISTINCT FROM 'active'OR s.is_active IS DISTINCT FROM true OR s.chip_count IS DISTINCT FROM e.current_stack
        OR tt.tournament_id IS DISTINCT FROM p_tournament_id OR tt.status IS DISTINCT FROM 'active'
        OR tt.table_session_id IS DISTINCT FROM ts.id OR ts.tournament_id IS DISTINCT FROM p_tournament_id OR ts.closed_at IS NOT NULL
        OR ts.game_table_id IS DISTINCT FROM tt.game_table_id OR g.club_id IS DISTINCT FROM runtime.club_id
        OR tt.max_seats IS DISTINCT FROM(runtime.rules->>'maxSeats')::int))THEN
    RAISE EXCEPTION 'tournament_physical_layout_source_invalid' USING ERRCODE='23514';END IF;
  WITH seats AS(SELECT e.id,s.seat_number,s.tournament_table_id,dense_rank()OVER(ORDER BY s.tournament_table_id)::int AS group_no
    FROM online_tournament_private.entries_v1 saved JOIN public.tournament_entries e ON e.id=saved.entry_id
    JOIN public.tournament_seats s ON s.id=e.seat_id WHERE saved.tournament_id=p_tournament_id)
    SELECT jsonb_agg(jsonb_build_object('entryId',id,'table',group_no,'seat',seat_number)ORDER BY group_no,seat_number)INTO layout FROM seats;
  proof:=public.op_tournament_open_tables_v1(p_tournament_id,layout,p_request_id);
  FOR item IN SELECT value FROM jsonb_array_elements(proof->'tables')LOOP
    SELECT grouped.tournament_table_id INTO physical FROM(SELECT DISTINCT s.tournament_table_id,
      dense_rank()OVER(ORDER BY s.tournament_table_id)::int AS group_no FROM online_tournament_private.entries_v1 saved
      JOIN public.tournament_entries e ON e.id=saved.entry_id JOIN public.tournament_seats s ON s.id=e.seat_id
      WHERE saved.tournament_id=p_tournament_id)grouped WHERE grouped.group_no=(item->>'table')::int;
    SELECT tt.table_session_id,tt.game_table_id,ts.control_epoch INTO session,asset,epoch
      FROM public.tournament_tables tt JOIN public.table_sessions ts ON ts.id=tt.table_session_id WHERE tt.id=physical;
    tab:=(item->>'tableId')::uuid;
    INSERT INTO online_tournament_private.physical_tables_v1(online_table_id,tournament_id,tournament_table_id,table_session_id,game_table_id,control_epoch,created_by)
      VALUES(tab,p_tournament_id,physical,session,asset,epoch,actor);
    PERFORM online_tournament_private.assert_physical_table_v1(tab);
  END LOOP;
  SELECT jsonb_agg(jsonb_build_object('tableId',online_table_id,'tournamentTableId',tournament_table_id,
    'tableSessionId',table_session_id,'controlEpoch',control_epoch::text)ORDER BY online_table_id)INTO links
    FROM online_tournament_private.physical_tables_v1 WHERE tournament_id=p_tournament_id;
  proof:=proof||jsonb_build_object('physicalTables',links,'canonicalLayout',true);
  INSERT INTO online_tournament_private.physical_table_requests_v1 VALUES(actor,p_request_id,p_tournament_id,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,runtime.club_id);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_open_canonical_tables_v1(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_open_canonical_tables_v1(uuid,uuid)TO authenticated;

DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_activate_v1(uuid,uuid)'::regprocedure))IS DISTINCT FROM '046fc8d4dd08fc3f1a07e1802364b4f9'THEN RAISE EXCEPTION 'tournament_physical_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_tournament_activate_v1(p_tournament_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_actor uuid:=auth.uid();v_runtime online_tournament_private.runtimes_v1%ROWTYPE;
  v_plan public.satellite_award_plans%ROWTYPE;v_source public.tournaments%ROWTYPE;
  v_prior online_tournament_private.activation_requests_v1%ROWTYPE;
  v_target uuid;v_id uuid;v_preview jsonb;v_clock jsonb;v_started jsonb;v_proof jsonb;v_snapshot jsonb;v_entries integer;
BEGIN
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'tournament_runtime_activation_intent_invalid' USING ERRCODE='22023';END IF;
  SELECT target_tournament_id INTO v_target FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id;
  -- Same parent order as the canonical funding lock and ticket issue paths.
  FOR v_id IN SELECT id FROM public.tournaments WHERE id IN(p_tournament_id,v_target)ORDER BY id LOOP
    PERFORM 1 FROM public.tournaments WHERE id=v_id FOR UPDATE;
  END LOOP;
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_activate:'||v_actor::text||':'||p_request_id::text,0));
  SELECT * INTO v_prior FROM online_tournament_private.activation_requests_v1 WHERE actor_id=v_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF v_prior.tournament_id<>p_tournament_id THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
    RETURN v_prior.receipt||jsonb_build_object('replayed',true,'currentPhase',v_runtime.phase,'currentRuntimeEpoch',v_runtime.runtime_epoch);
  END IF;
  IF v_runtime.phase<>'prepared' OR EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_already_activated' USING ERRCODE='23505';END IF;
  PERFORM online_tournament_private.assert_physical_table_v1(b.online_table_id)FROM online_tournament_private.table_bindings_v1 b WHERE b.tournament_id=p_tournament_id;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(v_runtime.club_id);
  SELECT * INTO v_plan FROM public.satellite_award_plans WHERE source_tournament_id=p_tournament_id FOR SHARE;
  SELECT * INTO v_source FROM public.tournaments WHERE id=p_tournament_id;
  IF v_plan.source_tournament_id IS NULL OR v_plan.club_id IS DISTINCT FROM v_runtime.club_id
    OR v_plan.lock_request_id IS NULL OR v_plan.source_preview_revision IS NULL
    OR v_plan.source_snapshot->>'state'IS DISTINCT FROM 'READY'
    OR v_source.operations_mode IS DISTINCT FROM 'satellite' OR v_source.registration_closed_at IS NULL OR v_source.satellite_cutoff_fenced_at IS NULL
    OR v_source.status IN('cancelled','completed')OR v_source.live_status='finished'
    OR NOT EXISTS(SELECT 1 FROM public.tournaments WHERE id=v_target AND club_id=v_runtime.club_id)
    OR EXISTS(SELECT 1 FROM public.tournament_close_report WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM public.satellite_award_issues WHERE source_tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_funded_plan_required' USING ERRCODE='23514';END IF;
  v_preview:=public.satellite_source_funding_preview_v2(p_tournament_id,v_target,v_plan.award_lines);
  IF v_preview->>'state'IS DISTINCT FROM 'READY'OR v_preview->>'previewRevision'IS DISTINCT FROM v_plan.source_preview_revision THEN
    RAISE EXCEPTION 'tournament_runtime_funding_source_changed' USING ERRCODE='23514';END IF;
  IF v_runtime.rules->>'engineVersion'<>'ge-1.7'THEN RAISE EXCEPTION 'tournament_runtime_engine_unsupported' USING ERRCODE='23514';END IF;
  PERFORM 1 FROM public.tournament_levels WHERE tournament_id=p_tournament_id ORDER BY level_number FOR SHARE;
  IF (SELECT count(*)FROM public.tournament_levels WHERE tournament_id=p_tournament_id)<>jsonb_array_length(v_runtime.rules->'levels')
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_runtime.rules->'levels')l
      LEFT JOIN public.tournament_levels c ON c.tournament_id=p_tournament_id AND c.level_number=(l->>'level')::int
      WHERE c.id IS NULL OR c.small_blind::text IS DISTINCT FROM l->>'smallBlind'OR c.big_blind::text IS DISTINCT FROM l->>'bigBlind'
        OR c.ante::text IS DISTINCT FROM l->>'ante'OR c.duration_minutes::bigint*60 IS DISTINCT FROM(l->>'durationSeconds')::bigint
        OR c.is_break IS DISTINCT FROM(l->>'isBreak')::boolean)THEN
    RAISE EXCEPTION 'tournament_runtime_level_source_changed' USING ERRCODE='23514';END IF;
  PERFORM 1 FROM online_tournament_private.entries_v1 s JOIN public.tournament_entries e ON e.id=s.entry_id
    JOIN public.tournament_registrations r ON r.id=s.registration_id WHERE s.tournament_id=p_tournament_id ORDER BY e.id FOR SHARE OF e,r;
  SELECT count(*)INTO v_entries FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id;
  IF v_entries<2 OR (SELECT count(*)FROM online_tournament_private.entries_v1 s
      JOIN public.tournament_entries e ON e.id=s.entry_id AND e.registration_id=s.registration_id AND e.player_id=s.player_id AND e.tournament_id=s.tournament_id
      JOIN public.tournament_registrations r ON r.id=s.registration_id AND r.player_id=s.player_id AND r.tournament_id=s.tournament_id AND r.club_id=v_runtime.club_id
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=s.entry_id
      JOIN online_tournament_private.table_bindings_v1 t ON t.online_table_id=b.online_table_id AND t.tournament_id=s.tournament_id
      JOIN public.online_poker_tables ot ON ot.id=t.online_table_id AND ot.club_id=v_runtime.club_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no AND ps.user_id=s.player_id AND ps.stack=s.initial_stack AND ps.status='sitting'
      WHERE s.tournament_id=p_tournament_id AND e.status IN('registered','seated')AND e.current_stack=s.initial_stack
        AND r.status='confirmed'AND(r.total_pay=0 OR r.cashier_paid_at IS NOT NULL))<>v_entries
    OR EXISTS(SELECT 1 FROM public.tournament_hands WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id WHERE b.tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_runtime_entry_source_changed' USING ERRCODE='23514';END IF;
  IF v_source.clock_started_at IS NULL THEN
    v_started:=public.floor_start_tournament_clock(p_tournament_id);
    IF(v_started->>'ok')IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'tournament_runtime_clock_not_ready' USING ERRCODE='23514';END IF;
  END IF;
  v_clock:=public.get_tournament_clock(p_tournament_id);
  IF v_clock->'current_level'IS NULL OR v_clock->'current_level'='null'::jsonb THEN
    RAISE EXCEPTION 'tournament_runtime_clock_not_ready' USING ERRCODE='23514';END IF;
  v_snapshot:=to_jsonb(v_plan);
  INSERT INTO online_tournament_private.lifecycles_v1(tournament_id,funding_snapshot,funding_digest,activated_by)
    VALUES(p_tournament_id,v_snapshot,md5(v_snapshot::text),v_actor);
  UPDATE online_tournament_private.runtimes_v1 SET phase=CASE WHEN v_clock->>'clock_paused_at'IS NULL THEN 'running'ELSE 'paused'END,
    runtime_epoch=runtime_epoch+1 WHERE tournament_id=p_tournament_id RETURNING * INTO v_runtime;
  v_proof:=jsonb_build_object('version',1,'status','activated','tournamentId',p_tournament_id,'actorId',v_actor,'requestId',p_request_id,
    'runtimeEpoch',v_runtime.runtime_epoch,'phase',v_runtime.phase,'fundingDigest',md5(v_snapshot::text),'fundingRevision',v_plan.source_preview_revision,
    'ticketTotal',v_plan.ticket_total,'clockStartedAt',(SELECT clock_started_at FROM public.tournaments WHERE id=p_tournament_id),
    'replayed',false,'currentPhase',v_runtime.phase,'currentRuntimeEpoch',v_runtime.runtime_epoch);
  INSERT INTO online_tournament_private.activation_requests_v1(actor_id,request_id,tournament_id,receipt)VALUES(v_actor,p_request_id,p_tournament_id,v_proof);
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  RETURN v_proof;
END $function$;

DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.assert_runner_v1(uuid,uuid,uuid,bigint,bigint,bigint)'::regprocedure))IS DISTINCT FROM 'c147fa525bd3a198a05029a177d8a006'THEN RAISE EXCEPTION 'tournament_physical_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.assert_runner_v1(p_actor uuid, p_table_id uuid, p_session_id uuid, p_runtime_epoch bigint, p_table_epoch bigint, p_lease_epoch bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_tour uuid;v_lease online_tournament_private.runner_leases_v1%ROWTYPE;v_runtime_epoch bigint;v_table_epoch bigint;
BEGIN
  v_tour:=online_tournament_private.lock_table_scope_v1(p_actor,p_table_id);
  SELECT runtime_epoch INTO v_runtime_epoch FROM online_tournament_private.runtimes_v1 WHERE tournament_id=v_tour;
  SELECT table_epoch INTO v_table_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id;
  SELECT * INTO v_lease FROM online_tournament_private.runner_leases_v1 WHERE online_table_id=p_table_id FOR UPDATE;
  IF NOT FOUND OR v_lease.actor_id IS DISTINCT FROM p_actor OR v_lease.session_id IS DISTINCT FROM p_session_id
    OR v_lease.runtime_epoch IS DISTINCT FROM p_runtime_epoch OR v_runtime_epoch IS DISTINCT FROM p_runtime_epoch
    OR v_lease.table_epoch IS DISTINCT FROM p_table_epoch OR v_table_epoch IS DISTINCT FROM p_table_epoch
    OR v_lease.lease_epoch IS DISTINCT FROM p_lease_epoch THEN
    RAISE EXCEPTION 'tournament_runtime_runner_epoch_stale' USING ERRCODE='40001';END IF;
  IF v_lease.expires_at<=clock_timestamp()THEN RAISE EXCEPTION 'tournament_runtime_lease_expired' USING ERRCODE='40001';END IF;
  PERFORM online_tournament_private.assert_physical_table_v1(p_table_id);
END $function$;
CREATE FUNCTION online_tournament_private.assert_start_lineage_v1(p_context jsonb,p_events jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE posted jsonb;seats jsonb:=p_context->'seats';prior jsonb:=p_context->'previousHand';
  expected_sb int;expected_bb int;expected_button int;counted int;capacity int:=(p_context->'rules'->>'maxSeats')::int;
BEGIN
  IF jsonb_typeof(p_events)IS DISTINCT FROM 'array'THEN
    RAISE EXCEPTION 'tournament_blind_lineage_events_invalid' USING ERRCODE='22023';END IF;
  SELECT count(*),jsonb_agg(e->'payload')->0 INTO counted,posted FROM jsonb_array_elements(p_events)e WHERE e->>'type'='blinds_posted';
  IF counted<>1 OR jsonb_typeof(posted->'sbPosition')IS DISTINCT FROM 'number'THEN
    RAISE EXCEPTION 'tournament_blind_lineage_position_required' USING ERRCODE='22023';END IF;
  IF(p_context->>'expectedHandNo')::bigint=1 THEN
    SELECT(s->>'seat')::int INTO expected_button FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int LIMIT 1;
    SELECT(s->>'seat')::int INTO expected_sb FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int
      OFFSET CASE WHEN jsonb_array_length(seats)=2 THEN 0 ELSE 1 END LIMIT 1;
    SELECT(s->>'seat')::int INTO expected_bb FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int
      OFFSET CASE WHEN jsonb_array_length(seats)=2 THEN 1 ELSE 2 END LIMIT 1;
  ELSE
    expected_sb:=(prior->>'bbSeat')::int;
    IF jsonb_array_length(seats)=2 THEN
      expected_button:=expected_sb;
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=expected_sb)THEN
        RAISE EXCEPTION 'tournament_blind_lineage_placement_required' USING ERRCODE='55000';END IF;
      SELECT(s->>'seat')::int INTO expected_bb FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int<>expected_sb;
    ELSE
      expected_button:=coalesce((prior->>'sbSeat')::int,(prior->>'sbPosition')::int);
      SELECT(s->>'seat')::int INTO expected_bb FROM jsonb_array_elements(seats)s
        ORDER BY CASE WHEN(s->>'seat')::int>expected_sb THEN 0 ELSE 1 END,(s->>'seat')::int LIMIT 1;
    END IF;
  END IF;
  IF expected_sb IS NULL OR expected_bb IS NULL OR expected_button IS NULL
    OR expected_sb NOT BETWEEN 1 AND capacity OR expected_bb NOT BETWEEN 1 AND capacity
    OR expected_button NOT BETWEEN 1 AND capacity OR(posted->>'sbPosition')::int IS DISTINCT FROM expected_sb
    OR(posted->>'bbSeat')::int IS DISTINCT FROM expected_bb
    OR(posted->>'sbSeat')::int IS DISTINCT FROM(CASE WHEN EXISTS(
      SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=expected_sb)THEN expected_sb END)THEN
    RAISE EXCEPTION 'tournament_blind_lineage_position_mismatch' USING ERRCODE='22023';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_start_lineage_v1(jsonb,jsonb)FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_start_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)'::regprocedure))IS DISTINCT FROM '6b947e0550ee3167951bdd9914f60277'THEN RAISE EXCEPTION 'tournament_blind_lineage_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_tournament_start_context_v1(p_table_id uuid, p_actor_id uuid, p_session_id uuid, p_runtime_epoch bigint, p_table_epoch bigint, p_lease_epoch bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r online_tournament_private.runtimes_v1%ROWTYPE;rd online_tournament_private.rounds_v1%ROWTYPE;
  m online_tournament_private.round_tables_v1%ROWTYPE;c jsonb;v_context jsonb;missing jsonb;previous jsonb;
BEGIN
  PERFORM online_tournament_private.assert_runner_v1(p_actor_id,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
  SELECT rt.* INTO r FROM online_tournament_private.table_bindings_v1 b JOIN online_tournament_private.runtimes_v1 rt ON rt.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=r.tournament_id ORDER BY round_no DESC LIMIT 1;
  SELECT * INTO m FROM online_tournament_private.round_tables_v1 WHERE tournament_id=r.tournament_id AND round_no=rd.round_no AND online_table_id=p_table_id;
  c:=online_tournament_private.clock_context_v1(r.tournament_id);
  IF m.online_table_id IS NULL OR rd.state<>'open'THEN
    v_context:=jsonb_build_object('status','waiting','reason','round_not_open');
  ELSE
    SELECT coalesce(jsonb_agg(s->'entryId'),'[]'::jsonb)INTO missing FROM jsonb_array_elements(m.starting_seats)s
      WHERE NOT EXISTS(SELECT 1 FROM floor_private.entry_arrivals_v1 a WHERE a.entry_id=(s->>'entryId')::uuid
        AND a.player_id=(s->>'playerId')::uuid AND a.tournament_id=r.tournament_id AND a.club_id=r.club_id);
    SELECT jsonb_build_object('handNo',h.hand_no::text,'buttonSeat',h.button_seat,
      'bbSeat',(SELECT(e.payload->>'bbSeat')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
      'sbSeat',(SELECT(e.payload->>'sbSeat')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
      'sbPosition',(SELECT(e.payload->>'sbPosition')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
      'dealtSeats',(SELECT jsonb_agg(hs.seat_no ORDER BY hs.seat_no)FROM public.online_poker_hand_seats hs WHERE hs.hand_id=h.id))
      INTO previous FROM public.online_poker_hands h WHERE h.table_id=p_table_id ORDER BY hand_no DESC LIMIT 1;
    v_context:=jsonb_build_object('status','ready','authority',jsonb_build_object('tableId',p_table_id,'actorId',p_actor_id,'sessionId',p_session_id,
      'runtimeEpoch',p_runtime_epoch::text,'tableEpoch',p_table_epoch::text,'leaseEpoch',p_lease_epoch::text,'roundNo',rd.round_no::text),
      'tournamentId',r.tournament_id,'rules',r.rules,'level',rd.level,'expectedHandNo',m.expected_hand_no::text,
      'seats',m.starting_seats,'previousHand',previous,'missingEntryIds',missing,'clock',c);
    IF m.hand_id IS NOT NULL THEN v_context:=v_context||jsonb_build_object('status','already_started','handId',m.hand_id);
    ELSIF r.phase<>'running'OR c->>'status'<>'running'THEN v_context:=v_context||jsonb_build_object('status','waiting','reason','clock_not_running');
    ELSIF jsonb_array_length(missing)>0 THEN v_context:=v_context||jsonb_build_object('status','waiting','reason','arrival_not_confirmed');END IF;
  END IF;
  PERFORM online_tournament_private.assert_runner_v1(p_actor_id,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
  RETURN v_context;
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure))IS DISTINCT FROM '98eca132ec8cb2d342c0937280a81810'THEN RAISE EXCEPTION 'tournament_blind_lineage_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_tournament_start_hand_v1(p_authority jsonb, p_request_id uuid, p_state jsonb, p_deck jsonb, p_board_future jsonb, p_holes jsonb, p_events jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;rn bigint;
  rt online_tournament_private.runtimes_v1%ROWTYPE;
  member online_tournament_private.round_tables_v1%ROWTYPE;
  prior online_tournament_private.start_requests_v1%ROWTYPE;
  ctx jsonb;intent jsonb;result jsonb;receipt jsonb;deadline timestamptz;
BEGIN
  IF p_request_id IS NULL OR jsonb_typeof(p_authority)IS DISTINCT FROM 'object'
    OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>7
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch','roundNo'])THEN
    RAISE EXCEPTION 'tournament_start_authority_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;
  le:=(p_authority->>'leaseEpoch')::bigint;rn:=(p_authority->>'roundNo')::bigint;
  IF tab IS NULL OR actor IS NULL OR session IS NULL OR re IS NULL OR te IS NULL OR le IS NULL OR rn IS NULL
    OR least(re,te,le,rn)<1 THEN RAISE EXCEPTION 'tournament_start_authority_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT r.* INTO rt FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  intent:=jsonb_build_object('tableId',tab,'runtimeEpoch',re::text,'tableEpoch',te::text,'roundNo',rn::text);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-start:'||actor::text||':'||p_request_id::text,0));
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT * INTO prior FROM online_tournament_private.start_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  SELECT * INTO member FROM online_tournament_private.round_tables_v1
    WHERE tournament_id=rt.tournament_id AND round_no=rn AND online_table_id=tab FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_start_round_stale' USING ERRCODE='40001';END IF;
  IF member.hand_id IS NOT NULL THEN
    PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
    RETURN jsonb_build_object('version',1,'status','already_started','handId',member.hand_id,'roundNo',rn::text,'replayed',false);
  END IF;
  ctx:=public.op_tournament_start_context_v1(tab,actor,session,re,te,le);
  IF ctx->>'status'IS DISTINCT FROM 'ready'OR(ctx->'authority'->>'roundNo')::bigint IS DISTINCT FROM rn THEN
    RAISE EXCEPTION 'tournament_start_not_ready: %',ctx->>'reason' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
  PERFORM 1 FROM public.online_poker_seats WHERE table_id=tab ORDER BY seat_no FOR UPDATE;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(member.starting_seats)s
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=(s->>'entryId')::uuid
    LEFT JOIN public.online_poker_seats ps ON ps.table_id=tab AND ps.seat_no=(s->>'seat')::int
    LEFT JOIN public.tournament_entries e ON e.id=b.entry_id
    LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    WHERE b.online_table_id IS DISTINCT FROM tab OR b.seat_no IS DISTINCT FROM(s->>'seat')::int
      OR b.entry_epoch IS DISTINCT FROM(s->>'entryEpoch')::bigint
      OR ps.user_id IS DISTINCT FROM(s->>'playerId')::uuid OR ps.stack IS DISTINCT FROM(s->>'stack')::bigint
      OR ps.status IS DISTINCT FROM 'sitting'OR e.player_id IS DISTINCT FROM ps.user_id
      OR e.status IS DISTINCT FROM 'seated'OR reg.status IS DISTINCT FROM 'confirmed')THEN
    RAISE EXCEPTION 'tournament_start_entry_stale' USING ERRCODE='40001';END IF;
  IF jsonb_typeof(p_state)IS DISTINCT FROM 'object'OR jsonb_typeof(p_state->'seats')IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_state->'seats')<>jsonb_array_length(member.starting_seats)
    OR(p_state->'config'->>'tableId')::uuid IS DISTINCT FROM tab
    OR(p_state->'config'->>'handNo')::bigint IS DISTINCT FROM member.expected_hand_no
    OR p_state->'config'->>'sb'IS DISTINCT FROM ctx->'level'->>'smallBlind'
    OR p_state->'config'->>'bb'IS DISTINCT FROM ctx->'level'->>'bigBlind'
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(member.starting_seats)s WHERE NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(p_state->'seats')ps WHERE ps->>'seat'=s->>'seat'
        AND ps->>'playerId'=s->>'playerId'AND ps->>'startingStack'=s->>'stack'))THEN
    RAISE EXCEPTION 'tournament_start_frozen_state_mismatch' USING ERRCODE='22023';END IF;
  IF(ctx->'level'->>'ante')::bigint>0 THEN
    IF(p_state->'config'->>'schemaVersion')::int IS DISTINCT FROM 2
      OR p_state->'config'->'bigBlindAnte'->>'amount'IS DISTINCT FROM ctx->'level'->>'ante'
      OR p_state->'config'->'bigBlindAnte'->>'priority'IS DISTINCT FROM rt.rules->>'shortStackPriority'THEN
      RAISE EXCEPTION 'tournament_start_ante_mismatch' USING ERRCODE='22023';END IF;
  ELSIF p_state->'config'?'bigBlindAnte'OR(p_state->'config'->>'schemaVersion')::int IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'tournament_start_ante_mismatch' USING ERRCODE='22023';END IF;
  IF p_state->>'status'NOT IN('dealing','betting','complete')THEN
    RAISE EXCEPTION 'tournament_start_state_invalid' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  IF online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'IS DISTINCT FROM 'running'THEN
    RAISE EXCEPTION 'tournament_start_clock_not_running' USING ERRCODE='55000';END IF;
  PERFORM online_tournament_private.assert_start_lineage_v1(ctx,p_events);
  SELECT CASE WHEN p_state->>'toAct'IS NOT NULL THEN clock_timestamp()+make_interval(secs=>act_timeout_secs)END
    INTO deadline FROM public.online_poker_tables WHERE id=tab;
  INSERT INTO online_tournament_private.write_contexts_v1 VALUES(txid_current(),pg_backend_pid(),tab,'start',(p_state->'config'->>'handId')::uuid);
  result:=public.op_start_hand(p_state,p_deck,p_board_future,p_holes,p_events,rt.rules->>'engineVersion',deadline,actor);
  IF result->>'outcome'IS DISTINCT FROM 'ok'THEN RAISE EXCEPTION 'tournament_start_rejected: %',result USING ERRCODE='40001';END IF;
  UPDATE online_tournament_private.round_tables_v1 SET hand_id=(result->>'hand_id')::uuid,state='running'
    WHERE tournament_id=rt.tournament_id AND round_no=rn AND online_table_id=tab;
  IF p_state->>'status'='complete'THEN PERFORM online_tournament_private.settle_hand_v1((result->>'hand_id')::uuid);END IF;
  DELETE FROM online_tournament_private.write_contexts_v1 WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND online_table_id=tab;
  receipt:=jsonb_build_object('version',1,'status','started','tableId',tab,'tournamentId',rt.tournament_id,
    'roundNo',rn::text,'handId',result->>'hand_id','handNo',member.expected_hand_no::text,
    'requestId',p_request_id,'actorId',actor,'replayed',false);
  INSERT INTO online_tournament_private.start_requests_v1(actor_id,request_id,online_table_id,round_no,hand_id,payload,receipt)
    VALUES(actor,p_request_id,tab,rn,(result->>'hand_id')::uuid,intent,receipt);
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  IF online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'IS DISTINCT FROM 'running'
    AND NOT(p_state->>'status'='complete'AND EXISTS(SELECT 1 FROM online_tournament_private.result_cases_v1 c
      WHERE c.tournament_id=rt.tournament_id AND c.round_no=rn AND c.runtime_epoch=re))THEN
    RAISE EXCEPTION 'tournament_start_clock_not_running' USING ERRCODE='55000';END IF;
  RETURN receipt;
END $function$;
COMMIT;
