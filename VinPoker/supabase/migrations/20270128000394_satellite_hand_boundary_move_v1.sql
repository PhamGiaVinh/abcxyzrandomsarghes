-- WIP hand-boundary movement over frozen390--393. Isolated TEST only.
BEGIN;
CREATE TABLE online_tournament_private.moves_v1(
  actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  payload jsonb NOT NULL,receipt jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,request_id)
);
CREATE TABLE online_tournament_private.retired_bindings_v1(
  entry_id uuid PRIMARY KEY REFERENCES online_tournament_private.entries_v1(entry_id),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  online_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  physical_seat_id uuid NOT NULL REFERENCES public.tournament_seats(id),
  hand_id uuid NOT NULL REFERENCES online_tournament_private.settlements_v1(hand_id),
  binding jsonb NOT NULL,seat_snapshot jsonb NOT NULL,
  actor_id uuid NOT NULL REFERENCES auth.users(id),request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(binding->>'entry_id'=entry_id::text AND binding->>'online_table_id'=online_table_id::text),
  CHECK((seat_snapshot->>'stack')::bigint=0)
);
CREATE TABLE online_tournament_private.move_contexts_v1(
  transaction_id bigint NOT NULL,backend_pid int NOT NULL,
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  tournament_id uuid NOT NULL REFERENCES online_tournament_private.lifecycles_v1(tournament_id),
  entry_id uuid NOT NULL REFERENCES online_tournament_private.entries_v1(entry_id),
  from_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  to_table_id uuid NOT NULL REFERENCES online_tournament_private.table_bindings_v1(online_table_id),
  to_tournament_table_id uuid NOT NULL REFERENCES public.tournament_tables(id),
  to_table_session_id uuid NOT NULL REFERENCES public.table_sessions(id),
  to_seat_no int NOT NULL CHECK(to_seat_no BETWEEN 1 AND 10),
  entry_before jsonb NOT NULL,physical_before jsonb NOT NULL,online_before jsonb NOT NULL,
  retired_entry_id uuid REFERENCES online_tournament_private.entries_v1(entry_id),retired_online jsonb,
  new_seat_id uuid,
  PRIMARY KEY(transaction_id,backend_pid,tournament_id)
);
ALTER TABLE online_tournament_private.moves_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.retired_bindings_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_tournament_private.move_contexts_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON online_tournament_private.moves_v1,online_tournament_private.retired_bindings_v1,
  online_tournament_private.move_contexts_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER move_receipt_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.moves_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();
CREATE TRIGGER retired_binding_frozen_v1 BEFORE UPDATE OR DELETE ON online_tournament_private.retired_bindings_v1
  FOR EACH ROW EXECUTE FUNCTION online_tournament_private.freeze_v1();

CREATE FUNCTION online_tournament_private.assert_entry_projection_v1(p_tournament_id uuid,p_complete boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
BEGIN
  IF p_complete IS NULL OR NOT EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_move_projection_missing' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.entries_v1 saved
    LEFT JOIN public.tournament_entries e ON e.id=saved.entry_id
    LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    LEFT JOIN public.tournament_seats physical ON physical.id=e.seat_id
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=e.id
    LEFT JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
    LEFT JOIN online_tournament_private.retired_bindings_v1 retired ON retired.entry_id=e.id AND retired.tournament_id=saved.tournament_id
    WHERE saved.tournament_id=p_tournament_id AND(e.id IS NULL OR e.tournament_id IS DISTINCT FROM saved.tournament_id
      OR e.player_id IS DISTINCT FROM saved.player_id OR e.registration_id IS DISTINCT FROM saved.registration_id
      OR reg.player_id IS DISTINCT FROM saved.player_id OR reg.tournament_id IS DISTINCT FROM saved.tournament_id
      OR reg.status IS DISTINCT FROM 'confirmed'OR reg.club_id IS DISTINCT FROM(
        SELECT club_id FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id)
      OR physical.entry_id IS DISTINCT FROM e.id
      OR physical.player_id IS DISTINCT FROM e.player_id OR physical.tournament_id IS DISTINCT FROM p_tournament_id
      OR physical.chip_count IS DISTINCT FROM e.current_stack OR e.current_stack<0
      OR(e.current_stack>0 AND(e.status IS DISTINCT FROM CASE WHEN p_complete THEN 'finished'ELSE 'seated'END
        OR physical.status IS DISTINCT FROM CASE WHEN p_complete THEN 'finished'ELSE 'active'END
        OR physical.is_active IS DISTINCT FROM NOT p_complete))
      OR(e.current_stack=0 AND(e.status IS DISTINCT FROM 'busted'OR physical.status IS DISTINCT FROM 'busted'
        OR physical.is_active IS DISTINCT FROM false OR e.busted_at IS NULL))
      OR(b.entry_id IS NOT NULL AND(retired.entry_id IS NOT NULL OR ps.id IS NULL OR ps.user_id IS DISTINCT FROM saved.player_id
        OR ps.stack IS DISTINCT FROM e.current_stack OR ps.status IS DISTINCT FROM 'sitting'))
      OR(b.entry_id IS NULL AND(retired.entry_id IS NULL OR e.current_stack<>0
        OR retired.physical_seat_id IS DISTINCT FROM physical.id OR retired.seat_snapshot->>'user_id'IS DISTINCT FROM e.player_id::text
        OR(retired.seat_snapshot->>'stack')::bigint IS DISTINCT FROM 0 OR NOT EXISTS(
          SELECT 1 FROM online_tournament_private.settlements_v1 settled CROSS JOIN LATERAL jsonb_array_elements(settled.seats)s
          WHERE settled.hand_id=retired.hand_id AND settled.tournament_id=p_tournament_id
            AND(s->>'entryId')::uuid=e.id AND(s->>'finalStack')::bigint=0)))))THEN
    RAISE EXCEPTION 'tournament_move_projection_drift' USING ERRCODE='23514';END IF;
  IF(SELECT sum(e.current_stack)FROM online_tournament_private.entries_v1 saved JOIN public.tournament_entries e ON e.id=saved.entry_id
    WHERE saved.tournament_id=p_tournament_id)IS DISTINCT FROM
    (SELECT sum(initial_stack)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_move_conservation' USING ERRCODE='23514';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_entry_projection_v1(uuid,boolean)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION online_tournament_private.allow_canonical_move_v1(p_op text,p_table text,p_old jsonb,p_new jsonb)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE ctx online_tournament_private.move_contexts_v1%ROWTYPE;
BEGIN
  SELECT * INTO ctx FROM online_tournament_private.move_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()
      AND tournament_id=coalesce((p_old->>'tournament_id')::uuid,(p_new->>'tournament_id')::uuid);
  IF NOT FOUND THEN RETURN false;END IF;
  IF p_table='tournament_seats'AND p_op='UPDATE'AND p_old=ctx.physical_before
    AND p_old->>'entry_id'=ctx.entry_id::text AND(p_old->>'is_active')::boolean
    AND p_new->>'status'='moved'AND(p_new->>'is_active')::boolean=false
    AND(p_new-ARRAY['status','is_active'])=(p_old-ARRAY['status','is_active'])THEN RETURN true;END IF;
  IF p_table='tournament_seats'AND p_op='INSERT'AND ctx.new_seat_id IS NULL
    AND(p_new->>'entry_id')::uuid=ctx.entry_id AND(p_new->>'tournament_id')::uuid=ctx.tournament_id
    AND p_new->>'player_id'=ctx.entry_before->>'player_id'AND p_new->>'entry_number'=ctx.physical_before->>'entry_number'
    AND(p_new->>'tournament_table_id')::uuid=ctx.to_tournament_table_id
    AND(p_new->>'table_session_id')::uuid=ctx.to_table_session_id AND(p_new->>'table_id')::uuid=ctx.to_tournament_table_id
    AND(p_new->>'seat_number')::int=ctx.to_seat_no AND p_new->>'chip_count'=ctx.entry_before->>'current_stack'
    AND p_new->>'player_name'IS NOT DISTINCT FROM ctx.physical_before->>'player_name'
    AND p_new->>'avatar_url'IS NOT DISTINCT FROM ctx.physical_before->>'avatar_url'
    AND(p_new->>'is_active')::boolean AND p_new->>'status'='active'
    AND(p_new->>'assigned_by')::uuid=ctx.actor_id AND p_new->>'assigned_at'IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.tournament_seats WHERE id=(ctx.physical_before->>'id')::uuid AND status='moved'AND NOT is_active)THEN
    UPDATE online_tournament_private.move_contexts_v1 SET new_seat_id=(p_new->>'id')::uuid
      WHERE transaction_id=ctx.transaction_id AND backend_pid=ctx.backend_pid AND tournament_id=ctx.tournament_id;
    RETURN true;
  END IF;
  IF p_table='tournament_entries'AND p_op='UPDATE'AND p_old=ctx.entry_before AND ctx.new_seat_id IS NOT NULL
    AND(p_new-ARRAY['seat_id','seat_number','updated_at'])=(p_old-ARRAY['seat_id','seat_number','updated_at'])
    AND(p_new->>'seat_id')::uuid=ctx.new_seat_id AND(p_new->>'seat_number')::int=ctx.to_seat_no
    AND EXISTS(SELECT 1 FROM public.tournament_seats WHERE id=ctx.new_seat_id AND entry_id=ctx.entry_id
      AND tournament_table_id=ctx.to_tournament_table_id AND table_session_id=ctx.to_table_session_id
      AND seat_number=ctx.to_seat_no AND chip_count=(ctx.entry_before->>'current_stack')::bigint AND is_active)THEN RETURN true;END IF;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.allow_canonical_move_v1(text,text,jsonb,jsonb)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION online_tournament_private.allow_online_move_v1(p_op text,p_table text,p_old jsonb,p_new jsonb)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE ctx online_tournament_private.move_contexts_v1%ROWTYPE;
BEGIN
  IF p_table<>'online_poker_seats'THEN RETURN false;END IF;
  SELECT * INTO ctx FROM online_tournament_private.move_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()
      AND(from_table_id=(p_old->>'table_id')::uuid OR to_table_id=(p_old->>'table_id')::uuid);
  IF NOT FOUND THEN RETURN false;END IF;
  IF p_op='DELETE'AND ctx.retired_entry_id IS NOT NULL AND p_old=ctx.retired_online AND EXISTS(
    SELECT 1 FROM online_tournament_private.retired_bindings_v1 r WHERE r.entry_id=ctx.retired_entry_id AND r.seat_snapshot=p_old)THEN
    RETURN true;
  END IF;
  IF p_op='UPDATE'AND p_old=ctx.online_before
    AND(p_new-ARRAY['table_id','seat_no','updated_at'])=(p_old-ARRAY['table_id','seat_no','updated_at'])
    AND(p_new->>'table_id')::uuid=ctx.to_table_id AND(p_new->>'seat_no')::int=ctx.to_seat_no
    AND ctx.new_seat_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.id=ctx.entry_id
      AND e.seat_id=ctx.new_seat_id AND e.current_stack=(p_old->>'stack')::bigint AND e.status='seated')THEN RETURN true;END IF;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.allow_online_move_v1(text,text,jsonb,jsonb)FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.op_tournament_move_entry_v1(p_tournament_id uuid,p_entry_id uuid,p_from_table_id uuid,p_to_table_id uuid,
  p_to_seat_number int,p_runtime_epoch bigint,p_entry_epoch bigint,p_from_table_epoch bigint,p_to_table_epoch bigint,
  p_completed_round bigint,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();rt online_tournament_private.runtimes_v1%ROWTYPE;
  prior online_tournament_private.moves_v1%ROWTYPE;source online_tournament_private.physical_tables_v1%ROWTYPE;
  destination online_tournament_private.physical_tables_v1%ROWTYPE;binding online_tournament_private.seat_bindings_v1%ROWTYPE;
  occupied online_tournament_private.seat_bindings_v1%ROWTYPE;rd online_tournament_private.rounds_v1%ROWTYPE;
  entry public.tournament_entries%ROWTYPE;physical public.tournament_seats%ROWTYPE;online public.online_poker_seats%ROWTYPE;
  retired_entry public.tournament_entries%ROWTYPE;retired_online public.online_poker_seats%ROWTYPE;retired_hand uuid;
  intent jsonb;result jsonb;proof jsonb;source_revision bigint;destination_revision bigint;current_entry_epoch bigint;
  source_epoch bigint;destination_epoch bigint;physical_now uuid;
BEGIN
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  IF p_entry_id IS NULL OR p_from_table_id IS NULL OR p_to_table_id IS NULL OR p_request_id IS NULL
    OR p_to_seat_number IS NULL OR p_to_seat_number NOT BETWEEN 1 AND(rt.rules->>'maxSeats')::int
    OR p_runtime_epoch IS NULL OR p_entry_epoch IS NULL OR p_from_table_epoch IS NULL OR p_to_table_epoch IS NULL
    OR p_completed_round IS NULL OR p_completed_round<1 OR p_reason IS NULL OR length(btrim(p_reason))NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'tournament_move_intent_invalid' USING ERRCODE='22023';END IF;
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'entryId',p_entry_id,'fromTableId',p_from_table_id,'toTableId',p_to_table_id,
    'toSeat',p_to_seat_number,'runtimeEpoch',p_runtime_epoch::text,'entryEpoch',p_entry_epoch::text,
    'fromTableEpoch',p_from_table_epoch::text,'toTableEpoch',p_to_table_epoch::text,
    'completedRound',p_completed_round::text,'reason',btrim(p_reason));
  -- Canonical move writers take their request locks before the parent.
  -- Take those exact locks first, so nested v4/v3/v2 cannot invert them.
  PERFORM pg_advisory_xact_lock(hashtextextended('online-tournament-move:'||actor||':'||p_request_id,0));
  PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v4',p_request_id);
  PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v2',p_request_id);
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  SELECT * INTO prior FROM online_tournament_private.moves_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_move_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v4',p_request_id))
    OR EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v2',p_request_id))THEN
    RAISE EXCEPTION 'tournament_move_intent_conflict' USING ERRCODE='22023';END IF;
  IF rt.runtime_epoch IS DISTINCT FROM p_runtime_epoch THEN RAISE EXCEPTION 'tournament_move_runtime_epoch_stale' USING ERRCODE='40001';END IF;
  IF rt.phase NOT IN('running','paused')OR NOT EXISTS(SELECT 1 FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id)
    OR EXISTS(SELECT 1 FROM online_tournament_private.result_cases_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_move_phase_invalid' USING ERRCODE='55000';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
  SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id ORDER BY round_no DESC LIMIT 1;
  IF rd.round_no IS DISTINCT FROM p_completed_round THEN RAISE EXCEPTION 'tournament_move_round_stale' USING ERRCODE='40001';END IF;
  IF rd.state IS DISTINCT FROM 'complete'OR EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1 m
    LEFT JOIN online_tournament_private.settlements_v1 s ON s.hand_id=m.hand_id
    WHERE m.tournament_id=p_tournament_id AND m.round_no=rd.round_no AND(m.state<>'complete'OR s.hand_id IS NULL))
    OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id
      WHERE b.tournament_id=p_tournament_id AND h.status<>'complete')THEN
    RAISE EXCEPTION 'tournament_move_hand_boundary_required' USING ERRCODE='55000';END IF;
  SELECT * INTO source FROM online_tournament_private.physical_tables_v1 WHERE online_table_id=p_from_table_id AND tournament_id=p_tournament_id;
  SELECT * INTO destination FROM online_tournament_private.physical_tables_v1 WHERE online_table_id=p_to_table_id AND tournament_id=p_tournament_id;
  IF source.online_table_id IS NULL OR destination.online_table_id IS NULL THEN
    RAISE EXCEPTION 'tournament_move_table_scope_invalid' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM public.game_tables WHERE id IN(source.game_table_id,destination.game_table_id)ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.table_sessions WHERE id IN(source.table_session_id,destination.table_session_id)ORDER BY game_table_id,id FOR UPDATE;
  PERFORM 1 FROM public.tournament_tables WHERE id IN(source.tournament_table_id,destination.tournament_table_id)ORDER BY id FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.table_bindings_v1 WHERE online_table_id IN(p_from_table_id,p_to_table_id)ORDER BY online_table_id FOR UPDATE;
  PERFORM 1 FROM online_tournament_private.runner_leases_v1 WHERE online_table_id IN(p_from_table_id,p_to_table_id)ORDER BY online_table_id FOR UPDATE;
  SELECT table_epoch INTO source_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_from_table_id;
  SELECT table_epoch INTO destination_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_to_table_id;
  IF source_epoch IS DISTINCT FROM p_from_table_epoch OR destination_epoch IS DISTINCT FROM p_to_table_epoch THEN
    RAISE EXCEPTION 'tournament_move_table_epoch_stale' USING ERRCODE='40001';END IF;
  SELECT * INTO binding FROM online_tournament_private.seat_bindings_v1 WHERE entry_id=p_entry_id FOR UPDATE;
  IF binding.entry_id IS NULL OR binding.online_table_id IS DISTINCT FROM p_from_table_id OR binding.entry_epoch IS DISTINCT FROM p_entry_epoch THEN
    RAISE EXCEPTION 'tournament_move_entry_epoch_stale' USING ERRCODE='40001';END IF;
  IF p_from_table_id=p_to_table_id AND binding.seat_no=p_to_seat_number THEN
    RAISE EXCEPTION 'tournament_move_no_change' USING ERRCODE='22023';END IF;
  PERFORM online_tournament_private.assert_physical_table_v1(p_from_table_id);
  PERFORM online_tournament_private.assert_physical_table_v1(p_to_table_id);
  PERFORM online_tournament_private.assert_entry_projection_v1(p_tournament_id,false);
  SELECT * INTO entry FROM public.tournament_entries WHERE id=p_entry_id AND tournament_id=p_tournament_id FOR UPDATE;
  SELECT * INTO physical FROM public.tournament_seats WHERE id=entry.seat_id FOR UPDATE;
  SELECT * INTO online FROM public.online_poker_seats WHERE table_id=p_from_table_id AND seat_no=binding.seat_no FOR UPDATE;
  IF entry.status IS DISTINCT FROM 'seated'OR entry.current_stack<=0 OR physical.entry_id IS DISTINCT FROM entry.id
    OR physical.tournament_table_id IS DISTINCT FROM source.tournament_table_id OR physical.table_session_id IS DISTINCT FROM source.table_session_id
    OR NOT physical.is_active OR online.user_id IS DISTINCT FROM entry.player_id OR online.stack IS DISTINCT FROM entry.current_stack THEN
    RAISE EXCEPTION 'tournament_move_entry_ineligible' USING ERRCODE='23514';END IF;
  SELECT * INTO occupied FROM online_tournament_private.seat_bindings_v1 WHERE online_table_id=p_to_table_id AND seat_no=p_to_seat_number FOR UPDATE;
  SELECT * INTO retired_online FROM public.online_poker_seats WHERE table_id=p_to_table_id AND seat_no=p_to_seat_number FOR UPDATE;
  IF occupied.entry_id IS NOT NULL THEN
    SELECT * INTO retired_entry FROM public.tournament_entries WHERE id=occupied.entry_id AND tournament_id=p_tournament_id FOR UPDATE;
    IF retired_entry.status IS DISTINCT FROM 'busted'OR retired_entry.current_stack IS DISTINCT FROM 0
      OR retired_online.user_id IS DISTINCT FROM retired_entry.player_id OR retired_online.stack IS DISTINCT FROM 0
      OR NOT EXISTS(SELECT 1 FROM public.tournament_seats s WHERE s.id=retired_entry.seat_id AND s.entry_id=retired_entry.id
        AND NOT s.is_active AND s.status='busted'AND s.chip_count=0)THEN
      RAISE EXCEPTION 'tournament_move_seat_occupied' USING ERRCODE='23505';END IF;
    SELECT settled.hand_id INTO retired_hand FROM online_tournament_private.settlements_v1 settled
      CROSS JOIN LATERAL jsonb_array_elements(settled.seats)s WHERE settled.tournament_id=p_tournament_id
        AND(s->>'entryId')::uuid=retired_entry.id AND(s->>'finalStack')::bigint=0 ORDER BY settled.round_no DESC LIMIT 1;
    IF retired_hand IS NULL THEN RAISE EXCEPTION 'tournament_move_retirement_proof_missing' USING ERRCODE='23514';END IF;
  ELSIF retired_online.id IS NOT NULL THEN RAISE EXCEPTION 'tournament_move_seat_occupied' USING ERRCODE='23505';
  END IF;
  IF EXISTS(SELECT 1 FROM public.tournament_seats WHERE tournament_table_id=destination.tournament_table_id
    AND table_session_id=destination.table_session_id AND seat_number=p_to_seat_number AND is_active)THEN
    RAISE EXCEPTION 'tournament_move_seat_occupied' USING ERRCODE='23505';END IF;
  SELECT revision INTO source_revision FROM public.table_sessions WHERE id=source.table_session_id;
  SELECT revision INTO destination_revision FROM public.table_sessions WHERE id=destination.table_session_id;
  INSERT INTO online_tournament_private.move_contexts_v1(transaction_id,backend_pid,actor_id,tournament_id,entry_id,from_table_id,to_table_id,
    to_tournament_table_id,to_table_session_id,to_seat_no,entry_before,physical_before,online_before,retired_entry_id,retired_online)
    VALUES(txid_current(),pg_backend_pid(),actor,p_tournament_id,p_entry_id,p_from_table_id,p_to_table_id,destination.tournament_table_id,
      destination.table_session_id,p_to_seat_number,to_jsonb(entry),to_jsonb(physical),to_jsonb(online),occupied.entry_id,
      CASE WHEN occupied.entry_id IS NOT NULL THEN to_jsonb(retired_online)END);
  IF occupied.entry_id IS NOT NULL THEN
    INSERT INTO online_tournament_private.retired_bindings_v1(entry_id,tournament_id,online_table_id,physical_seat_id,hand_id,binding,seat_snapshot,actor_id,request_id)
      VALUES(occupied.entry_id,p_tournament_id,p_to_table_id,retired_entry.seat_id,retired_hand,to_jsonb(occupied),to_jsonb(retired_online),actor,p_request_id);
    DELETE FROM public.online_poker_seats WHERE id=retired_online.id;
    DELETE FROM online_tournament_private.seat_bindings_v1 WHERE entry_id=occupied.entry_id;
  END IF;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  result:=public.move_player_seat_v4(p_entry_id,source.tournament_table_id,source.table_session_id,
    destination.tournament_table_id,destination.table_session_id,p_to_seat_number,source_revision,destination_revision,
    source.control_epoch,destination.control_epoch,btrim(p_reason),p_request_id);
  IF result->>'ok'IS DISTINCT FROM 'true'OR result->>'already_there'='true'THEN
    RAISE EXCEPTION 'tournament_move_canonical_rejected: %',result USING ERRCODE='55000';END IF;
  SELECT new_seat_id INTO physical_now FROM online_tournament_private.move_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
  IF physical_now IS NULL OR(result->>'seat_id')::uuid IS DISTINCT FROM physical_now
    OR(result->>'current_stack')::bigint IS DISTINCT FROM entry.current_stack THEN
    RAISE EXCEPTION 'tournament_move_canonical_proof_mismatch' USING ERRCODE='23514';END IF;
  UPDATE public.online_poker_seats SET table_id=p_to_table_id,seat_no=p_to_seat_number WHERE id=online.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'tournament_move_online_seat_missing' USING ERRCODE='23514';END IF;
  UPDATE online_tournament_private.seat_bindings_v1 SET online_table_id=p_to_table_id,seat_no=p_to_seat_number,entry_epoch=entry_epoch+1
    WHERE entry_id=p_entry_id RETURNING entry_epoch INTO current_entry_epoch;
  UPDATE online_tournament_private.table_bindings_v1 SET table_epoch=table_epoch+1 WHERE online_table_id IN(p_from_table_id,p_to_table_id);
  SELECT table_epoch INTO source_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_from_table_id;
  SELECT table_epoch INTO destination_epoch FROM online_tournament_private.table_bindings_v1 WHERE online_table_id=p_to_table_id;
  PERFORM online_tournament_private.assert_physical_table_v1(p_from_table_id);
  PERFORM online_tournament_private.assert_physical_table_v1(p_to_table_id);
  PERFORM online_tournament_private.assert_entry_projection_v1(p_tournament_id,false);
  proof:=jsonb_build_object('version',1,'status','moved','tournamentId',p_tournament_id,'entryId',p_entry_id,
    'fromTableId',p_from_table_id,'fromSeat',binding.seat_no,'toTableId',p_to_table_id,'toSeat',p_to_seat_number,
    'runtimeEpoch',rt.runtime_epoch::text,'entryEpoch',current_entry_epoch::text,
    'fromTableEpoch',source_epoch::text,'toTableEpoch',destination_epoch::text,'completedRound',p_completed_round::text,
    'actorId',actor,'requestId',p_request_id,'reason',btrim(p_reason),'canonical',result,'retiredEntryId',occupied.entry_id,'replayed',false);
  INSERT INTO online_tournament_private.moves_v1(actor_id,request_id,tournament_id,payload,receipt)VALUES(actor,p_request_id,p_tournament_id,intent,proof);
  DELETE FROM online_tournament_private.move_contexts_v1 WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  RETURN proof;
END $$;
REVOKE ALL ON FUNCTION public.op_tournament_move_entry_v1(uuid,uuid,uuid,uuid,int,bigint,bigint,bigint,bigint,bigint,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.op_tournament_move_entry_v1(uuid,uuid,uuid,uuid,int,bigint,bigint,bigint,bigint,bigint,text,uuid)TO authenticated;

DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_canonical_write_v1()'::regprocedure))IS DISTINCT FROM 'f678fb0ce368c4996a037f8f8fbc0405'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_canonical_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE old_tour uuid;new_tour uuid;
BEGIN
  IF online_tournament_private.allow_canonical_move_v1(TG_OP,TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW))THEN
    IF TG_OP='DELETE'THEN RETURN OLD;END IF;RETURN NEW;END IF;
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_entries'THEN
    IF (to_jsonb(NEW)-ARRAY['finished_place','status','updated_at'])=(to_jsonb(OLD)-ARRAY['finished_place','status','updated_at'])
      AND online_tournament_private.has_result_context_v1(OLD.tournament_id,'finish')AND EXISTS(
        SELECT 1 FROM online_tournament_private.results_v1 r CROSS JOIN LATERAL jsonb_array_elements(r.ranked_entries)rank
        WHERE r.tournament_id=OLD.tournament_id AND(rank->>'entryId')::uuid=OLD.id AND(rank->>'playerId')::uuid=OLD.player_id
          AND(rank->>'finalStack')::bigint=OLD.current_stack AND(rank->>'position')::int=NEW.finished_place
          AND OLD.status=CASE WHEN OLD.current_stack>0 THEN 'seated'ELSE 'busted'END
          AND NEW.status=CASE WHEN OLD.current_stack>0 THEN 'finished'ELSE OLD.status END)THEN RETURN NEW;END IF;
  END IF;
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='tournament_seats'THEN
    IF OLD.is_active AND NOT NEW.is_active AND NEW.status='finished'
      AND(to_jsonb(NEW)-ARRAY['status','is_active'])=(to_jsonb(OLD)-ARRAY['status','is_active'])
      AND online_tournament_private.has_result_context_v1(OLD.tournament_id,'finish')AND EXISTS(
        SELECT 1 FROM online_tournament_private.results_v1 r CROSS JOIN LATERAL jsonb_array_elements(r.ranked_entries)rank
        JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid
        WHERE r.tournament_id=OLD.tournament_id AND e.seat_id=OLD.id AND e.id=OLD.entry_id
          AND e.player_id=OLD.player_id AND e.status='finished'AND e.current_stack=OLD.chip_count
          AND(rank->>'finalStack')::bigint=OLD.chip_count AND OLD.chip_count>0)THEN RETURN NEW;END IF;
  END IF;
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
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.guard_bound_write_v1()'::regprocedure))IS DISTINCT FROM '36cadf81600ab180c5bfc70c26c55611'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.guard_bound_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_old_table uuid;v_new_table uuid;
BEGIN
  IF online_tournament_private.allow_online_move_v1(TG_OP,TG_TABLE_NAME,to_jsonb(OLD),to_jsonb(NEW))THEN
    IF TG_OP='DELETE'THEN RETURN OLD;END IF;RETURN NEW;END IF;
  IF TG_OP='UPDATE'AND TG_TABLE_NAME='online_poker_tables'THEN
    IF NEW.status='closed'AND(to_jsonb(NEW)-'status')=(to_jsonb(OLD)-'status')AND EXISTS(
      SELECT 1 FROM online_tournament_private.table_bindings_v1 b WHERE b.online_table_id=OLD.id
        AND online_tournament_private.has_result_context_v1(b.tournament_id,'finish'))THEN RETURN NEW;END IF;
  END IF;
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
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.assert_physical_table_v1(uuid)'::regprocedure))IS DISTINCT FROM 'e04b4747c068c2c7e948b6b6cca9f87b'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.assert_physical_table_v1(p_table_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  IF expected=0 AND NOT EXISTS(SELECT 1 FROM public.online_poker_seats WHERE table_id=p_table_id)
    AND NOT EXISTS(SELECT 1 FROM public.tournament_seats WHERE tournament_table_id=link.tournament_table_id
      AND table_session_id=link.table_session_id AND is_active)THEN RETURN;END IF;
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
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.review_round_v1(uuid,uuid,bigint,bigint)'::regprocedure))IS DISTINCT FROM '931deea2771469922cb75f9338b946c6'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.review_round_v1(p_actor uuid, p_tournament_id uuid, p_runtime_epoch bigint, p_round_no bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE rt online_tournament_private.runtimes_v1%ROWTYPE;rd online_tournament_private.rounds_v1%ROWTYPE;
  c online_tournament_private.result_cases_v1%ROWTYPE;life online_tournament_private.lifecycles_v1%ROWTYPE;
  survivors jsonb;candidates jsonb;proof jsonb;clock_before jsonb;alive int;tickets int;stamp timestamptz;
BEGIN
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  IF rt.runtime_epoch IS DISTINCT FROM p_runtime_epoch THEN RAISE EXCEPTION 'tournament_result_epoch_stale' USING ERRCODE='40001';END IF;
  SELECT * INTO c FROM online_tournament_private.result_cases_v1 WHERE tournament_id=p_tournament_id;
  IF FOUND THEN
    IF c.round_no IS DISTINCT FROM p_round_no THEN RAISE EXCEPTION 'tournament_result_round_stale' USING ERRCODE='40001';END IF;
  ELSE
    IF p_round_no IS NULL OR p_round_no IS DISTINCT FROM(SELECT max(round_no)FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id)THEN
      RAISE EXCEPTION 'tournament_result_round_stale' USING ERRCODE='40001';END IF;
    SELECT * INTO rd FROM online_tournament_private.rounds_v1 WHERE tournament_id=p_tournament_id AND round_no=p_round_no;
    IF rd.state IS DISTINCT FROM 'complete'OR NOT EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1
        WHERE tournament_id=p_tournament_id AND round_no=p_round_no)
      OR EXISTS(SELECT 1 FROM online_tournament_private.round_tables_v1 m
        LEFT JOIN online_tournament_private.settlements_v1 s ON s.hand_id=m.hand_id
        LEFT JOIN public.online_poker_hands h ON h.id=m.hand_id
        WHERE m.tournament_id=p_tournament_id AND m.round_no=p_round_no
          AND(m.state<>'complete'OR s.hand_id IS NULL OR h.status IS DISTINCT FROM 'complete'))THEN
      RAISE EXCEPTION 'tournament_result_round_incomplete' USING ERRCODE='55000';END IF;
    IF rt.phase NOT IN('running','paused','awaiting_td')THEN RAISE EXCEPTION 'tournament_result_phase_invalid' USING ERRCODE='55000';END IF;
    SELECT * INTO life FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id;
    tickets:=(life.funding_snapshot->>'ticket_total')::int;
    IF tickets IS NULL OR tickets<1 THEN RAISE EXCEPTION 'tournament_result_funding_missing' USING ERRCODE='23514';END IF;
    PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
    PERFORM online_tournament_private.assert_entry_projection_v1(p_tournament_id,false);
    IF(SELECT sum(ps.stack)FROM online_tournament_private.entries_v1 saved
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
      WHERE saved.tournament_id=p_tournament_id)IS DISTINCT FROM
      (SELECT sum(initial_stack)FROM online_tournament_private.entries_v1 WHERE tournament_id=p_tournament_id)THEN
      RAISE EXCEPTION 'tournament_result_conservation' USING ERRCODE='23514';END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('entryId',b.entry_id,'entryEpoch',b.entry_epoch::text,
      'playerId',saved.player_id,'tableId',b.online_table_id,'seat',b.seat_no,'stack',ps.stack::text)ORDER BY b.entry_id),'[]'::jsonb)
      INTO survivors FROM online_tournament_private.entries_v1 saved
      JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=saved.entry_id
      JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
      WHERE saved.tournament_id=p_tournament_id AND ps.stack>0;
    alive:=jsonb_array_length(survivors);
    IF alive>tickets THEN RETURN jsonb_build_object('version',1,'status','continue','tournamentId',p_tournament_id,
      'roundNo',p_round_no::text,'survivorCount',alive,'ticketTotal',tickets);END IF;
    SELECT coalesce(jsonb_agg(s||jsonb_build_object('handId',settled.hand_id,'tableId',settled.online_table_id)
      ORDER BY s->>'entryId'),'[]'::jsonb)INTO candidates
      FROM online_tournament_private.settlements_v1 settled CROSS JOIN LATERAL jsonb_array_elements(settled.seats)s
      WHERE settled.tournament_id=p_tournament_id AND settled.round_no=p_round_no AND(s->>'finalStack')::bigint=0;
    IF alive<1 OR jsonb_array_length(candidates)<tickets-alive THEN RAISE EXCEPTION 'tournament_result_candidates_missing' USING ERRCODE='23514';END IF;
    SELECT jsonb_build_object('level',rd.level,'fundingDigest',life.funding_digest,
      'roundTables',jsonb_agg(jsonb_build_object('tableId',m.online_table_id,'tableEpoch',m.table_epoch::text,
        'handId',m.hand_id,'startingSeats',m.starting_seats,'settledSeats',s.seats)ORDER BY m.online_table_id))
      INTO proof FROM online_tournament_private.round_tables_v1 m JOIN online_tournament_private.settlements_v1 s ON s.hand_id=m.hand_id
      WHERE m.tournament_id=p_tournament_id AND m.round_no=p_round_no;
    clock_before:=public.get_tournament_clock(p_tournament_id);
    INSERT INTO online_tournament_private.result_cases_v1(tournament_id,round_no,runtime_epoch,ticket_total,survivor_count,
      needs_td,survivors,candidates,evidence,evidence_digest,created_by)
      VALUES(p_tournament_id,p_round_no,p_runtime_epoch,tickets,alive,alive<tickets,survivors,candidates,proof,
        md5(jsonb_build_object('survivors',survivors,'candidates',candidates,'evidence',proof)::text),p_actor)RETURNING * INTO c;
    UPDATE online_tournament_private.runtimes_v1 SET phase='awaiting_td'WHERE tournament_id=p_tournament_id;
    IF clock_before->>'clock_paused_at'IS NULL THEN
      stamp:=clock_timestamp();
      INSERT INTO online_tournament_private.result_contexts_v1(transaction_id,backend_pid,tournament_id,case_id,actor_id,operation,paused_at)
        VALUES(txid_current(),pg_backend_pid(),p_tournament_id,c.case_id,p_actor,'pause',stamp);
      UPDATE public.tournaments SET clock_paused_at=stamp,updated_at=stamp WHERE id=p_tournament_id;
      INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
        VALUES(rt.club_id,p_actor,'online_tournament_result_wait','tournament',p_tournament_id,
          jsonb_build_object('caseId',c.case_id,'roundNo',p_round_no::text,'needsTd',c.needs_td,'clockPausedAt',stamp));
      DELETE FROM online_tournament_private.result_contexts_v1
        WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
    END IF;
  END IF;
  PERFORM online_tournament_private.assert_scope_v1(p_actor,p_tournament_id,rt.club_id);
  RETURN jsonb_build_object('version',1,'status',CASE WHEN c.needs_td THEN 'awaiting_td'ELSE 'ready_for_result'END,
    'caseId',c.case_id,'tournamentId',c.tournament_id,'roundNo',c.round_no::text,'runtimeEpoch',c.runtime_epoch::text,
    'ticketTotal',c.ticket_total,'survivorCount',c.survivor_count,'needsTd',c.needs_td,
    'survivors',c.survivors,'candidates',c.candidates,'evidence',c.evidence,'evidenceDigest',c.evidence_digest);
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.op_tournament_lock_result_v1(uuid,uuid,bigint,jsonb,text,uuid)'::regprocedure))IS DISTINCT FROM 'ec43b4943f243de4c645f3e9fb1fc011'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.op_tournament_lock_result_v1(p_tournament_id uuid, p_case_id uuid, p_runtime_epoch bigint, p_ranked_entries jsonb, p_reason text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();rt online_tournament_private.runtimes_v1%ROWTYPE;
  c online_tournament_private.result_cases_v1%ROWTYPE;r online_tournament_private.results_v1%ROWTYPE;
  prior online_tournament_private.result_requests_v1%ROWTYPE;intent jsonb;ranks jsonb;ranked jsonb;awards jsonb;
  entry_count int;tables jsonb:='[]'::jsonb;tt record;closed jsonb;proof jsonb;stamp timestamptz:=clock_timestamp();
BEGIN
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  IF p_request_id IS NULL OR p_case_id IS NULL OR p_runtime_epoch IS NULL OR p_reason IS NULL
    OR length(btrim(p_reason))NOT BETWEEN 5 AND 500 OR jsonb_typeof(p_ranked_entries)IS DISTINCT FROM 'array'
    OR pg_column_size(p_ranked_entries)>1048576 THEN RAISE EXCEPTION 'tournament_result_lock_invalid' USING ERRCODE='22023';END IF;
  ranks:=online_tournament_private.normalize_result_ranks_v1(p_tournament_id,p_ranked_entries);
  intent:=jsonb_build_object('tournamentId',p_tournament_id,'caseId',p_case_id,'runtimeEpoch',p_runtime_epoch::text,
    'ranks',ranks,'reason',btrim(p_reason));
  PERFORM 1 FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  SELECT * INTO rt FROM online_tournament_private.runtimes_v1 WHERE tournament_id=p_tournament_id FOR UPDATE;
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('tournament-result:'||actor::text||':'||p_request_id::text,0));
  SELECT * INTO prior FROM online_tournament_private.result_requests_v1 WHERE actor_id=actor AND request_id=p_request_id;
  IF FOUND THEN
    IF prior.operation<>'lock'OR prior.payload IS DISTINCT FROM intent THEN RAISE EXCEPTION 'tournament_result_intent_conflict' USING ERRCODE='22023';END IF;
    PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
    RETURN prior.receipt||jsonb_build_object('replayed',true);
  END IF;
  IF EXISTS(SELECT 1 FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_result_already_locked' USING ERRCODE='23505';END IF;
  SELECT * INTO c FROM online_tournament_private.result_cases_v1 WHERE tournament_id=p_tournament_id AND case_id=p_case_id;
  IF NOT FOUND OR c.runtime_epoch IS DISTINCT FROM p_runtime_epoch OR rt.runtime_epoch IS DISTINCT FROM p_runtime_epoch
    OR rt.phase<>'awaiting_td'THEN RAISE EXCEPTION 'tournament_result_case_stale' USING ERRCODE='40001';END IF;
  PERFORM centerpoint_private.assert_tournament_ops_release_v1(rt.club_id);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(c.survivors)s WHERE NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(ranks)rank WHERE rank->>'entryId'=s->>'entryId'AND(rank->>'position')::int<=c.survivor_count))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(ranks)rank WHERE(rank->>'position')::int>c.survivor_count
      AND(rank->>'position')::int<=c.ticket_total AND NOT EXISTS(
        SELECT 1 FROM jsonb_array_elements(c.candidates)candidate WHERE candidate->>'entryId'=rank->>'entryId'))THEN
    RAISE EXCEPTION 'tournament_result_winner_not_eligible' USING ERRCODE='22023';END IF;
  PERFORM 1 FROM public.tournament_entries e JOIN online_tournament_private.entries_v1 saved ON saved.entry_id=e.id
    WHERE saved.tournament_id=p_tournament_id ORDER BY e.id FOR UPDATE OF e;
  PERFORM online_tournament_private.assert_entry_projection_v1(p_tournament_id,false);
  SELECT jsonb_agg(rank||jsonb_build_object('playerId',e.player_id,'finalStack',e.current_stack::text)
    ORDER BY(rank->>'position')::int)INTO ranked FROM jsonb_array_elements(ranks)rank
    JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid;
  SELECT jsonb_agg(jsonb_build_object('position',(award->>'position')::int,'playerId',rank->>'playerId',
    'ticketCount',(award->>'ticketCount')::int,'cashVnd',award->>'cashVnd')ORDER BY(award->>'position')::int)
    INTO awards FROM online_tournament_private.lifecycles_v1 l
    CROSS JOIN LATERAL jsonb_array_elements(l.funding_snapshot->'award_lines')award
    JOIN jsonb_array_elements(ranked)rank ON(rank->>'position')::int=(award->>'position')::int
    WHERE l.tournament_id=p_tournament_id;
  IF jsonb_array_length(awards)IS DISTINCT FROM(SELECT jsonb_array_length(funding_snapshot->'award_lines')
    FROM online_tournament_private.lifecycles_v1 WHERE tournament_id=p_tournament_id)THEN
    RAISE EXCEPTION 'tournament_result_awards_invalid' USING ERRCODE='23514';END IF;
  INSERT INTO online_tournament_private.results_v1(tournament_id,case_id,runtime_epoch_before,runtime_epoch_after,ranked_entries,awards,reason,locked_by)
    VALUES(p_tournament_id,c.case_id,rt.runtime_epoch,rt.runtime_epoch+1,ranked,awards,btrim(p_reason),actor)RETURNING * INTO r;
  INSERT INTO online_tournament_private.result_contexts_v1(transaction_id,backend_pid,tournament_id,case_id,actor_id,operation,result_revision)
    VALUES(txid_current(),pg_backend_pid(),p_tournament_id,c.case_id,actor,'finish',r.revision);
  UPDATE public.tournament_entries e SET finished_place=(rank->>'position')::int,
    status=CASE WHEN e.current_stack>0 THEN 'finished'ELSE e.status END,updated_at=stamp
    FROM jsonb_array_elements(ranked)rank WHERE e.id=(rank->>'entryId')::uuid;
  UPDATE public.tournament_seats physical SET status='finished',is_active=false
    FROM public.tournament_entries e JOIN jsonb_array_elements(ranked)rank ON e.id=(rank->>'entryId')::uuid
    WHERE physical.id=e.seat_id AND physical.is_active AND e.current_stack>0;
  FOR tt IN SELECT t.id,s.revision FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
    WHERE t.tournament_id=p_tournament_id AND t.status='active'ORDER BY t.game_table_id LOOP
    closed:=public.close_tournament_table_v4(tt.id,tt.revision,md5('online-result:'||p_request_id::text||':'||tt.id::text)::uuid);
    IF(closed->>'ok')IS DISTINCT FROM 'true'THEN RAISE EXCEPTION 'tournament_result_table_close_failed: %',closed USING ERRCODE='55000';END IF;
    tables:=tables||jsonb_build_array(closed);
  END LOOP;
  UPDATE public.online_poker_tables t SET status='closed'FROM online_tournament_private.table_bindings_v1 b
    WHERE b.tournament_id=p_tournament_id AND t.id=b.online_table_id;
  UPDATE public.tournaments SET live_status='finished',players_remaining=0,updated_at=stamp WHERE id=p_tournament_id;
  UPDATE online_tournament_private.runtimes_v1 SET phase='complete',runtime_epoch=r.runtime_epoch_after WHERE tournament_id=p_tournament_id;
  DELETE FROM online_tournament_private.result_contexts_v1
    WHERE transaction_id=txid_current()AND backend_pid=pg_backend_pid()AND tournament_id=p_tournament_id;
  proof:=jsonb_build_object('version',1,'status','result_locked','tournamentId',p_tournament_id,'caseId',c.case_id,
    'resultId',r.result_id,'resultRevision',r.revision::text,'runtimeEpoch',r.runtime_epoch_after::text,
    'rankedEntries',r.ranked_entries,'awards',r.awards,'reason',r.reason,'lockedBy',r.locked_by,'closedTables',tables,'replayed',false);
  INSERT INTO online_tournament_private.result_requests_v1 VALUES(actor,p_request_id,p_tournament_id,'lock',intent,proof);
  PERFORM online_tournament_private.assert_scope_v1(actor,p_tournament_id,rt.club_id);
  RETURN proof;
END $function$;
DO $$ BEGIN IF md5(pg_get_functiondef('online_tournament_private.assert_published_result_v1(uuid,bigint)'::regprocedure))IS DISTINCT FROM 'd0d4cb0cebd5dd25aedde9ac47d1763e'THEN RAISE EXCEPTION 'tournament_move_parent_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION online_tournament_private.assert_published_result_v1(p_tournament_id uuid, p_revision bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE r online_tournament_private.results_v1%ROWTYPE;
BEGIN
  SELECT * INTO r FROM online_tournament_private.results_v1 WHERE tournament_id=p_tournament_id AND revision=p_revision;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM online_tournament_private.runtimes_v1 rt JOIN public.tournaments t ON t.id=rt.tournament_id
    WHERE rt.tournament_id=p_tournament_id AND rt.phase='complete'AND rt.runtime_epoch=r.runtime_epoch_after
      AND t.live_status='finished')THEN RAISE EXCEPTION 'tournament_result_not_published' USING ERRCODE='55000';END IF;
  PERFORM online_tournament_private.assert_entry_projection_v1(p_tournament_id,true);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(r.ranked_entries)rank
    LEFT JOIN public.tournament_entries e ON e.id=(rank->>'entryId')::uuid
    LEFT JOIN public.tournament_seats physical ON physical.id=e.seat_id
    LEFT JOIN public.tournament_registrations reg ON reg.id=e.registration_id
    LEFT JOIN online_tournament_private.seat_bindings_v1 b ON b.entry_id=e.id
    LEFT JOIN public.online_poker_seats ps ON ps.table_id=b.online_table_id AND ps.seat_no=b.seat_no
    WHERE e.id IS NULL OR physical.id IS NULL OR(ps.id IS NULL AND e.current_stack<>0) OR reg.status IS DISTINCT FROM 'confirmed'
      OR e.player_id IS DISTINCT FROM(rank->>'playerId')::uuid OR e.finished_place IS DISTINCT FROM(rank->>'position')::int
      OR e.current_stack IS DISTINCT FROM(rank->>'finalStack')::bigint OR physical.chip_count IS DISTINCT FROM e.current_stack
      OR(ps.id IS NOT NULL AND(ps.stack IS DISTINCT FROM e.current_stack OR ps.user_id IS DISTINCT FROM e.player_id)) OR physical.is_active IS DISTINCT FROM false
      OR e.status IS DISTINCT FROM CASE WHEN e.current_stack>0 THEN 'finished'ELSE 'busted'END
      OR physical.status IS DISTINCT FROM CASE WHEN e.current_stack>0 THEN 'finished'ELSE 'busted'END)
    OR EXISTS(SELECT 1 FROM public.tournament_tables t JOIN public.table_sessions s ON s.id=t.table_session_id
      WHERE t.tournament_id=p_tournament_id AND(t.status<>'closed'OR s.closed_at IS NULL))
    OR EXISTS(SELECT 1 FROM public.online_poker_tables t JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=t.id
      WHERE b.tournament_id=p_tournament_id AND t.status<>'closed')
    OR EXISTS(SELECT 1 FROM public.online_poker_hands h JOIN online_tournament_private.table_bindings_v1 b ON b.online_table_id=h.table_id
      WHERE b.tournament_id=p_tournament_id AND h.status<>'complete')THEN
    RAISE EXCEPTION 'tournament_result_published_drift' USING ERRCODE='23514';END IF;
END $function$;

CREATE FUNCTION online_tournament_private.assert_legacy_move_actor_v1(p_actor uuid,p_entry_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE club uuid;
BEGIN
  SELECT t.club_id INTO club FROM public.tournament_entries e JOIN public.tournaments t ON t.id=e.tournament_id WHERE e.id=p_entry_id;
  IF club IS NULL OR NOT floor_private.floor_table_v3_actor_is_tournament_operator(p_actor,club)THEN
    RAISE EXCEPTION 'tournament_move_actor_not_allowed' USING ERRCODE='42501';END IF;
END $$;
REVOKE ALL ON FUNCTION online_tournament_private.assert_legacy_move_actor_v1(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN IF md5(pg_get_functiondef('public.move_player_seat_v2(uuid,uuid,integer,bigint,bigint,uuid)'::regprocedure))IS DISTINCT FROM '078f2033a4b06ca6f5f46f844c078d71'THEN RAISE EXCEPTION 'tournament_move_legacy_actor_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.move_player_seat_v2(p_entry_id uuid, p_to_tournament_table_id uuid, p_to_seat_number integer, p_expected_source_revision bigint, p_expected_destination_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_tournament_id uuid;
  v_tournament public.tournaments%ROWTYPE;
  v_entry public.tournament_entries%ROWTYPE;
  v_source_seat public.tournament_seats%ROWTYPE;
  v_source_table public.tournament_tables%ROWTYPE;
  v_destination_table public.tournament_tables%ROWTYPE;
  v_source_session public.table_sessions%ROWTYPE;
  v_destination_session public.table_sessions%ROWTYPE;
  v_new_seat_id uuid;
  v_ticket_code text; v_ticket_attempt integer;
  v_source_revision bigint;
  v_destination_revision bigint;
  v_fingerprint text;
  v_receipt record;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL
     OR p_entry_id IS NULL
     OR p_to_tournament_table_id IS NULL
     OR p_to_seat_number IS NULL
     OR p_expected_source_revision IS NULL
     OR p_expected_destination_revision IS NULL
     OR p_request_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_request');
  END IF;

  SELECT entry_row.tournament_id INTO v_tournament_id
  FROM public.tournament_entries entry_row
  WHERE entry_row.id = p_entry_id;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'entry_not_found');
  END IF;
  v_fingerprint := pg_catalog.jsonb_build_object(
    'entry_id', p_entry_id,
    'to_tournament_table_id', p_to_tournament_table_id,
    'to_seat_number', p_to_seat_number,
    'expected_source_revision', p_expected_source_revision,
    'expected_destination_revision', p_expected_destination_revision
  )::text;
  PERFORM floor_private.floor_table_v3_lock_receipt(v_actor, 'move_player_seat_v2', p_request_id);
  SELECT * INTO v_receipt
  FROM floor_private.floor_table_v3_existing_receipt(v_actor, 'move_player_seat_v2', p_request_id);
  IF FOUND THEN
    IF v_receipt.request_fingerprint <> v_fingerprint THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'IDEMPOTENCY_CONFLICT');
    END IF;
    PERFORM online_tournament_private.assert_legacy_move_actor_v1(v_actor,p_entry_id);
    RETURN v_receipt.result;
  END IF;

  SELECT * INTO v_tournament FROM public.tournaments WHERE id = v_tournament_id FOR UPDATE;
  IF NOT FOUND OR v_tournament.status IN ('completed', 'cancelled') THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'tournament_not_open');
  END IF;
  IF NOT floor_private.floor_table_v3_actor_is_tournament_operator(v_actor, v_tournament.club_id) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'actor_not_allowed');
  END IF;

  -- Discovery reads stay unlocked until the deterministic physical/session
  -- locks below are held; the entry and seat are locked and revalidated last.
  SELECT * INTO v_entry
  FROM public.tournament_entries entry_row
  WHERE entry_row.id = p_entry_id
    AND entry_row.tournament_id = v_tournament.id;
  IF NOT FOUND OR v_entry.status <> 'seated' THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'entry_not_seated');
  END IF;
  SELECT * INTO v_source_seat
  FROM public.tournament_seats seat_row
  WHERE seat_row.tournament_id = v_tournament.id
    AND seat_row.entry_id = v_entry.id
    AND seat_row.is_active
    AND seat_row.tournament_table_id IS NOT NULL
    AND seat_row.table_session_id IS NOT NULL;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'no_active_v3_seat');
  END IF;

  SELECT * INTO v_source_table
  FROM public.tournament_tables tt
  WHERE tt.id = v_source_seat.tournament_table_id
    AND tt.tournament_id = v_tournament.id;
  SELECT * INTO v_destination_table
  FROM public.tournament_tables tt
  WHERE tt.id = p_to_tournament_table_id
    AND tt.tournament_id = v_tournament.id;
  IF NOT FOUND OR v_source_table.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'table_session_mismatch');
  END IF;

  -- Lock physical inventory in deterministic UUID order before the session,
  -- assignment, entry and seat rows that follow.
  PERFORM 1
  FROM public.game_tables gt
  WHERE gt.id IN (v_source_table.game_table_id, v_destination_table.game_table_id)
    AND gt.club_id = v_tournament.club_id
  ORDER BY gt.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'game_table_scope_mismatch');
  END IF;
  -- All involved sessions are locked only after their physical tables, and
  -- in that same physical-table order.  This avoids A:5->6 / B:6->5 cycles.
  PERFORM 1
  FROM public.table_sessions session_row
  JOIN public.game_tables gt ON gt.id = session_row.game_table_id
  WHERE session_row.id IN (v_source_seat.table_session_id, v_destination_table.table_session_id)
  ORDER BY gt.id, session_row.id
  FOR UPDATE;
  SELECT * INTO v_source_session
  FROM public.table_sessions session_row
  WHERE session_row.id = v_source_seat.table_session_id;
  SELECT * INTO v_destination_session
  FROM public.table_sessions session_row
  WHERE session_row.id = v_destination_table.table_session_id;
  IF v_source_session.id IS NULL
     OR v_destination_session.id IS NULL
     OR v_source_session.closed_at IS NOT NULL
     OR v_destination_session.closed_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'table_session_not_active');
  END IF;
  SELECT * INTO v_source_table
  FROM public.tournament_tables tt
  WHERE tt.id = v_source_table.id
    AND tt.table_session_id = v_source_session.id
    AND tt.status = 'active'
  FOR UPDATE;
  SELECT * INTO v_destination_table
  FROM public.tournament_tables tt
  WHERE tt.id = v_destination_table.id
    AND tt.table_session_id = v_destination_session.id
    AND tt.status = 'active'
  FOR UPDATE;
  IF v_source_table.id IS NULL OR v_destination_table.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'table_session_mismatch');
  END IF;
  -- Entry/seat locks are deliberately last in the documented lock order.
  -- Re-read after inventory/session/assignment locks so a concurrent move or
  -- bust cannot turn the earlier discovery read into a stale mutation.
  SELECT * INTO v_entry
  FROM public.tournament_entries entry_row
  WHERE entry_row.id = p_entry_id
    AND entry_row.tournament_id = v_tournament.id
  FOR UPDATE;
  IF NOT FOUND OR v_entry.status <> 'seated' THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'entry_not_seated');
  END IF;
  SELECT * INTO v_source_seat
  FROM public.tournament_seats seat_row
  WHERE seat_row.tournament_id = v_tournament.id
    AND seat_row.entry_id = v_entry.id
    AND seat_row.is_active
    AND seat_row.tournament_table_id = v_source_table.id
    AND seat_row.table_session_id = v_source_session.id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'no_active_v3_seat');
  END IF;
  IF p_to_seat_number < 1 OR p_to_seat_number > 9 THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_seat_number');
  END IF;
  IF v_source_session.revision <> p_expected_source_revision
     OR v_destination_session.revision <> p_expected_destination_revision THEN
    RETURN pg_catalog.jsonb_build_object(
      'ok', false, 'error', 'STALE_STATE',
      'source_revision', v_source_session.revision,
      'destination_revision', v_destination_session.revision
    );
  END IF;
  IF floor_private.floor_table_v3_has_active_hand(v_tournament.id, v_source_table.id, v_source_session.id)
     OR floor_private.floor_table_v3_has_active_hand(v_tournament.id, v_destination_table.id, v_destination_session.id) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'table_has_active_hand');
  END IF;
  IF v_source_table.id = v_destination_table.id
     AND v_source_seat.seat_number = p_to_seat_number THEN
    v_result := pg_catalog.jsonb_build_object(
      'ok', true, 'already_there', true,
      'entry_id', v_entry.id,
      'tournament_table_id', v_source_table.id,
      'table_session_id', v_source_session.id,
      'seat_number', v_source_seat.seat_number,
      'revision', v_source_session.revision
    );
    PERFORM floor_private.floor_table_v3_save_receipt(
      v_actor, 'move_player_seat_v2', p_request_id, v_fingerprint, v_result
    );
    PERFORM online_tournament_private.assert_legacy_move_actor_v1(v_actor,p_entry_id);
  RETURN v_result;
  END IF;

  BEGIN
    IF v_source_session.id = v_destination_session.id THEN
      UPDATE public.table_sessions
      SET revision = revision + 1
      WHERE id = v_source_session.id
        AND revision = p_expected_source_revision
      RETURNING revision INTO v_source_revision;
      IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'STALE_STATE');
      END IF;
      v_destination_revision := v_source_revision;
    ELSE
      UPDATE public.table_sessions
      SET revision = revision + 1
      WHERE id = v_source_session.id
        AND revision = p_expected_source_revision
      RETURNING revision INTO v_source_revision;
      IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'STALE_STATE');
      END IF;
      UPDATE public.table_sessions
      SET revision = revision + 1
      WHERE id = v_destination_session.id
        AND revision = p_expected_destination_revision
      RETURNING revision INTO v_destination_revision;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'STALE_STATE';
      END IF;
    END IF;

    UPDATE public.tournament_seats
    SET is_active = false,
        status = 'moved'
    WHERE id = v_source_seat.id
      AND is_active;
    v_new_seat_id:=pg_catalog.gen_random_uuid();
    PERFORM private.multi_day_prepare_floor_seat_move_v1(v_source_seat.id,v_new_seat_id,v_destination_table.id,v_destination_session.id,p_to_seat_number,v_source_seat.chip_count,v_actor);
    INSERT INTO public.tournament_seats (
      id,tournament_id,
      player_id,
      entry_number,
      tournament_table_id,
      table_session_id,
      seat_number,
      chip_count,
      is_active,
      entry_id,
      status,
      assigned_by,
      assigned_at, player_name, avatar_url, table_id
    ) VALUES (
      v_new_seat_id,v_tournament.id,
      v_entry.player_id,
      v_entry.entry_no,
      v_destination_table.id,
      v_destination_session.id,
      p_to_seat_number,
      v_source_seat.chip_count,
      true,
      v_entry.id,
      'active',
      v_actor,
      pg_catalog.now(), v_source_seat.player_name, v_source_seat.avatar_url, v_destination_table.id
    )
    RETURNING id INTO v_new_seat_id;
      DELETE FROM private.multi_day_final_write_intents_v1 WHERE transaction_id=pg_catalog.txid_current() AND backend_pid=pg_catalog.pg_backend_pid() AND kind='seat' AND row_id=v_new_seat_id AND consumed;
    UPDATE public.tournament_entries
    SET seat_id=v_new_seat_id,seat_number=p_to_seat_number,
        current_stack=v_source_seat.chip_count,updated_at=pg_catalog.now()
    WHERE id=v_entry.id AND tournament_id=v_tournament.id AND status='seated';
    IF NOT FOUND THEN RAISE EXCEPTION 'canonical_move_entry_changed'; END IF;
    UPDATE public.seat_draw_receipts
    SET status='superseded',cancelled_at=pg_catalog.now()
    WHERE entry_id=v_entry.id AND status IN ('issued','printed');
    v_ticket_attempt:=0;
    LOOP
      v_ticket_attempt:=v_ticket_attempt+1;
      v_ticket_code:=pg_catalog.format('T%s-S%s-%s',v_destination_table.table_number,
        p_to_seat_number,pg_catalog.upper(pg_catalog.substr(
          pg_catalog.replace(pg_catalog.gen_random_uuid()::text,'-',''),1,6)));
      BEGIN
        INSERT INTO public.seat_draw_receipts(
          tournament_id,registration_id,entry_id,player_id,display_name,
          table_id,table_number,seat_id,seat_number,receipt_code,qr_payload,
          draw_type,status,issued_by
        ) VALUES(v_tournament.id,v_entry.registration_id,v_entry.id,v_entry.player_id,
          coalesce(nullif(v_source_seat.player_name,''),v_entry.player_id::text),
          v_destination_table.game_table_id,v_destination_table.table_number,
          v_new_seat_id,p_to_seat_number,v_ticket_code,
          pg_catalog.jsonb_build_object('v',1,'receipt_code',v_ticket_code,
            'entry_id',v_entry.id,'tournament_id',v_tournament.id,'player_id',v_entry.player_id,
            'table_number',v_destination_table.table_number,'seat_number',p_to_seat_number,
            'reason','canonical_move'),'manual_move','issued',v_actor);
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF v_ticket_attempt>=5 THEN RAISE; END IF;
      END;
    END LOOP;
    INSERT INTO public.seat_assignment_history(
      tournament_id,entry_id,player_id,from_table_id,from_table_number,from_seat_number,
      to_table_id,to_table_number,to_seat_number,reason,draw_type,actor_user_id,metadata
    ) VALUES(v_tournament.id,v_entry.id,v_entry.player_id,v_source_table.game_table_id,
      v_source_table.table_number,v_source_seat.seat_number,v_destination_table.game_table_id,
      v_destination_table.table_number,p_to_seat_number,'canonical_move','manual_move',v_actor,
      pg_catalog.jsonb_build_object('from_tournament_table_id',v_source_table.id,
        'to_tournament_table_id',v_destination_table.id,'source_session_id',v_source_session.id,
        'destination_session_id',v_destination_session.id,'request_id',p_request_id,
        'receipt_code',v_ticket_code,'chip_count_at_move',v_source_seat.chip_count));
  EXCEPTION WHEN unique_violation THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'seat_occupied');
  END;

  v_result := pg_catalog.jsonb_build_object(
    'ok', true,
    'entry_id', v_entry.id,
    'from_tournament_table_id', v_source_table.id,
    'from_table_session_id', v_source_session.id,
    'from_seat_number', v_source_seat.seat_number,
    'to_tournament_table_id', v_destination_table.id,
    'to_table_session_id', v_destination_session.id,
    'to_seat_number', p_to_seat_number,
    'seat_id', v_new_seat_id,
    'source_revision', v_source_revision,
    'destination_revision', v_destination_revision,
    'receipt_code', v_ticket_code,
    'player_name', coalesce(nullif(v_source_seat.player_name,''),v_entry.player_id::text),
    'from_table_number', v_source_table.table_number,
    'to_table_number', v_destination_table.table_number,
    'current_stack', v_source_seat.chip_count
  );
  PERFORM floor_private.floor_table_v3_save_receipt(
    v_actor, 'move_player_seat_v2', p_request_id, v_fingerprint, v_result
  );
  PERFORM online_tournament_private.assert_legacy_move_actor_v1(v_actor,p_entry_id);
  RETURN v_result;
END;
$function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.move_player_seat_v3(uuid,uuid,integer,bigint,bigint,uuid)'::regprocedure))IS DISTINCT FROM 'ebc8b198ce3c8054a2dda674eda98397'THEN RAISE EXCEPTION 'tournament_move_legacy_actor_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.move_player_seat_v3(p_entry_id uuid, p_to_tournament_table_id uuid, p_to_seat_number integer, p_expected_source_revision bigint, p_expected_destination_revision bigint, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_receipt record;
  v_tt public.tournament_tables%ROWTYPE;
  v_session public.table_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_receipt FROM floor_private.floor_table_v3_existing_receipt(
    v_actor, 'move_player_seat_v2', p_request_id
  );
  IF FOUND THEN
    IF v_receipt.request_fingerprint IS DISTINCT FROM pg_catalog.jsonb_build_object(
      'entry_id', p_entry_id,
      'to_tournament_table_id', p_to_tournament_table_id,
      'to_seat_number', p_to_seat_number,
      'expected_source_revision', p_expected_source_revision,
      'expected_destination_revision', p_expected_destination_revision
    )::text THEN
      RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'IDEMPOTENCY_CONFLICT');
    END IF;
    PERFORM online_tournament_private.assert_legacy_move_actor_v1(v_actor,p_entry_id);
    RETURN v_receipt.result;
  END IF;
  SELECT * INTO v_tt FROM public.tournament_tables WHERE id = p_to_tournament_table_id;
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_destination_table'); END IF;
  SELECT * INTO v_session FROM public.table_sessions WHERE id = v_tt.table_session_id AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'table_session_not_active'); END IF;
  IF p_to_seat_number < 1 OR p_to_seat_number > v_tt.max_seats OR v_tt.max_seats NOT IN (8, 9) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'invalid_seat_number');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.table_session_seat_locks lock_row
    WHERE lock_row.table_session_id = v_session.id
      AND lock_row.seat_number = p_to_seat_number
      AND lock_row.unlocked_at IS NULL
  ) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'error', 'seat_locked');
  END IF;
  RETURN public.move_player_seat_v2(
    p_entry_id, p_to_tournament_table_id, p_to_seat_number,
    p_expected_source_revision, p_expected_destination_revision, p_request_id
  );
END;
$function$;
DO $$ BEGIN IF md5(pg_get_functiondef('public.move_player_seat_v4(uuid,uuid,uuid,uuid,uuid,integer,bigint,bigint,bigint,bigint,text,uuid)'::regprocedure))IS DISTINCT FROM 'b09dce8aff87b23e2a5572ebf66433ae'THEN RAISE EXCEPTION 'tournament_move_legacy_actor_source_drift';END IF;END $$;
CREATE OR REPLACE FUNCTION public.move_player_seat_v4(p_entry_id uuid, p_from_tournament_table_id uuid, p_from_table_session_id uuid, p_to_tournament_table_id uuid, p_to_table_session_id uuid, p_to_seat_number integer, p_expected_source_revision bigint, p_expected_destination_revision bigint, p_expected_source_epoch bigint, p_expected_destination_epoch bigint, p_reason text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid:=auth.uid(); tour public.tournaments%ROWTYPE;
 source public.tournament_tables%ROWTYPE; destination public.tournament_tables%ROWTYPE;
 source_session public.table_sessions%ROWTYPE; destination_session public.table_sessions%ROWTYPE;
 fingerprint text; receipt record; result jsonb; affected integer;
BEGIN
 IF actor IS NULL OR p_entry_id IS NULL OR p_from_tournament_table_id IS NULL
   OR p_from_table_session_id IS NULL OR p_to_tournament_table_id IS NULL OR p_to_table_session_id IS NULL
   OR p_to_seat_number IS NULL OR p_expected_source_revision IS NULL OR p_expected_destination_revision IS NULL
   OR p_expected_source_epoch IS NULL OR p_expected_destination_epoch IS NULL OR p_request_id IS NULL
   OR nullif(pg_catalog.btrim(p_reason),'') IS NULL OR pg_catalog.length(p_reason)>500 THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','invalid_request');
 END IF;
 SELECT t.* INTO tour FROM public.tournaments t JOIN public.tournament_entries e ON e.tournament_id=t.id
   WHERE e.id=p_entry_id;
 IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('ok',false,'error','entry_not_found'); END IF;
 IF NOT floor_private.floor_table_v3_actor_is_tournament_operator(actor,tour.club_id) THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','actor_not_allowed');
 END IF;
 fingerprint:=pg_catalog.jsonb_build_object('entry',p_entry_id,'source',p_from_tournament_table_id,
   'source_session',p_from_table_session_id,'destination',p_to_tournament_table_id,
   'destination_session',p_to_table_session_id,'seat',p_to_seat_number,
   'source_revision',p_expected_source_revision,'destination_revision',p_expected_destination_revision,
   'source_epoch',p_expected_source_epoch,'destination_epoch',p_expected_destination_epoch,
   'reason',pg_catalog.btrim(p_reason))::text;
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v4',p_request_id);
 SELECT * INTO receipt FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v4',p_request_id);
 IF FOUND THEN
   IF receipt.request_fingerprint<>fingerprint THEN
     RETURN pg_catalog.jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');
   END IF;
   PERFORM online_tournament_private.assert_legacy_move_actor_v1(actor,p_entry_id);
   RETURN receipt.result;
 END IF;
 -- Acquire the underlying receipt lock BEFORE tournament, matching direct v2
 -- writers. Never adopt a prior generic v2 operation as this new reasoned intent.
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'move_player_seat_v2',p_request_id);
 IF EXISTS(SELECT 1 FROM floor_private.floor_table_v3_existing_receipt(actor,'move_player_seat_v2',p_request_id)) THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT');
 END IF;
 SELECT * INTO tour FROM public.tournaments WHERE id=tour.id FOR UPDATE;
 IF tour.status IN ('completed','cancelled') THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','tournament_not_open');
 END IF;
 SELECT t.* INTO source FROM public.tournament_tables t JOIN public.game_tables g ON g.id=t.game_table_id
   WHERE t.id=p_from_tournament_table_id AND t.tournament_id=tour.id AND g.club_id=tour.club_id;
 SELECT t.* INTO destination FROM public.tournament_tables t JOIN public.game_tables g ON g.id=t.game_table_id
   WHERE t.id=p_to_tournament_table_id AND t.tournament_id=tour.id AND g.club_id=tour.club_id;
 IF source.id IS NULL OR destination.id IS NULL THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','table_session_mismatch');
 END IF;
 IF source.table_session_id IS DISTINCT FROM p_from_table_session_id
   OR destination.table_session_id IS DISTINCT FROM p_to_table_session_id THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','table_session_mismatch');
 END IF;
 PERFORM 1 FROM public.game_tables g WHERE g.id IN(source.game_table_id,destination.game_table_id)
   ORDER BY g.id FOR UPDATE;
 PERFORM 1 FROM public.table_sessions s JOIN public.game_tables g ON g.id=s.game_table_id
   WHERE s.id IN(p_from_table_session_id,p_to_table_session_id) ORDER BY g.id,s.id FOR UPDATE;
 PERFORM 1 FROM public.tournament_tables t WHERE t.id IN(source.id,destination.id) ORDER BY t.id FOR UPDATE;
 SELECT * INTO source FROM public.tournament_tables WHERE id=source.id;
 SELECT * INTO destination FROM public.tournament_tables WHERE id=destination.id;
 SELECT * INTO source_session FROM public.table_sessions s WHERE s.id=p_from_table_session_id;
 SELECT * INTO destination_session FROM public.table_sessions s WHERE s.id=p_to_table_session_id;
 IF source.table_session_id IS DISTINCT FROM p_from_table_session_id
   OR destination.table_session_id IS DISTINCT FROM p_to_table_session_id
   OR source_session.id IS NULL OR destination_session.id IS NULL
   OR source_session.game_table_id IS DISTINCT FROM source.game_table_id
   OR destination_session.game_table_id IS DISTINCT FROM destination.game_table_id
   OR source_session.tournament_id IS DISTINCT FROM tour.id OR destination_session.tournament_id IS DISTINCT FROM tour.id THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','table_session_mismatch');
 END IF;
 IF source.status<>'active' OR destination.status<>'active'
   OR source_session.closed_at IS NOT NULL OR destination_session.closed_at IS NOT NULL THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','table_session_not_active');
 END IF;
 IF source_session.control_epoch IS DISTINCT FROM p_expected_source_epoch
   OR destination_session.control_epoch IS DISTINCT FROM p_expected_destination_epoch THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','STALE_CONTROL_EPOCH');
 END IF;
 IF source_session.revision IS DISTINCT FROM p_expected_source_revision
   OR destination_session.revision IS DISTINCT FROM p_expected_destination_revision THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','STALE_STATE');
 END IF;
 IF (SELECT count(*) FROM public.tournament_seats s WHERE s.entry_id=p_entry_id AND s.is_active
   AND s.tournament_id=tour.id AND s.tournament_table_id=source.id AND s.table_session_id=source_session.id)<>1 THEN
   RETURN pg_catalog.jsonb_build_object('ok',false,'error','no_active_v3_seat');
 END IF;
 result:=public.move_player_seat_v3(p_entry_id,p_to_tournament_table_id,p_to_seat_number,
   p_expected_source_revision,p_expected_destination_revision,p_request_id);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN PERFORM online_tournament_private.assert_legacy_move_actor_v1(actor,p_entry_id);
 RETURN result; END IF;
 IF result->>'already_there' IS DISTINCT FROM 'true' THEN
   -- These rows were created by the nested writer in THIS transaction; this is
   -- not an edit to pre-existing history/ledger. Failure rolls the whole move back.
   UPDATE public.seat_assignment_history h SET reason=pg_catalog.btrim(p_reason),
     metadata=h.metadata||pg_catalog.jsonb_build_object('operation','move_player_seat_v4',
       'source_epoch',p_expected_source_epoch,'destination_epoch',p_expected_destination_epoch)
     WHERE h.entry_id=p_entry_id AND h.tournament_id=tour.id
       AND h.metadata->>'request_id'=p_request_id::text AND h.reason='canonical_move';
   GET DIAGNOSTICS affected=ROW_COUNT;
   IF affected<>1 THEN RAISE EXCEPTION 'move_exact_intent_audit_missing'; END IF;
   UPDATE public.seat_draw_receipts r SET qr_payload=r.qr_payload||pg_catalog.jsonb_build_object('reason',pg_catalog.btrim(p_reason))
     WHERE r.entry_id=p_entry_id AND r.seat_id=(result->>'seat_id')::uuid AND r.status='issued'
       AND r.receipt_code=result->>'receipt_code';
   GET DIAGNOSTICS affected=ROW_COUNT;
   IF affected<>1 THEN RAISE EXCEPTION 'move_exact_intent_ticket_missing'; END IF;
 END IF;
 result:=result||pg_catalog.jsonb_build_object('reason',pg_catalog.btrim(p_reason),'request_id',p_request_id);
 PERFORM floor_private.floor_table_v3_save_receipt(actor,'move_player_seat_v4',p_request_id,fingerprint,result);
 PERFORM online_tournament_private.assert_legacy_move_actor_v1(actor,p_entry_id);
 RETURN result;
END $function$;
COMMIT;
