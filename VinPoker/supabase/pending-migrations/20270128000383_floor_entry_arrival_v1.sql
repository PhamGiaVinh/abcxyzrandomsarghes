-- CLI scaffold 20261201152310; checked forward slot383 after382.
-- Owner rule: played begins at Floor's explicit received-seat confirmation.
-- BUILD/isolated TEST only; production application/activation requires release GO.
-- ROLLBACK: disable the frontend consumer; revoke authenticated EXECUTE on the
-- resolver. Retain immutable arrival and operation receipts, and the authorized
-- reader for history. Never erase participation or restore money/entry rows.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $guard$
BEGIN
 IF current_user<>'postgres' OR to_regclass('floor_private.entry_arrivals_v1') IS NOT NULL
  OR to_regprocedure('public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text)') IS NOT NULL
  OR to_regprocedure('public.get_floor_entry_arrival_v1(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('floor_private.can_confirm_entry_arrival_v1(uuid,uuid)') IS NOT NULL
  OR to_regprocedure('floor_private.guard_entry_arrival_immutable_v1()') IS NOT NULL
  OR to_regprocedure('floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)') IS NULL
  OR to_regprocedure('floor_private.floor_table_v3_save_receipt(uuid,text,uuid,text,jsonb)') IS NULL
  OR to_regprocedure('public.is_club_floor(uuid,uuid)') IS NULL
  OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='floor_private' AND nspowner<>'postgres'::regrole)
  OR has_schema_privilege('authenticated','floor_private','CREATE')
  OR has_schema_privilege('anon','floor_private','CREATE')
 THEN RAISE EXCEPTION 'entry_arrival383_catalog_or_dependency_drift'; END IF;
END $guard$;

CREATE TABLE floor_private.entry_arrivals_v1(
 id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 tournament_id uuid NOT NULL REFERENCES public.tournaments(id),
 event_id uuid REFERENCES public.tournament_events(id),phase text,
 entry_id uuid NOT NULL UNIQUE REFERENCES public.tournament_entries(id),
 player_id uuid NOT NULL,member_id uuid,customer_ref uuid NOT NULL,
 tournament_table_id uuid NOT NULL REFERENCES public.tournament_tables(id),
 table_session_id uuid NOT NULL REFERENCES public.table_sessions(id),
 seat_id uuid NOT NULL REFERENCES public.tournament_seats(id),
 seat_number integer NOT NULL CHECK(seat_number BETWEEN 1 AND 9),
 control_epoch bigint NOT NULL CHECK(control_epoch>=0),
 confirmed_by uuid NOT NULL,confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX entry_arrivals_club_customer_v1 ON floor_private.entry_arrivals_v1(club_id,customer_ref,tournament_id);
ALTER TABLE floor_private.entry_arrivals_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.entry_arrivals_v1 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION floor_private.guard_entry_arrival_immutable_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'entry_arrival_is_immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER entry_arrival_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.entry_arrivals_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.guard_entry_arrival_immutable_v1();

-- The general table operator helper includes Cashier; receiving a player is a
-- Floor action. Reuse the existing Floor role policy, owner and super admin.
CREATE FUNCTION floor_private.can_confirm_entry_arrival_v1(p_actor uuid,p_club uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_actor IS NOT NULL AND p_club IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club AND c.owner_id=p_actor)
  OR public.is_club_floor(p_actor,p_club)
  OR public.has_role(p_actor,'super_admin'::public.app_role));
$$;
REVOKE ALL ON FUNCTION floor_private.can_confirm_entry_arrival_v1(uuid,uuid),
 floor_private.guard_entry_arrival_immutable_v1() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.get_floor_entry_arrival_v1(p_tournament_id uuid,p_entry_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();club uuid;arrival jsonb;
BEGIN
 SELECT t.club_id INTO club FROM public.tournaments t WHERE t.id=p_tournament_id AND t.deleted_at IS NULL;
 IF NOT FOUND OR NOT floor_private.can_confirm_entry_arrival_v1(actor,club) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
 SELECT to_jsonb(a) INTO arrival FROM floor_private.entry_arrivals_v1 a
 WHERE a.club_id=club AND a.tournament_id=p_tournament_id AND a.entry_id=p_entry_id;
 RETURN jsonb_build_object('ok',true,'tournament_id',p_tournament_id,'entry_id',p_entry_id,
  'status',CASE WHEN arrival IS NULL THEN 'not_found' ELSE 'confirmed' END,'attendance',arrival);
END $$;

CREATE FUNCTION public.resolve_floor_entry_arrival_v1(
 p_actor_id uuid,p_request_id uuid,p_intent jsonb,p_action text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();tour public.tournaments%ROWTYPE;tbl public.tournament_tables%ROWTYPE;
 session public.table_sessions%ROWTYPE;seat public.tournament_seats%ROWTYPE;entry public.tournament_entries%ROWTYPE;
 arrival floor_private.entry_arrivals_v1%ROWTYPE;stored record;result jsonb;
 problem text;already boolean:=false;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_actor_id THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
 IF p_request_id IS NULL OR p_action IS NULL OR p_action NOT IN('confirm','read','cancel')
  OR jsonb_typeof(p_intent) IS DISTINCT FROM 'object' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_intent))<>8
  OR EXISTS(SELECT 1 FROM unnest(ARRAY['tournament_id','entry_id','player_id','tournament_table_id','table_session_id','seat_id']) k
   WHERE coalesce(p_intent->>k,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  OR jsonb_typeof(p_intent->'seat_number') IS DISTINCT FROM 'number'
  OR coalesce(p_intent->>'seat_number','') !~ '^[1-9]$'
  OR jsonb_typeof(p_intent->'control_epoch') IS DISTINCT FROM 'number'
  OR coalesce(p_intent->>'control_epoch','') !~ '^[0-9]{1,16}$' THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
 IF (p_intent->>'control_epoch')::numeric>9007199254740991 THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
 SELECT * INTO tour FROM public.tournaments WHERE id=(p_intent->>'tournament_id')::uuid AND deleted_at IS NULL;
 IF NOT FOUND OR NOT floor_private.can_confirm_entry_arrival_v1(actor,tour.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'confirm_floor_entry_arrival_v1',p_request_id);
 -- A revoked caller must not receive a saved result after waiting on its lock.
 SELECT * INTO tour FROM public.tournaments WHERE id=(p_intent->>'tournament_id')::uuid AND deleted_at IS NULL;
 IF NOT FOUND OR NOT floor_private.can_confirm_entry_arrival_v1(actor,tour.club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
 SELECT * INTO stored FROM floor_private.floor_table_v3_existing_receipt(actor,'confirm_floor_entry_arrival_v1',p_request_id);
 IF FOUND THEN
  IF stored.request_fingerprint IS DISTINCT FROM p_intent::text THEN
   RETURN jsonb_build_object('ok',false,'error','IDEMPOTENCY_CONFLICT'); END IF;
  IF stored.result->>'status'='confirmed' AND stored.result->'attendance'->>'club_id' IS DISTINCT FROM tour.club_id::text THEN
   RETURN jsonb_build_object('ok',false,'error','receipt_identity_mismatch'); END IF;
  RETURN stored.result;
 END IF;
 result:=jsonb_build_object('ok',true,'actor_id',actor,'request_id',p_request_id,'intent',p_intent);
 IF p_action='read' THEN RETURN result||jsonb_build_object('status','not_found'); END IF;
 IF p_action='cancel' THEN
  result:=result||jsonb_build_object('status','cancelled');
 ELSE
  <<validate_seat>>
  BEGIN
   SELECT * INTO tour FROM public.tournaments WHERE id=tour.id FOR UPDATE;
   IF tour.deleted_at IS NOT NULL OR tour.status IS NULL OR tour.status IN('completed','finished','cancelled') THEN
    problem:='tournament_not_open';EXIT validate_seat;END IF;
   SELECT * INTO tbl FROM public.tournament_tables WHERE id=(p_intent->>'tournament_table_id')::uuid AND tournament_id=tour.id;
   IF NOT FOUND THEN problem:='seat_context_changed';EXIT validate_seat;END IF;
   PERFORM 1 FROM public.game_tables WHERE id=tbl.game_table_id AND club_id=tour.club_id FOR UPDATE;
   IF NOT FOUND THEN problem:='seat_context_changed';EXIT validate_seat;END IF;
   SELECT * INTO session FROM public.table_sessions WHERE id=(p_intent->>'table_session_id')::uuid FOR UPDATE;
   SELECT * INTO tbl FROM public.tournament_tables WHERE id=tbl.id FOR UPDATE;
   IF session.id IS NULL OR session.closed_at IS NOT NULL OR tbl.status IS DISTINCT FROM 'active'
    OR tbl.table_session_id IS DISTINCT FROM session.id OR session.tournament_id IS DISTINCT FROM tour.id
    OR session.club_id IS DISTINCT FROM tour.club_id OR session.game_table_id IS DISTINCT FROM tbl.game_table_id
    OR session.control_epoch IS DISTINCT FROM (p_intent->>'control_epoch')::bigint THEN
    problem:='seat_context_changed';EXIT validate_seat;END IF;
   SELECT * INTO seat FROM public.tournament_seats WHERE id=(p_intent->>'seat_id')::uuid FOR UPDATE;
   SELECT * INTO entry FROM public.tournament_entries WHERE id=(p_intent->>'entry_id')::uuid FOR UPDATE;
   IF seat.id IS NULL OR entry.id IS NULL OR seat.is_active IS DISTINCT FROM true OR entry.status IS DISTINCT FROM 'seated'
    OR seat.tournament_id IS DISTINCT FROM tour.id OR entry.tournament_id IS DISTINCT FROM tour.id
    OR seat.tournament_table_id IS DISTINCT FROM tbl.id OR seat.table_session_id IS DISTINCT FROM session.id
    OR seat.entry_id IS DISTINCT FROM entry.id OR seat.player_id IS DISTINCT FROM entry.player_id
    OR seat.player_id IS DISTINCT FROM (p_intent->>'player_id')::uuid
    OR seat.seat_number IS DISTINCT FROM (p_intent->>'seat_number')::integer
    -- Legacy entry.table_id is not updated by every canonical move. The exact
    -- seat/entry and tournament-table/session identities above are authoritative.
    OR entry.seat_id IS DISTINCT FROM seat.id
    OR entry.entry_no IS DISTINCT FROM seat.entry_number
    OR entry.seat_number IS DISTINCT FROM seat.seat_number
    OR (SELECT count(*) FROM public.tournament_seats WHERE entry_id=entry.id AND is_active)<>1 THEN
    problem:='seat_context_changed';EXIT validate_seat;END IF;
   IF tour.event_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tournament_events WHERE id=tour.event_id AND club_id=tour.club_id) THEN
    problem:='entry_parent_mismatch';EXIT validate_seat;END IF;
   IF entry.member_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.club_members m WHERE m.id=entry.member_id AND m.club_id=tour.club_id
    AND (m.player_user_id IS NULL OR m.player_user_id=entry.player_id)) THEN
    problem:='entry_member_mismatch';EXIT validate_seat;END IF;
  END validate_seat;
  -- Business locks may also have waited while authority changed.
  IF NOT floor_private.can_confirm_entry_arrival_v1(actor,tour.club_id) THEN
   RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF problem IS NOT NULL THEN
   result:=result||jsonb_build_object('status','rejected','error',problem);
  ELSE
   SELECT * INTO arrival FROM floor_private.entry_arrivals_v1 WHERE entry_id=entry.id;
   already:=FOUND;
   IF already AND (arrival.club_id IS DISTINCT FROM tour.club_id OR arrival.tournament_id IS DISTINCT FROM tour.id
    OR arrival.player_id IS DISTINCT FROM entry.player_id) THEN
    RETURN jsonb_build_object('ok',false,'error','receipt_identity_mismatch'); END IF;
   IF NOT already THEN
    INSERT INTO floor_private.entry_arrivals_v1(club_id,tournament_id,event_id,phase,entry_id,player_id,member_id,customer_ref,
     tournament_table_id,table_session_id,seat_id,seat_number,control_epoch,confirmed_by)
    VALUES(tour.club_id,tour.id,tour.event_id,tour.phase,entry.id,entry.player_id,entry.member_id,coalesce(entry.member_id,entry.player_id),
     tbl.id,session.id,seat.id,seat.seat_number,session.control_epoch,actor) RETURNING * INTO arrival;
   END IF;
   result:=result||jsonb_build_object('status','confirmed','attendance',to_jsonb(arrival),'already_confirmed',already);
  END IF;
 END IF;
 PERFORM floor_private.floor_table_v3_save_receipt(actor,'confirm_floor_entry_arrival_v1',p_request_id,p_intent::text,result);
 RETURN result;
END $$;
ALTER FUNCTION public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text) OWNER TO postgres;
ALTER FUNCTION public.get_floor_entry_arrival_v1(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text),
 public.get_floor_entry_arrival_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_floor_entry_arrival_v1(uuid,uuid,jsonb,text),
 public.get_floor_entry_arrival_v1(uuid,uuid) TO authenticated;
COMMIT;
