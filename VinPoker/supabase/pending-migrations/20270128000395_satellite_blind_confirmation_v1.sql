-- WIP explicit TD button confirmation for an unstarted ambiguous hand.
-- Isolated TEST qualification only; no production apply approved.
BEGIN;
CREATE TABLE online_tournament_private.blind_placements_v1(
  decision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL,online_table_id uuid NOT NULL,round_no bigint NOT NULL,
  runtime_epoch bigint NOT NULL CHECK(runtime_epoch>0),table_epoch bigint NOT NULL CHECK(table_epoch>0),
  expected_hand_no bigint NOT NULL CHECK(expected_hand_no>1),starting_seats_digest text NOT NULL,
  button_seat int NOT NULL CHECK(button_seat BETWEEN 1 AND 10),positions jsonb NOT NULL,
  reason text NOT NULL CHECK(length(btrim(reason))BETWEEN 5 AND 500),
  created_by uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(online_table_id,round_no),UNIQUE(online_table_id,expected_hand_no),
  FOREIGN KEY(tournament_id,round_no,online_table_id)REFERENCES online_tournament_private.round_tables_v1(tournament_id,round_no,online_table_id),
  CHECK(starting_seats_digest~'^[0-9a-f]{32}$'AND jsonb_typeof(positions)='object')
);
CREATE TABLE online_tournament_private.blind_placement_requests_v1(
  actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  decision_id uuid NOT NULL REFERENCES online_tournament_private.blind_placements_v1(decision_id),
  payload jsonb NOT NULL,receipt jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE online_tournament_private.blind_placements_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.blind_placement_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.blind_placements_v1,online_tournament_private.blind_placement_requests_v1
  FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER blind_placement_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.blind_placements_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER blind_placement_request_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.blind_placement_requests_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.blind_positions_v1(p_context jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE seats jsonb:=p_context->'seats';prior jsonb:=p_context->'previousHand';capacity int:=(p_context->'rules'->>'maxSeats')::int;
  hand_no bigint:=(p_context->>'expectedHandNo')::bigint;button int;sb_position int;bb int;old_bb int;sb_distance int;bb_distance int;
BEGIN
  IF jsonb_typeof(seats)IS DISTINCT FROM 'array'OR jsonb_array_length(seats)<2 OR hand_no IS NULL
    OR capacity IS NULL OR capacity NOT BETWEEN 2 AND 10 THEN RETURN NULL;END IF;
  IF hand_no=1 THEN
    IF prior IS NOT NULL AND prior<>'null'::jsonb THEN RETURN NULL;END IF;
    SELECT(s->>'seat')::int INTO button FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int LIMIT 1;
    SELECT(s->>'seat')::int INTO sb_position FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int
      OFFSET CASE WHEN jsonb_array_length(seats)=2 THEN 0 ELSE 1 END LIMIT 1;
    SELECT(s->>'seat')::int INTO bb FROM jsonb_array_elements(seats)s ORDER BY(s->>'seat')::int
      OFFSET CASE WHEN jsonb_array_length(seats)=2 THEN 1 ELSE 2 END LIMIT 1;
  ELSE
    IF jsonb_typeof(prior)IS DISTINCT FROM 'object'OR(prior->>'handNo')::bigint IS DISTINCT FROM hand_no-1
      OR jsonb_typeof(prior->'dealtSeats')IS DISTINCT FROM 'array'OR jsonb_array_length(prior->'dealtSeats')<2 THEN RETURN NULL;END IF;
    button:=(prior->>'buttonSeat')::int;sb_position:=coalesce((prior->>'sbSeat')::int,(prior->>'sbPosition')::int);old_bb:=(prior->>'bbSeat')::int;
    IF button IS NULL OR sb_position IS NULL OR old_bb IS NULL OR button NOT BETWEEN 1 AND capacity
      OR sb_position NOT BETWEEN 1 AND capacity OR old_bb NOT BETWEEN 1 AND capacity
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(prior->'dealtSeats')s WHERE s::int=old_bb)THEN RETURN NULL;END IF;
    IF jsonb_array_length(seats)=2 THEN
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=old_bb)THEN RETURN NULL;END IF;
      button:=old_bb;sb_position:=old_bb;
      SELECT(s->>'seat')::int INTO bb FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int<>old_bb;
    ELSE
      sb_distance:=(sb_position-button+capacity)%capacity;bb_distance:=(old_bb-button+capacity)%capacity;
      IF sb_distance=0 OR bb_distance<=sb_distance THEN RETURN NULL;END IF;
      button:=sb_position;sb_position:=old_bb;
      SELECT(s->>'seat')::int INTO bb FROM jsonb_array_elements(seats)s
        ORDER BY CASE WHEN(s->>'seat')::int>old_bb THEN 0 ELSE 1 END,(s->>'seat')::int LIMIT 1;
      IF bb=old_bb THEN RETURN NULL;END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('buttonSeat',button,'sbPosition',sb_position,'sbSeat',CASE WHEN EXISTS(
    SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=sb_position)THEN sb_position END,'bbSeat',bb,
    'deadButton',NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=button),
    'deadSb',NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=sb_position));
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.blind_positions_v1(jsonb)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION online_tournament_private.button_positions_v1(p_context jsonb,p_button int)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE seats jsonb:=p_context->'seats';prior jsonb:=p_context->'previousHand';capacity int:=(p_context->'rules'->>'maxSeats')::int;
  sb int;bb int;old_bb int;next_bb int;
BEGIN
  IF p_button IS NULL OR capacity IS NULL OR capacity NOT BETWEEN 2 AND 10 OR p_button NOT BETWEEN 1 AND capacity
    OR jsonb_typeof(seats)IS DISTINCT FROM 'array'OR jsonb_array_length(seats)<2 THEN RETURN NULL;END IF;
  IF jsonb_array_length(seats)=2 THEN
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=p_button)THEN RETURN NULL;END IF;
    sb:=p_button;
  ELSE
    SELECT(s->>'seat')::int INTO sb FROM jsonb_array_elements(seats)s
      ORDER BY CASE WHEN(s->>'seat')::int>p_button THEN 0 ELSE 1 END,(s->>'seat')::int LIMIT 1;
  END IF;
  SELECT(s->>'seat')::int INTO bb FROM jsonb_array_elements(seats)s
    ORDER BY CASE WHEN(s->>'seat')::int>sb THEN 0 ELSE 1 END,(s->>'seat')::int LIMIT 1;
  old_bb:=(prior->>'bbSeat')::int;
  IF old_bb BETWEEN 1 AND capacity AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(prior->'dealtSeats')s WHERE s::int=old_bb)THEN
    SELECT(s->>'seat')::int INTO next_bb FROM jsonb_array_elements(seats)s
      ORDER BY CASE WHEN(s->>'seat')::int>old_bb THEN 0 ELSE 1 END,(s->>'seat')::int LIMIT 1;
    IF bb IS DISTINCT FROM next_bb THEN RETURN NULL;END IF;
  END IF;
  RETURN jsonb_build_object('buttonSeat',p_button,'sbPosition',sb,'sbSeat',sb,'bbSeat',bb,'deadSb',false,
    'deadButton',NOT EXISTS(SELECT 1 FROM jsonb_array_elements(seats)s WHERE(s->>'seat')::int=p_button));
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.button_positions_v1(jsonb,int)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION online_tournament_private.blind_context_v1(p_table_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE tb online_tournament_private.table_bindings_v1%ROWTYPE;rt online_tournament_private.runtimes_v1%ROWTYPE;
  rd online_tournament_private.rounds_v1%ROWTYPE;m online_tournament_private.round_tables_v1%ROWTYPE;
  placement online_tournament_private.blind_placements_v1%ROWTYPE;b jsonb;previous jsonb;confirmed jsonb;
  needed boolean;choices jsonb:='[]'::jsonb;positions jsonb;button int;status text;
BEGIN
  SELECT * INTO tb FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tb.tournament_id;
  SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=rt.tournament_id ORDER BY round_no DESC LIMIT 1;
  SELECT * INTO m FROM online_tournament_private.round_tables_v1 WHERE tournament_id=rt.tournament_id
    AND round_no=rd.round_no AND online_table_id=p_table_id;
  b:=jsonb_build_object('tableId',p_table_id,'tournamentId',rt.tournament_id,'phase',rt.phase,
    'runtimeEpoch',rt.runtime_epoch::text,'tableEpoch',tb.table_epoch::text,'roundNo',rd.round_no::text,'roundState',rd.state,
    'placementRequired',false,'confirmedPlacement',NULL,'buttonChoices','[]'::jsonb);
  IF m.online_table_id IS NULL THEN RETURN b||jsonb_build_object('status','waiting_for_round');END IF;
  SELECT jsonb_build_object('handNo',h.hand_no::text,'buttonSeat',h.button_seat,
    'bbSeat',(SELECT(e.payload->>'bbSeat')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
    'sbSeat',(SELECT(e.payload->>'sbSeat')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
    'sbPosition',(SELECT(e.payload->>'sbPosition')::int FROM public.online_poker_hand_events e WHERE e.hand_id=h.id AND e.type='blinds_posted'ORDER BY event_seq LIMIT 1),
    'dealtSeats',(SELECT jsonb_agg(hs.seat_no ORDER BY hs.seat_no)FROM public.online_poker_hand_seats hs WHERE hs.hand_id=h.id))
    INTO previous FROM public.online_poker_hands h WHERE h.table_id=p_table_id AND h.hand_no=m.expected_hand_no-1 AND h.status='complete';
  b:=b||jsonb_build_object('expectedHandNo',m.expected_hand_no::text,'memberState',m.state,'handId',m.hand_id,
    'memberRuntimeEpoch',rd.runtime_epoch::text,'memberTableEpoch',m.table_epoch::text,
    'rules',rt.rules,'level',rd.level,'seats',m.starting_seats,'previousHand',previous);
  needed:=online_tournament_private.blind_positions_v1(b)IS NULL;
  SELECT * INTO placement FROM online_tournament_private.blind_placements_v1 WHERE online_table_id=p_table_id AND round_no=m.round_no;
  IF FOUND THEN
    IF placement.runtime_epoch IS DISTINCT FROM rd.runtime_epoch OR placement.table_epoch IS DISTINCT FROM m.table_epoch
      OR placement.expected_hand_no IS DISTINCT FROM m.expected_hand_no OR placement.starting_seats_digest IS DISTINCT FROM md5(m.starting_seats::text)THEN
      RAISE EXCEPTION 'tournament_blind_placement_snapshot_drift' USING ERRCODE='23514';END IF;
    confirmed:=placement.positions||jsonb_build_object('decisionId',placement.decision_id,'handNo',placement.expected_hand_no::text,
      'runtimeEpoch',placement.runtime_epoch::text,'tableEpoch',placement.table_epoch::text,'roundNo',placement.round_no::text,
      'reason',placement.reason,'confirmedBy',placement.created_by,'confirmedAt',placement.created_at);
  END IF;
  IF m.hand_id IS NOT NULL OR m.state<>'pending'THEN status:='hand_started';
  ELSIF rd.state<>'open'OR rt.phase NOT IN('running','paused')THEN status:='waiting_for_round';
  ELSIF confirmed IS NOT NULL THEN status:='confirmed';
  ELSIF needed THEN status:='placement_required';ELSE status:='not_required';END IF;
  IF status='placement_required'THEN
    FOR button IN 1..(rt.rules->>'maxSeats')::int LOOP
      positions:=online_tournament_private.button_positions_v1(b,button);
      IF positions IS NOT NULL THEN choices:=choices||jsonb_build_array(positions);END IF;
    END LOOP;
  END IF;
  RETURN b||jsonb_build_object('status',status,'placementRequired',needed,'confirmedPlacement',confirmed,'buttonChoices',choices);
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.blind_context_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_get_blind_placement_v1(p_table_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour uuid;club uuid;result jsonb;
BEGIN
  SELECT b.tournament_id,r.club_id INTO tour,club FROM online_tournament_private.table_bindings_v1 b
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=b.tournament_id WHERE b.online_table_id=p_table_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  PERFORM 1 FROM public.tournaments WHERE id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour FOR SHARE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id FOR SHARE;
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  result:=online_tournament_private.blind_context_v1(p_table_id)||jsonb_build_object('version',1);
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_get_blind_placement_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_get_blind_placement_v1(uuid)TO authenticated;

CREATE FUNCTION public.op_tournament_confirm_blind_placement_v1(p_table_id uuid,p_runtime_epoch bigint,p_table_epoch bigint,
  p_round_no bigint,p_expected_hand_no bigint,p_button_seat int,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour uuid;club uuid;b jsonb;intent jsonb;positions jsonb;proof jsonb;already boolean:=false;
  prior online_tournament_private.blind_placement_requests_v1%ROWTYPE;
  placement online_tournament_private.blind_placements_v1%ROWTYPE;
BEGIN
  SELECT tb.tournament_id,r.club_id INTO tour,club FROM online_tournament_private.table_bindings_v1 tb
    JOIN online_tournament_private.runtimes_v1 r ON r.tournament_id=tb.tournament_id WHERE tb.online_table_id=p_table_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  IF p_request_id IS NULL OR p_runtime_epoch IS NULL OR p_table_epoch IS NULL OR p_round_no IS NULL
    OR p_expected_hand_no IS NULL OR p_expected_hand_no<2 OR p_button_seat IS NULL OR p_reason IS NULL
    OR length(btrim(p_reason))NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'tournament_blind_confirmation_invalid' USING ERRCODE='22023';END IF;
  intent:=jsonb_build_object('tableId',p_table_id,'runtimeEpoch',p_runtime_epoch::text,'tableEpoch',p_table_epoch::text,
    'roundNo',p_round_no::text,'handNo',p_expected_hand_no::text,'buttonSeat',p_button_seat,'reason',btrim(p_reason));
  PERFORM 1 FROM public.tournaments WHERE id=tour FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.runtimes_v1 WHERE tournament_id=tour FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_table_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  PERFORM pg_advisory_xact_lock(hashtextextended('online-tournament-blind:'||actor||':'||p_request_id,0));
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  SELECT * INTO prior FROM online_tournament_private.blind_placement_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_blind_confirmation_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  b:=online_tournament_private.blind_context_v1(p_table_id);
  IF(b->>'runtimeEpoch')::bigint IS DISTINCT FROM p_runtime_epoch OR(b->>'tableEpoch')::bigint IS DISTINCT FROM p_table_epoch THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_epoch_stale' USING ERRCODE='40001';END IF;
  IF(b->>'roundNo')::bigint IS DISTINCT FROM p_round_no OR(b->>'expectedHandNo')::bigint IS DISTINCT FROM p_expected_hand_no THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_hand_stale' USING ERRCODE='40001';END IF;
  IF b->>'handId'IS NOT NULL OR b->>'memberState'IS DISTINCT FROM 'pending'THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_hand_started' USING ERRCODE='55000';END IF;
  IF b->>'phase'NOT IN('running','paused')OR b->>'roundState'IS DISTINCT FROM 'open'THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_phase_invalid' USING ERRCODE='55000';END IF;
  IF(b->>'memberRuntimeEpoch')::bigint IS DISTINCT FROM p_runtime_epoch OR(b->>'memberTableEpoch')::bigint IS DISTINCT FROM p_table_epoch THEN
    RAISE EXCEPTION 'tournament_blind_placement_snapshot_drift' USING ERRCODE='23514';END IF;
  IF(b->>'placementRequired')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_not_required' USING ERRCODE='55000';END IF;
  IF(b->'previousHand'->>'handNo')::bigint IS DISTINCT FROM p_expected_hand_no-1
    OR jsonb_typeof(b->'previousHand'->'dealtSeats')IS DISTINCT FROM 'array'
    OR jsonb_array_length(b->'previousHand'->'dealtSeats')<2 THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_history_unavailable' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(club);
  PERFORM online_tournament_private.assert_physical_table_v1(p_table_id);
  PERFORM online_tournament_private.assert_entry_projection_v1(tour,false);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(b->'seats')s WHERE NOT EXISTS(
    SELECT 1 FROM online_tournament_private.seat_bindings_v1 bound JOIN public.online_poker_seats ps
      ON ps.table_id=bound.online_table_id AND ps.seat_no=bound.seat_no
      WHERE bound.entry_id=(s->>'entryId')::uuid AND bound.online_table_id=p_table_id AND bound.seat_no=(s->>'seat')::int
        AND bound.entry_epoch=(s->>'entryEpoch')::bigint AND ps.user_id=(s->>'playerId')::uuid AND ps.stack=(s->>'stack')::bigint))THEN
    RAISE EXCEPTION 'tournament_blind_placement_snapshot_drift' USING ERRCODE='23514';END IF;
  positions:=online_tournament_private.button_positions_v1(b,p_button_seat);
  IF positions IS NULL THEN RAISE EXCEPTION 'tournament_blind_confirmation_button_invalid' USING ERRCODE='22023';END IF;
  SELECT * INTO placement FROM online_tournament_private.blind_placements_v1 WHERE online_table_id=p_table_id AND round_no=p_round_no;
  IF FOUND THEN
    IF placement.positions IS DISTINCT FROM positions OR placement.reason IS DISTINCT FROM btrim(p_reason)THEN
      RAISE EXCEPTION 'tournament_blind_confirmation_already_locked' USING ERRCODE='23505';END IF;
    already:=true;
  ELSE
    INSERT INTO online_tournament_private.blind_placements_v1(tournament_id,online_table_id,round_no,runtime_epoch,table_epoch,
      expected_hand_no,starting_seats_digest,button_seat,positions,reason,created_by,request_id)
      VALUES(tour,p_table_id,p_round_no,p_runtime_epoch,p_table_epoch,p_expected_hand_no,md5((b->'seats')::text),
        p_button_seat,positions,btrim(p_reason),actor,p_request_id)RETURNING * INTO placement;
    INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
      VALUES(club,actor,'online_tournament_blind_confirmation','online_poker_table',p_table_id,
        jsonb_build_object('decisionId',placement.decision_id,'roundNo',p_round_no::text,'handNo',p_expected_hand_no::text,
          'tableEpoch',p_table_epoch::text,'positions',positions,'reason',btrim(p_reason)));
  END IF;
  b:=online_tournament_private.blind_context_v1(p_table_id);
  proof:=jsonb_build_object('version',1,'status','confirmed','tableId',p_table_id,'tournamentId',tour,'actorId',actor,'requestId',p_request_id,
    'decision',b->'confirmedPlacement','alreadyConfirmed',already,'replayed',false);
  INSERT INTO online_tournament_private.blind_placement_requests_v1(actor_id,request_id,tournament_id,decision_id,payload,receipt)
    VALUES(actor,p_request_id,tour,placement.decision_id,intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,tour,club);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_confirm_blind_placement_v1(uuid,bigint,bigint,bigint,bigint,int,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_confirm_blind_placement_v1(uuid,bigint,bigint,bigint,bigint,int,text,uuid)TO authenticated;

CREATE FUNCTION online_tournament_private.assert_start_lineage_v2(p_context jsonb,p_events jsonb,p_state jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE positions jsonb;confirmed jsonb:=p_context->'confirmedPlacement';posted jsonb;counted int;placement jsonb;
BEGIN
  IF confirmed IS NOT NULL AND confirmed<>'null'::jsonb THEN
    IF confirmed->>'decisionId'IS NULL OR confirmed->>'handNo'IS DISTINCT FROM p_context->>'expectedHandNo'
      OR confirmed->>'roundNo'IS DISTINCT FROM p_context->'authority'->>'roundNo'
      OR confirmed->>'runtimeEpoch'IS DISTINCT FROM p_context->'authority'->>'runtimeEpoch'
      OR confirmed->>'tableEpoch'IS DISTINCT FROM p_context->'authority'->>'tableEpoch'THEN
      RAISE EXCEPTION 'tournament_blind_confirmation_context_stale' USING ERRCODE='40001';END IF;
    positions:=online_tournament_private.button_positions_v1(p_context,(confirmed->>'buttonSeat')::int);
    IF positions IS NULL OR NOT confirmed@>positions THEN
      RAISE EXCEPTION 'tournament_blind_confirmation_positions_invalid' USING ERRCODE='23514';END IF;
  ELSE positions:=online_tournament_private.blind_positions_v1(p_context);
  END IF;
  IF positions IS NULL THEN RAISE EXCEPTION 'tournament_blind_confirmation_required' USING ERRCODE='55000';END IF;
  IF jsonb_typeof(p_events)IS DISTINCT FROM 'array'THEN RAISE EXCEPTION 'tournament_blind_lineage_events_invalid' USING ERRCODE='22023';END IF;
  SELECT count(*),jsonb_agg(e->'payload')->0 INTO counted,posted FROM jsonb_array_elements(p_events)e WHERE e->>'type'='blinds_posted';
  placement:=positions-'sbPosition';
  IF counted<>1 OR posted->'sbPosition'IS DISTINCT FROM positions->'sbPosition'
    OR posted->'sbSeat'IS DISTINCT FROM positions->'sbSeat'OR posted->'bbSeat'IS DISTINCT FROM positions->'bbSeat'
    OR p_state->'buttonSeat'IS DISTINCT FROM positions->'buttonSeat'
    OR p_state->'config'->'buttonSeat'IS DISTINCT FROM positions->'buttonSeat'
    OR((p_context->'level'->>'ante')::bigint>0 AND p_state->'config'->'bigBlindAnte'->'seat'IS DISTINCT FROM positions->'bbSeat')
    OR((p_context->>'expectedHandNo')::bigint=1 AND p_state->'config'?'blindPlacement')
    OR((p_context->>'expectedHandNo')::bigint>1 AND p_state->'config'->'blindPlacement'IS DISTINCT FROM placement)THEN
    RAISE EXCEPTION 'tournament_blind_confirmation_state_mismatch' USING ERRCODE='22023';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_start_lineage_v2(jsonb,jsonb,jsonb)FROM PUBLIC,anon,authenticated,service_role;

DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_start_context_v1(uuid,uuid,uuid,bigint,bigint,bigint)'::regprocedure))IS DISTINCT FROM 'fa8314acf778d4b9a53f0116a88bdffc'THEN RAISE EXCEPTION 'tournament_blind_confirmation_parent_source_drift';END IF;END $$;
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
  SELECT v_context||jsonb_build_object('placementRequired',b->'placementRequired',
    'confirmedPlacement',b->'confirmedPlacement','previousHand',b->'previousHand')INTO v_context
    FROM(SELECT online_tournament_private.blind_context_v1(p_table_id)b)scope;
  IF v_context->>'status'='ready'AND(v_context->>'placementRequired')::boolean
    AND(v_context->'confirmedPlacement'IS NULL OR v_context->'confirmedPlacement'='null'::jsonb)THEN
    v_context:=v_context||jsonb_build_object('status','waiting','reason','blind_placement_required');END IF;
  PERFORM online_tournament_private.assert_runner_v1(p_actor_id,p_table_id,p_session_id,p_runtime_epoch,p_table_epoch,p_lease_epoch);
  RETURN v_context;
END $function$;

DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_start_hand_v1(jsonb,uuid,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure))IS DISTINCT FROM '7181bf0c404703229b62441e62be3e7d'THEN RAISE EXCEPTION 'tournament_blind_confirmation_parent_source_drift';END IF;END $$;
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
  PERFORM online_tournament_private.assert_start_lineage_v2(ctx,p_events,p_state);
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
