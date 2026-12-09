-- Owner-gated lifecycle and controlled engine writes over frozen390; native TEST qualified.
-- Moves, TD/results and real Edge integration follow separately. No production apply approval.
BEGIN;
CREATE TABLE online_tournament_private.lifecycles_v1 (
  tournament_id uuid PRIMARY KEY REFERENCES online_tournament_private.runtimes_v1(tournament_id),
  funding_snapshot jsonb NOT NULL,
  funding_digest text NOT NULL CHECK(funding_digest~'^[0-9a-f]{32}$'),
  activated_by uuid NOT NULL REFERENCES auth.users(id),
  activated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE online_tournament_private.activation_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL UNIQUE REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.lifecycles_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.activation_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.lifecycles_v1,online_tournament_private.activation_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER lifecycle_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.lifecycles_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER activation_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.activation_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.freeze_levels_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_old uuid;v_new uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN v_old:=OLD.tournament_id;END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.tournament_id;END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 l WHERE l.tournament_id IN(v_old,v_new))THEN
    IF TG_OP='UPDATE'AND to_jsonb(NEW)=to_jsonb(OLD)THEN RETURN NEW;END IF;
    RAISE EXCEPTION 'tournament_runtime_levels_frozen' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER online_tournament_levels_frozen_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.tournament_levels FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_levels_v1();

-- Reuse the canonical Floor clock, but a closed online game's clock requires
-- its current TD/owner rather than inheriting practice/Cashier capabilities.
CREATE FUNCTION online_tournament_private.guard_clock_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_runtime online_tournament_private.runtimes_v1%ROWTYPE;
BEGIN
  SELECT r.* INTO v_runtime FROM online_tournament_private.runtimes_v1 r
    JOIN online_tournament_private.lifecycles_v1 l ON l.tournament_id=r.tournament_id WHERE r.tournament_id=OLD.id;
  IF NOT FOUND THEN RETURN NEW;END IF;
  PERFORM online_tournament_private.assert_scope_v1(auth.uid(),OLD.id,v_runtime.club_id);
  IF NEW.club_id IS DISTINCT FROM v_runtime.club_id OR NEW.clock_started_at IS NULL
    OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_runtime.rules->'levels')l WHERE(l->>'level')::int=NEW.current_level)THEN
    RAISE EXCEPTION 'tournament_runtime_clock_transition_invalid' USING ERRCODE='23514';END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION online_tournament_private.sync_clock_phase_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_club uuid;
BEGIN
  SELECT r.club_id INTO v_club FROM online_tournament_private.runtimes_v1 r
    JOIN online_tournament_private.lifecycles_v1 l ON l.tournament_id=r.tournament_id WHERE r.tournament_id=NEW.id;
  IF NOT FOUND THEN RETURN NEW;END IF;
  PERFORM online_tournament_private.assert_scope_v1(auth.uid(),NEW.id,v_club);
  UPDATE online_tournament_private.runtimes_v1
    SET phase=CASE WHEN NEW.clock_paused_at IS NULL THEN 'running'ELSE 'paused'END
    WHERE tournament_id=NEW.id AND phase IN('running','paused');
  -- The UPDATE may have waited on an engine transaction. Recheck the actor
  -- after that wait, rolling back the canonical clock too if authority was lost.
  PERFORM online_tournament_private.assert_scope_v1(auth.uid(),NEW.id,v_club);
  RETURN NEW;
END $$;
CREATE TRIGGER online_tournament_clock_guard_v1 BEFORE UPDATE OF current_level,clock_started_at,clock_paused_at,pause_accumulated ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_clock_v1();
CREATE TRIGGER online_tournament_clock_sync_v1 AFTER UPDATE OF current_level,clock_started_at,clock_paused_at,pause_accumulated ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.sync_clock_phase_v1();

CREATE FUNCTION public.op_tournament_activate_v1(p_tournament_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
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
END $$;

CREATE FUNCTION public.op_get_tournament_session_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor uuid:=auth.uid();v_runtime online_tournament_private.runtimes_v1%ROWTYPE;v_result jsonb;
BEGIN
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  SELECT * INTO v_runtime FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR SHARE;
  v_result:=jsonb_build_object('version',1,'tournamentId',p_tournament_id,'phase',v_runtime.phase,'runtimeEpoch',v_runtime.runtime_epoch,
    'rules',v_runtime.rules,'clock',public.get_tournament_clock(p_tournament_id),
    'fundingDigest',(SELECT funding_digest FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id));
  PERFORM online_tournament_private.assert_scope_v1(v_actor,p_tournament_id,v_runtime.club_id);
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.freeze_levels_v1()FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION online_tournament_private.guard_clock_v1(),online_tournament_private.sync_clock_phase_v1()FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_activate_v1(uuid,uuid),public.op_get_tournament_session_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_activate_v1(uuid,uuid),public.op_get_tournament_session_v1(uuid)TO authenticated;

CREATE TABLE online_tournament_private.rounds_v1 (
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  round_no bigint NOT NULL CHECK(round_no>0),
  runtime_epoch bigint NOT NULL CHECK(runtime_epoch>0),
  state text NOT NULL DEFAULT 'open'CHECK(state IN('open','awaiting_td','complete')),
  level jsonb NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tournament_id,round_no)
);
CREATE TABLE online_tournament_private.round_tables_v1 (
  tournament_id uuid NOT NULL,
  round_no bigint NOT NULL,
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  table_epoch bigint NOT NULL CHECK(table_epoch>0),
  expected_hand_no bigint NOT NULL CHECK(expected_hand_no>0),
  starting_seats jsonb NOT NULL CHECK(jsonb_typeof(starting_seats)='array'AND jsonb_array_length(starting_seats)>=2),
  hand_id uuid UNIQUE REFERENCES public.online_poker_hands(id),
  state text NOT NULL DEFAULT 'pending'CHECK(state IN('pending','running','complete')),
  PRIMARY KEY(tournament_id,round_no,online_table_id),
  FOREIGN KEY(tournament_id,round_no)REFERENCES online_tournament_private.rounds_v1(tournament_id,round_no),
  CHECK((state='pending')=(hand_id IS NULL))
);
CREATE TABLE online_tournament_private.round_requests_v1 (
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  request_id uuid NOT NULL,
  tournament_id uuid NOT NULL,
  round_no bigint NOT NULL,
  payload jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY(actor_id,request_id),
  UNIQUE(tournament_id,round_no),
  FOREIGN KEY(tournament_id,round_no)REFERENCES online_tournament_private.rounds_v1(tournament_id,round_no)
);
ALTER TABLE online_tournament_private.rounds_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.round_tables_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.round_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.rounds_v1,online_tournament_private.round_tables_v1,online_tournament_private.round_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER round_request_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.round_requests_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.freeze_round_v1()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE'THEN RAISE EXCEPTION 'tournament_runtime_round_snapshot_frozen' USING ERRCODE='23514';END IF;
  IF TG_TABLE_NAME='rounds_v1'THEN
    IF(to_jsonb(NEW)-'state')IS DISTINCT FROM(to_jsonb(OLD)-'state')OR(OLD.state='complete'AND NEW.state<>'complete')THEN
      RAISE EXCEPTION 'tournament_runtime_round_snapshot_frozen' USING ERRCODE='23514';END IF;
  ELSE
    IF(to_jsonb(NEW)-'state'-'hand_id')IS DISTINCT FROM(to_jsonb(OLD)-'state'-'hand_id')
      OR(OLD.hand_id IS NOT NULL AND NEW.hand_id IS DISTINCT FROM OLD.hand_id)
      OR(OLD.state='complete'AND NEW.state<>'complete')THEN
      RAISE EXCEPTION 'tournament_runtime_round_snapshot_frozen' USING ERRCODE='23514';END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER round_snapshot_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.rounds_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_round_v1();
CREATE TRIGGER round_table_snapshot_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.round_tables_v1 FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_round_v1();

-- Scheduling uses the real server clock after waits. The existing display getter
-- uses transaction-start now(), which cannot authorize a delayed hand start.
CREATE FUNCTION online_tournament_private.clock_context_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE t public.tournaments%ROWTYPE;r online_tournament_private.runtimes_v1%ROWTYPE;l jsonb;remaining numeric;s text;
BEGIN
  SELECT * INTO t FROM public.tournaments WHERE id=p_tournament_id;
  SELECT * INTO r FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  l:=(r.rules->'levels')->(t.current_level-1);
  IF t.id IS NULL OR t.clock_started_at IS NULL OR l IS NULL THEN
    RETURN jsonb_build_object('status','unavailable');END IF;
  remaining:=(l->>'durationSeconds')::numeric-extract(epoch FROM(coalesce(t.clock_paused_at,clock_timestamp())-t.clock_started_at))+coalesce(t.pause_accumulated,0);
  s:=CASE WHEN t.clock_paused_at IS NOT NULL THEN 'paused'
    WHEN t.status NOT IN('live','final_table')THEN 'not_running'
    WHEN(l->>'isBreak')::boolean THEN 'break'
    WHEN remaining<=0 THEN 'expired'ELSE 'running'END;
  RETURN jsonb_build_object('status',s,'level',l,'remainingSeconds',greatest(remaining,0),'observedAt',clock_timestamp());
END $$;

CREATE FUNCTION online_tournament_private.open_round_v1(p_actor uuid,p_tournament_id uuid,p_runtime_epoch bigint,p_previous_round bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE r online_tournament_private.runtimes_v1%ROWTYPE;prior online_tournament_private.round_requests_v1%ROWTYPE;
  latest online_tournament_private.rounds_v1%ROWTYPE;c jsonb;payload jsonb;proof jsonb;table_row record;seats jsonb;
  next_round bigint;alive integer;tickets integer;table_count integer:=0;
BEGIN
  SELECT * INTO r FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,r.club_id);
  IF p_request_id IS NULL OR p_runtime_epoch IS NULL OR p_previous_round IS NULL OR p_previous_round<0 THEN
    RAISE EXCEPTION 'tournament_runtime_round_intent_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO r FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,r.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('online_tournament_round:'||p_actor::text||':'||p_request_id::text,0));
  payload:=jsonb_build_object('tournamentId',p_tournament_id,'runtimeEpoch',p_runtime_epoch::text,'previousRound',p_previous_round::text);
  SELECT * INTO prior FROM online_tournament_private.round_requests_v1 WHERE actor_id=p_actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM payload THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,r.club_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF r.runtime_epoch<>p_runtime_epoch THEN RAISE EXCEPTION 'tournament_runtime_runner_epoch_stale' USING ERRCODE='40001';END IF;
  IF r.phase<>'running'THEN RAISE EXCEPTION 'tournament_runtime_round_not_running' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(r.club_id);
  SELECT * INTO latest FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id ORDER BY round_no DESC LIMIT 1 FOR UPDATE;
  IF coalesce(latest.round_no,0)<>p_previous_round THEN RAISE EXCEPTION 'tournament_runtime_round_stale' USING ERRCODE='40001';END IF;
  IF latest.state IS NOT NULL AND latest.state<>'complete'THEN RAISE EXCEPTION 'tournament_runtime_round_incomplete' USING ERRCODE='55000';END IF;
  c:=online_tournament_private.clock_context_v1(p_tournament_id);
  IF c->>'status'<>'running'THEN RAISE EXCEPTION 'tournament_runtime_clock_not_running' USING ERRCODE='55000';END IF;
  -- All seed/move/start/commit paths take the runtime lock before these rows.
  PERFORM 1 FROM public.online_poker_seats ps JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=ps.table_id
    WHERE b.tournament_id=p_tournament_id ORDER BY ps.table_id,ps.seat_no FOR UPDATE OF ps;
  IF EXISTS(SELECT 1 FROM online_tournament_private.seat_bindings_v1 s
      JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
      JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=s.online_table_id
      LEFT JOIN public.online_poker_seats ps ON ps.table_id=s.online_table_id AND ps.seat_no=s.seat_no AND ps.user_id=e.player_id
      JOIN public.tournament_entries ce ON ce.id=e.entry_id
      JOIN public.tournament_registrations cr ON cr.id=e.registration_id
      WHERE b.tournament_id=p_tournament_id AND(ps.id IS NULL OR ce.status='cancelled'OR cr.status<>'confirmed'))THEN
    RAISE EXCEPTION 'tournament_runtime_entry_source_changed' USING ERRCODE='23514';END IF;
  SELECT count(*)INTO alive FROM online_tournament_private.seat_bindings_v1 s
    JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=s.online_table_id
    JOIN public.online_poker_seats ps ON ps.table_id=s.online_table_id AND ps.seat_no=s.seat_no
    WHERE b.tournament_id=p_tournament_id AND ps.stack>0 AND ps.status='sitting';
  SELECT(funding_snapshot->>'ticket_total')::int INTO tickets FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id;
  IF tickets IS NULL THEN RAISE EXCEPTION 'tournament_runtime_funded_plan_required' USING ERRCODE='23514';END IF;
  IF alive<=tickets THEN
    PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,r.club_id);
    RETURN jsonb_build_object('version',1,'status','result_required','eligibleCount',alive,'ticketTotal',tickets,'extraHands',0);
  END IF;
  IF EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id
      WHERE b.tournament_id=p_tournament_id AND h.status IN('dealing','betting'))THEN
    RAISE EXCEPTION 'tournament_runtime_round_incomplete' USING ERRCODE='55000';END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.stack>0 AND ps.status='sitting'
      WHERE b.tournament_id=p_tournament_id GROUP BY b.online_table_id HAVING count(*)=1)THEN
    RAISE EXCEPTION 'tournament_runtime_balancing_required' USING ERRCODE='55000';END IF;
  next_round:=coalesce(latest.round_no,0)+1;
  INSERT INTO online_tournament_private.rounds_v1(tournament_id,round_no,runtime_epoch,level,created_by)
    VALUES(p_tournament_id,next_round,r.runtime_epoch,c->'level',p_actor);
  FOR table_row IN SELECT b.* FROM online_tournament_private.table_bindings_v1 b
    WHERE b.tournament_id=p_tournament_id AND EXISTS(SELECT 1 FROM public.online_poker_seats ps WHERE ps.table_id=b.online_table_id AND ps.stack>0 AND ps.status='sitting')
    ORDER BY b.online_table_id FOR UPDATE LOOP
    SELECT jsonb_agg(jsonb_build_object('entryId',s.entry_id,'entryEpoch',s.entry_epoch::text,'seat',s.seat_no,'playerId',e.player_id,'stack',ps.stack::text)ORDER BY s.seat_no)
      INTO seats FROM online_tournament_private.seat_bindings_v1 s JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=s.online_table_id AND ps.seat_no=s.seat_no AND ps.user_id=e.player_id
      WHERE s.online_table_id=table_row.online_table_id AND ps.stack>0 AND ps.status='sitting';
    INSERT INTO online_tournament_private.round_tables_v1(tournament_id,round_no,online_table_id,table_epoch,expected_hand_no,starting_seats)
      VALUES(p_tournament_id,next_round,table_row.online_table_id,table_row.table_epoch,
        coalesce((SELECT max(hand_no)FROM public.online_poker_hands WHERE table_id=table_row.online_table_id),0)+1,seats);
    table_count:=table_count+1;
  END LOOP;
  IF table_count=0 THEN RAISE EXCEPTION 'tournament_runtime_not_enough_entries' USING ERRCODE='23514';END IF;
  IF online_tournament_private.clock_context_v1(p_tournament_id)->>'status'<>'running'THEN
    RAISE EXCEPTION 'tournament_runtime_clock_not_running' USING ERRCODE='55000';END IF;
  proof:=jsonb_build_object('version',1,'status','round_opened','tournamentId',p_tournament_id,'roundNo',next_round::text,
    'runtimeEpoch',r.runtime_epoch::text,'actorId',p_actor,'requestId',p_request_id,'level',c->'level','tables',table_count,'entries',alive,'replayed',false);
  INSERT INTO online_tournament_private.round_requests_v1(actor_id,request_id,tournament_id,round_no,payload,receipt)
    VALUES(p_actor,p_request_id,p_tournament_id,next_round,payload,proof);
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,r.club_id);
  RETURN proof;
END $$;
CREATE FUNCTION public.op_tournament_open_round_v1(p_tournament_id uuid,p_runtime_epoch bigint,p_previous_round bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
  SELECT online_tournament_private.open_round_v1(auth.uid(),p_tournament_id,p_runtime_epoch,p_previous_round,p_request_id)
$$;
REVOKE ALL ON FUNCTION online_tournament_private.freeze_round_v1(),online_tournament_private.clock_context_v1(uuid),online_tournament_private.open_round_v1(uuid,uuid,bigint,bigint,uuid)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_open_round_v1(uuid,bigint,bigint,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_open_round_v1(uuid,bigint,bigint,uuid)TO authenticated;

CREATE FUNCTION public.op_tournament_start_context_v1(p_table_id uuid,p_actor_id uuid,p_session_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,p_lease_epoch bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_start_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_start_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)TO service_role;

-- Controlled starts retain the seed and heartbeat rules above. No caller can
-- acquire this transaction/backend-bound permit through a GUC or role grant.
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_bound_write_v1()'::regprocedure))
  IS DISTINCT FROM '2fa15a125567364e18a0627105d17818' THEN RAISE EXCEPTION 'tournament_bound_guard_source_drift';END IF;END $$;
ALTER TABLE online_tournament_private.write_contexts_v1 ADD COLUMN hand_id uuid;
ALTER TABLE online_tournament_private.write_contexts_v1 DROP CONSTRAINT write_contexts_v1_operation_check;
ALTER TABLE online_tournament_private.write_contexts_v1 ADD CONSTRAINT write_contexts_v1_operation_check CHECK(operation IN('seed','start','commit'));
CREATE OR REPLACE FUNCTION online_tournament_private.guard_bound_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_old_table uuid;v_new_table uuid;
BEGIN
  IF TG_OP<>'INSERT' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_old_table:=OLD.id;ELSE v_old_table:=OLD.table_id;END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='online_poker_tables' THEN v_new_table:=NEW.id;ELSE v_new_table:=NEW.table_id;END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id IN(v_old_table,v_new_table))THEN
    IF EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
      WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()
        AND w.online_table_id=v_new_table AND w.operation IN('start','commit')
        AND(TG_TABLE_NAME<>'online_poker_hands'OR w.hand_id=NEW.id))THEN
      IF TG_TABLE_NAME='online_poker_hands'AND(TG_OP='INSERT'OR(TG_OP='UPDATE'AND NEW.id=OLD.id AND NEW.table_id=OLD.table_id))THEN RETURN NEW;END IF;
      IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='UPDATE'AND NEW.table_id=OLD.table_id
        AND (to_jsonb(NEW)-ARRAY['stack','updated_at'])=(to_jsonb(OLD)-ARRAY['stack','updated_at'])
        AND NEW.stack>=0 THEN RETURN NEW;END IF;
    END IF;
    IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='INSERT' THEN
      IF EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 s ON s.online_table_id=w.online_table_id AND s.seat_no=NEW.seat_no
        JOIN online_tournament_private.entries_v1 e ON e.entry_id=s.entry_id
        JOIN online_tournament_private.table_bindings_v1 t ON t.online_table_id=w.online_table_id AND t.tournament_id=e.tournament_id
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.online_table_id=NEW.table_id AND w.operation='seed'
          AND e.player_id=NEW.user_id AND e.initial_stack=NEW.stack AND NEW.status='sitting')THEN RETURN NEW;END IF;
    END IF;
    IF TG_TABLE_NAME='online_poker_seats'AND TG_OP='UPDATE' THEN
      IF (to_jsonb(NEW)-'last_seen_at')=(to_jsonb(OLD)-'last_seen_at')AND OLD.user_id=auth.uid()
        AND online_tournament_private.can_read_table_v1(OLD.table_id) THEN RETURN NEW;END IF;
    END IF;
    RAISE EXCEPTION 'tournament_runtime_requires_controlled_writer' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  RETURN NEW;
END $function$;

CREATE TABLE online_tournament_private.start_requests_v1(
  actor_id uuid NOT NULL,request_id uuid NOT NULL,
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  round_no bigint NOT NULL,hand_id uuid NOT NULL UNIQUE REFERENCES public.online_poker_hands(id),
  payload jsonb NOT NULL,receipt jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,request_id),UNIQUE(online_table_id,round_no)
);
ALTER TABLE online_tournament_private.start_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.start_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER start_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.start_requests_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION public.op_tournament_start_hand_v1(p_authority jsonb,p_request_id uuid,
  p_state jsonb,p_deck jsonb,p_board_future jsonb,p_holes jsonb,p_events jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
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
  IF online_tournament_private.clock_context_v1(rt.tournament_id)->>'status'IS DISTINCT FROM 'running'THEN
    RAISE EXCEPTION 'tournament_start_clock_not_running' USING ERRCODE='55000';END IF;
  RETURN receipt;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)TO service_role;

-- Activating the closed online source must fence the competing physical
-- Tracker/Floor mutation paths too. Received-seat confirmations only write their
-- own immutable marker and remain available. The controlled settlement/move
-- bridge must provide a narrowly checked private permit before relaxing this.
CREATE FUNCTION online_tournament_private.guard_canonical_write_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_tour uuid;new_tour uuid;
BEGIN
  IF TG_OP<>'INSERT'THEN old_tour:=OLD.tournament_id;END IF;
  IF TG_OP<>'DELETE'THEN new_tour:=NEW.tournament_id;END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 l WHERE l.tournament_id IN(old_tour,new_tour))THEN
    IF TG_OP='UPDATE'AND(to_jsonb(NEW)-'updated_at')=(to_jsonb(OLD)-'updated_at')THEN RETURN NEW;END IF;
    IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_entries'THEN
    IF (to_jsonb(NEW)-ARRAY['current_stack','status','busted_at','updated_at','bust_order'])=
      (to_jsonb(OLD)-ARRAY['current_stack','status','busted_at','updated_at','bust_order'])AND
      EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 b ON b.online_table_id=w.online_table_id AND b.entry_id=OLD.id
        JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=w.online_table_id AND m.hand_id=w.hand_id
        JOIN public.online_poker_hands h ON h.id=m.hand_id AND h.status='complete'
        JOIN public.online_poker_hand_seats hs ON hs.hand_id=h.id AND hs.seat_no=b.seat_no
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.operation IN('start','commit')
          AND hs.user_id=OLD.player_id AND hs.starting_stack=OLD.current_stack AND hs.stack=NEW.current_stack
          AND OLD.status='seated'AND((NEW.current_stack>0 AND NEW.status='seated'AND NEW.busted_at IS NOT DISTINCT FROM OLD.busted_at)
            OR(NEW.current_stack=0 AND NEW.status='busted'AND NEW.busted_at IS NOT NULL)))THEN RETURN NEW;END IF;
    END IF;
    IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_seats'THEN
    IF (to_jsonb(NEW)-ARRAY['chip_count','status','is_active'])=(to_jsonb(OLD)-ARRAY['chip_count','status','is_active'])AND
      EXISTS(SELECT 1 FROM online_tournament_private.write_contexts_v1 w
        JOIN online_tournament_private.seat_bindings_v1 b ON b.online_table_id=w.online_table_id AND b.entry_id=OLD.entry_id
        JOIN public.tournament_entries e ON e.id=b.entry_id AND e.seat_id=OLD.id
        JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=w.online_table_id AND m.hand_id=w.hand_id
        JOIN public.online_poker_hands h ON h.id=m.hand_id AND h.status='complete'
        JOIN public.online_poker_hand_seats hs ON hs.hand_id=h.id AND hs.seat_no=b.seat_no
        WHERE w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()AND w.operation IN('start','commit')
          AND hs.user_id=OLD.player_id AND hs.starting_stack=OLD.chip_count AND hs.stack=NEW.chip_count
          AND OLD.is_active AND((NEW.chip_count>0 AND NEW.is_active AND NEW.status='active')
            OR(NEW.chip_count=0 AND NOT NEW.is_active AND NEW.status='busted')))THEN RETURN NEW;END IF;
    END IF;
    RAISE EXCEPTION 'tournament_runtime_requires_canonical_bridge' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE'THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER aaa_online_tournament_entry_write_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.tournament_entries
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_canonical_write_v1();
CREATE TRIGGER aaa_online_tournament_seat_write_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.tournament_seats
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_canonical_write_v1();
CREATE TRIGGER aaa_online_tournament_tracker_write_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.tournament_hands
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_canonical_write_v1();
REVOKE ALL ON FUNCTION online_tournament_private.guard_canonical_write_v1()FROM PUBLIC,anon,authenticated,service_role;

-- Canonical settlement and action authority.
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.lock_table_scope_v1(uuid,uuid)'::regprocedure))IS DISTINCT FROM '10d4b7c4b93aeb7d001d7b3e3373bb97'THEN RAISE EXCEPTION 'tournament_scope_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.lock_table_scope_v1(p_actor uuid, p_table_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_tour uuid;v_club uuid;
BEGIN
  SELECT b.tournament_id,r.club_id INTO v_tour,v_club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,v_tour,v_club);
  -- Canonical entry triggers and the clock lock the tournament first.
  PERFORM 1 FROM public.tournaments WHERE id=v_tour FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,v_tour,v_club);
  -- Then runtime -> binding -> lease -> hand/seats.
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=v_tour FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id AND tournament_id=v_tour FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.online_poker_tables t WHERE t.id=p_table_id AND t.club_id=v_club)THEN
    RAISE EXCEPTION 'tournament_runtime_source_scope_changed' USING ERRCODE='42501';END IF;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,v_tour,v_club);
  RETURN v_tour;
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.auto_finalize_on_last_bust()'::regprocedure))IS DISTINCT FROM '64406c1b08c746d6f1ebdc1b6235c373'THEN RAISE EXCEPTION 'tournament_auto_finalize_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.auto_finalize_on_last_bust()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_club UUID;
  v_registration_closed_at TIMESTAMPTZ;
  v_enabled BOOLEAN;
  v_survivors INTEGER;
BEGIN
  -- Online H4H results are locked explicitly after the all-table barrier/TD ruling.
  IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 l WHERE l.tournament_id=NEW.tournament_id)THEN RETURN NEW;END IF;

  IF NEW.status <> 'busted' OR COALESCE(OLD.status, '') = 'busted' THEN
    RETURN NEW;
  END IF;

  SELECT t.club_id, t.registration_closed_at
  INTO v_club, v_registration_closed_at
  FROM public.tournaments t
  WHERE t.id = NEW.tournament_id;
  IF v_club IS NULL OR v_registration_closed_at IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT player_history_enabled INTO v_enabled
  FROM public.club_settings
  WHERE club_id = v_club;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_survivors
  FROM public.tournament_entries
  WHERE tournament_id = NEW.tournament_id
    AND COALESCE(status, '') <> 'busted';

  IF v_survivors <= 1 THEN
    BEGIN
      PERFORM public.finalize_tournament_results(NEW.tournament_id);
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public.player_history_link_errors (club_id, context, detail)
      VALUES (v_club, 'auto_finalize_on_last_bust', left(SQLERRM, 500));
    END;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TABLE online_tournament_private.settlements_v1(
  hand_id uuid PRIMARY KEY REFERENCES public.online_poker_hands(id),
  tournament_id uuid NOT NULL,round_no bigint NOT NULL,online_table_id uuid NOT NULL,
  seats jsonb NOT NULL,receipt jsonb NOT NULL,settled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(tournament_id,round_no,online_table_id)REFERENCES online_tournament_private.round_tables_v1(tournament_id,round_no,online_table_id)
);
CREATE TABLE online_tournament_private.action_requests_v1(
  player_id uuid NOT NULL,request_key text NOT NULL,hand_id uuid NOT NULL REFERENCES public.online_poker_hands(id),
  payload jsonb NOT NULL,receipt jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(player_id,request_key)
);
ALTER TABLE online_tournament_private.settlements_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.action_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.settlements_v1,online_tournament_private.action_requests_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER settlement_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.settlements_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER action_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.action_requests_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.settle_hand_v1(p_hand_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE m online_tournament_private.round_tables_v1%ROWTYPE;proof jsonb;seat_proof jsonb;stamp timestamptz:=clock_timestamp();
BEGIN
  SELECT receipt INTO proof FROM online_tournament_private.settlements_v1 WHERE hand_id=p_hand_id;
  IF FOUND THEN RETURN proof;END IF;
  SELECT * INTO m FROM online_tournament_private.round_tables_v1 WHERE hand_id=p_hand_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.online_poker_hands h
    JOIN online_tournament_private.write_contexts_v1 w ON w.online_table_id=h.table_id AND w.hand_id=h.id
    WHERE h.id=p_hand_id AND h.status='complete'AND w.transaction_id=txid_current()AND w.backend_pid=pg_backend_pid()
      AND w.operation IN('start','commit'))THEN RAISE EXCEPTION 'tournament_settlement_permit_required' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM public.tournament_entries e JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=e.id
    WHERE b.online_table_id=m.online_table_id ORDER BY e.id FOR UPDATE OF e;
  PERFORM 1 FROM public.tournament_seats s JOIN public.tournament_entries e ON e.seat_id=s.id
    JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=e.id
    WHERE b.online_table_id=m.online_table_id ORDER BY s.id FOR UPDATE OF s;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(m.starting_seats)s
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=(s->>'entryId')::uuid
    LEFT JOIN public.tournament_entries e ON e.id=b.entry_id
    LEFT JOIN public.tournament_seats ps ON ps.id=e.seat_id
    LEFT JOIN public.online_poker_hand_seats hs ON hs.hand_id=p_hand_id AND hs.seat_no=(s->>'seat')::int
    WHERE b.online_table_id IS DISTINCT FROM m.online_table_id OR b.entry_epoch IS DISTINCT FROM(s->>'entryEpoch')::bigint
      OR e.player_id IS DISTINCT FROM(s->>'playerId')::uuid OR e.current_stack IS DISTINCT FROM(s->>'stack')::bigint
      OR e.status IS DISTINCT FROM 'seated'OR ps.entry_id IS DISTINCT FROM e.id OR NOT coalesce(ps.is_active,false)
      OR ps.chip_count IS DISTINCT FROM e.current_stack OR hs.user_id IS DISTINCT FROM e.player_id
      OR hs.starting_stack IS DISTINCT FROM e.current_stack OR hs.stack IS NULL OR hs.stack<0
      OR hs.stack>2147483647)THEN RAISE EXCEPTION 'tournament_settlement_canonical_drift' USING ERRCODE='23514';END IF;
  IF(SELECT sum(hs.stack-hs.starting_stack)FROM public.online_poker_hand_seats hs WHERE hs.hand_id=p_hand_id)IS DISTINCT FROM 0::numeric THEN
    RAISE EXCEPTION 'tournament_settlement_conservation' USING ERRCODE='23514';END IF;
  SELECT jsonb_agg(jsonb_build_object('entryId',b.entry_id,'entryEpoch',b.entry_epoch::text,
      'seat',hs.seat_no,'playerId',hs.user_id,'startingStack',hs.starting_stack::text,'finalStack',hs.stack::text)ORDER BY hs.seat_no)
    INTO seat_proof FROM public.online_poker_hand_seats hs JOIN online_tournament_private.seat_bindings_v1 b
      ON b.online_table_id=m.online_table_id AND b.seat_no=hs.seat_no WHERE hs.hand_id=p_hand_id;
  UPDATE public.tournament_seats ps SET chip_count=hs.stack::int,
    status=CASE WHEN hs.stack=0 THEN 'busted'ELSE 'active'END,is_active=(hs.stack>0)
    FROM public.tournament_entries e,online_tournament_private.seat_bindings_v1 b,public.online_poker_hand_seats hs
    WHERE b.online_table_id=m.online_table_id AND b.entry_id=e.id AND e.seat_id=ps.id
      AND hs.hand_id=p_hand_id AND hs.seat_no=b.seat_no AND hs.user_id=e.player_id;
  UPDATE public.tournament_entries e SET current_stack=hs.stack::int,
    status=CASE WHEN hs.stack=0 THEN 'busted'ELSE 'seated'END,
    busted_at=CASE WHEN hs.stack=0 THEN stamp ELSE e.busted_at END,updated_at=stamp
    FROM online_tournament_private.seat_bindings_v1 b,public.online_poker_hand_seats hs
    WHERE b.online_table_id=m.online_table_id AND b.entry_id=e.id
      AND hs.hand_id=p_hand_id AND hs.seat_no=b.seat_no AND hs.user_id=e.player_id;
  UPDATE public.tournaments SET players_remaining=(SELECT count(*)FROM public.tournament_entries e
    WHERE e.tournament_id=m.tournament_id AND e.status='seated'AND e.current_stack>0)WHERE id=m.tournament_id;
  UPDATE online_tournament_private.round_tables_v1 SET state='complete'WHERE hand_id=p_hand_id;
  IF NOT EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1 WHERE tournament_id=m.tournament_id AND round_no=m.round_no AND state<>'complete')THEN
    UPDATE online_tournament_private.rounds_v1 SET state='complete'WHERE tournament_id=m.tournament_id AND round_no=m.round_no;
  END IF;
  proof:=jsonb_build_object('version',1,'status','settled','handId',p_hand_id,'tableId',m.online_table_id,
    'tournamentId',m.tournament_id,'roundNo',m.round_no::text,'seats',seat_proof);
  INSERT INTO online_tournament_private.settlements_v1(hand_id,tournament_id,round_no,online_table_id,seats,receipt)
    VALUES(p_hand_id,m.tournament_id,m.round_no,m.online_table_id,seat_proof,proof);
  RETURN proof;
END $$;

CREATE FUNCTION public.op_tournament_submit_action_v1(p_authority jsonb,p_hand_id uuid,p_actor_user_id uuid,
  p_action jsonb,p_new_state jsonb,p_board_future jsonb,p_events jsonb,p_expected_state_version int,p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab uuid;actor uuid;session uuid;re bigint;te bigint;le bigint;rn bigint;entry uuid;ee bigint;
  tour uuid;phase text;club uuid;hs public.online_poker_hands%ROWTYPE;
  prior online_tournament_private.action_requests_v1%ROWTYPE;intent jsonb;result jsonb;deadline timestamptz;
BEGIN
  IF jsonb_typeof(p_authority)IS DISTINCT FROM 'object'OR(SELECT count(*)FROM jsonb_object_keys(p_authority))<>9
    OR NOT(p_authority?&ARRAY['tableId','actorId','sessionId','runtimeEpoch','tableEpoch','leaseEpoch','roundNo','entryId','entryEpoch'])
    OR p_hand_id IS NULL OR p_actor_user_id IS NULL OR p_expected_state_version IS NULL OR p_expected_state_version<0
    OR length(btrim(coalesce(p_idempotency_key,'')))NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'tournament_action_invalid' USING ERRCODE='22023';END IF;
  tab:=(p_authority->>'tableId')::uuid;actor:=(p_authority->>'actorId')::uuid;session:=(p_authority->>'sessionId')::uuid;
  re:=(p_authority->>'runtimeEpoch')::bigint;te:=(p_authority->>'tableEpoch')::bigint;le:=(p_authority->>'leaseEpoch')::bigint;
  rn:=(p_authority->>'roundNo')::bigint;entry:=(p_authority->>'entryId')::uuid;ee:=(p_authority->>'entryEpoch')::bigint;
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT b.tournament_id,r.phase,r.club_id INTO tour,phase,club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=tab;
  IF NOT EXISTS(SELECT 1 FROM online_tournament_private.seat_bindings_v1 b JOIN online_tournament_private.entries_v1 e ON e.entry_id=b.entry_id
    JOIN online_tournament_private.round_tables_v1 m ON m.online_table_id=b.online_table_id AND m.hand_id=p_hand_id AND m.round_no=rn
    WHERE b.online_table_id=tab AND b.entry_id=entry AND b.entry_epoch=ee AND b.seat_no=(p_action->>'seat')::int
      AND e.player_id=p_actor_user_id)THEN RAISE EXCEPTION 'tournament_action_entry_stale' USING ERRCODE='40001';END IF;
  intent:=jsonb_build_object('handId',p_hand_id,'playerId',p_actor_user_id,'entryId',entry,'entryEpoch',ee::text,
    'tableId',tab,'runtimeEpoch',re::text,'tableEpoch',te::text,'roundNo',rn::text,'action',p_action,'expectedStateVersion',p_expected_state_version);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-action:'||p_actor_user_id::text||':'||p_idempotency_key,0));
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  SELECT * INTO prior FROM online_tournament_private.action_requests_v1 WHERE player_id=p_actor_user_id AND request_key=p_idempotency_key;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF phase<>'running'THEN RAISE EXCEPTION 'tournament_action_not_running' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(club);
  SELECT * INTO hs FROM public.online_poker_hands WHERE id=p_hand_id AND table_id=tab FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_action_hand_missing' USING ERRCODE='22023';END IF;
  IF hs.status NOT IN('dealing','betting')THEN RETURN jsonb_build_object('outcome','hand_not_active');END IF;
  IF hs.state_version<>p_expected_state_version THEN RETURN jsonb_build_object('outcome','race_lost');END IF;
  IF p_new_state->'config'IS DISTINCT FROM hs.state->'config'
    OR jsonb_typeof(p_new_state->'seats')IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_new_state->'seats')<>jsonb_array_length(hs.state->'seats')
    OR(SELECT count(DISTINCT s->>'seat')FROM jsonb_array_elements(p_new_state->'seats')s)<>jsonb_array_length(p_new_state->'seats')
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(hs.state->'seats')old WHERE NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(p_new_state->'seats')n WHERE n->>'seat'=old->>'seat'
        AND n->>'playerId'=old->>'playerId'AND n->>'startingStack'=old->>'startingStack'))THEN
    RAISE EXCEPTION 'tournament_action_frozen_state_mismatch' USING ERRCODE='22023';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tournament_entries e JOIN public.tournament_registrations r ON r.id=e.registration_id
    WHERE e.id=entry AND e.player_id=p_actor_user_id AND e.status='seated'AND r.status='confirmed')THEN
    RAISE EXCEPTION 'tournament_action_entry_ineligible' USING ERRCODE='42501';END IF;
  SELECT CASE WHEN p_new_state->>'toAct'IS NOT NULL THEN clock_timestamp()+make_interval(secs=>act_timeout_secs)END
    INTO deadline FROM public.online_poker_tables WHERE id=tab;
  -- The legacy key index is global and an unbound caller can choose any prefix.
  -- A completed controlled call always wrote its private receipt atomically;
  -- an existing native key without that exact receipt is a conflicting intent.
  IF EXISTS(SELECT 1 FROM public.online_poker_actions
    WHERE idempotency_key='tournament:'||p_actor_user_id::text||':'||p_idempotency_key)THEN
    RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  INSERT INTO online_tournament_private.write_contexts_v1 VALUES(txid_current(),pg_backend_pid(),tab,'commit',p_hand_id);
  result:=public.op_submit_action(p_hand_id,p_actor_user_id,p_action,p_new_state,p_board_future,p_events,
    p_expected_state_version,deadline,'tournament:'||p_actor_user_id::text||':'||p_idempotency_key);
  IF result->>'outcome'IS DISTINCT FROM 'ok'THEN RAISE EXCEPTION 'tournament_action_rejected: %',result USING ERRCODE='40001';END IF;
  IF(result->>'hand_id')::uuid IS DISTINCT FROM p_hand_id
    OR(result->>'state_version')::int IS DISTINCT FROM p_expected_state_version+1
    OR NOT EXISTS(SELECT 1 FROM public.online_poker_hands h WHERE h.id=p_hand_id
      AND h.state_version=p_expected_state_version+1 AND h.state=p_new_state)THEN
    RAISE EXCEPTION 'tournament_runtime_intent_conflict' USING ERRCODE='22023';END IF;
  IF p_new_state->>'status'='complete'THEN
    result:=result||jsonb_build_object('settlement',online_tournament_private.settle_hand_v1(p_hand_id));
  END IF;
  DELETE FROM online_tournament_private.write_contexts_v1 WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND online_table_id=tab;
  result:=result||jsonb_build_object('replayed',false);
  INSERT INTO online_tournament_private.action_requests_v1(player_id,request_key,hand_id,payload,receipt)
    VALUES(p_actor_user_id,p_idempotency_key,p_hand_id,intent,result);
  PERFORM online_tournament_private.assert_runner_v1(actor,tab,session,re,te,le);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.settle_hand_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.op_tournament_submit_action_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,int,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_submit_action_v1(jsonb,uuid,uuid,jsonb,jsonb,jsonb,jsonb,int,text)TO service_role;

-- A direct owner status update must not turn an unresolved online H4H result
-- into a completed Satellite. The later reviewed-result bridge owns closure;
-- existing canonical close guards and immutable financial history remain.
CREATE FUNCTION online_tournament_private.guard_close_write_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_tour uuid;new_tour uuid;
BEGIN
  IF TG_TABLE_NAME='tournaments'THEN
    old_tour:=OLD.id;
    IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=old_tour)THEN
      IF TG_OP='DELETE'THEN RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';END IF;
      IF NEW.status IS DISTINCT FROM OLD.status OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
        OR(NEW.live_status IN('completed','finished','cancelled')AND NEW.live_status IS DISTINCT FROM OLD.live_status)THEN
        RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';END IF;
    END IF;
  ELSE
    IF TG_OP<>'INSERT'THEN old_tour:=OLD.tournament_id;END IF;
    IF TG_OP<>'DELETE'THEN new_tour:=NEW.tournament_id;END IF;
    IF EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id IN(old_tour,new_tour))THEN
      RAISE EXCEPTION 'tournament_runtime_requires_result_bridge' USING ERRCODE='23514';END IF;
  END IF;
  IF TG_OP='DELETE'THEN RETURN OLD;END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER aaa_online_tournament_close_v1 BEFORE UPDATE OF status,live_status,deleted_at OR DELETE ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_close_write_v1();
CREATE TRIGGER aaa_online_tournament_close_report_v1 BEFORE INSERT OR UPDATE OR DELETE ON public.tournament_close_report
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.guard_close_write_v1();
REVOKE ALL ON FUNCTION online_tournament_private.guard_close_write_v1()FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
