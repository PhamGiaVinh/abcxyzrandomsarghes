BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE floor_private.variance_handoffs(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,hand_id uuid NOT NULL,actor uuid NOT NULL,
 request uuid NOT NULL,prior_holder uuid NOT NULL,next_holder uuid NOT NULL,returned boolean NOT NULL,
 session_id uuid NOT NULL,epoch bigint NOT NULL,revision bigint NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(actor,request)
);
REVOKE ALL ON floor_private.variance_handoffs FROM public,anon,authenticated,service_role;
CREATE FUNCTION public.variance_handoff(p_hand uuid,p_table uuid,p_session uuid,p_epoch bigint,p_return boolean,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 a uuid:=auth.uid(); c record; last_event record; target uuid; n int; receipt jsonb;
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_return IS NULL THEN RAISE EXCEPTION 'invalid_request'; END IF;
 SELECT t.club_id,tt.game_table_id,h.locked_by_user_id,h.locked_at,h.source_revision INTO STRICT c
 FROM public.tournament_hands h JOIN public.tournament_tables tt ON tt.id=h.tournament_table_id AND tt.tournament_id=h.tournament_id
 JOIN public.tournaments t ON t.id=tt.tournament_id
 JOIN public.table_sessions s ON s.id=tt.table_session_id AND s.game_table_id=tt.game_table_id AND s.tournament_id=t.id
 WHERE h.id=p_hand AND tt.id=p_table AND s.id=p_session AND h.table_session_id=s.id AND s.control_epoch=p_epoch
  AND h.status='in_progress' AND NOT coalesce(h.is_voided,false) AND s.closed_at IS NULL AND s.control_mode='tracker'
  AND tt.status='active' FOR UPDATE OF t,tt,s,h;
 IF public.is_club_floor(a,c.club_id) IS NOT TRUE THEN RAISE EXCEPTION 'floor_required'; END IF;
 SELECT * INTO last_event FROM floor_private.variance_handoffs WHERE actor=a AND request=p_request;
 IF FOUND THEN
   IF last_event.hand_id<>p_hand OR last_event.returned<>p_return OR last_event.session_id<>p_session OR last_event.epoch<>p_epoch
   THEN RAISE EXCEPTION 'request_mismatch'; END IF;
   RETURN jsonb_build_object('request',p_request,'duplicate',true);
 END IF;
 IF p_return THEN
   SELECT * INTO STRICT last_event FROM floor_private.variance_handoffs WHERE hand_id=p_hand ORDER BY id DESC LIMIT 1;
   IF last_event.returned OR last_event.actor<>a OR last_event.session_id<>p_session OR last_event.epoch<>p_epoch
     OR c.locked_by_user_id IS DISTINCT FROM a OR c.locked_at IS NULL OR c.locked_at<=now()-public.tracker_lock_ttl()
   THEN RAISE EXCEPTION 'handoff_changed'; END IF;
   target:=last_event.prior_holder;
 ELSE
   -- The existing heartbeat/delete paths require a Tracker grant even for Floor.
   IF public.is_club_tracker(a,c.club_id) IS NOT TRUE THEN RAISE EXCEPTION 'floor_tracker_required'; END IF;
   IF c.locked_by_user_id IS NULL OR c.locked_by_user_id=a THEN RAISE EXCEPTION 'no_tracker'; END IF;
   target:=c.locked_by_user_id;
 END IF;
 PERFORM da.id FROM public.dealers d JOIN public.dealer_assignments da ON da.dealer_id=d.id
 JOIN public.dealer_attendance att ON att.id=da.attendance_id
 WHERE d.club_id=c.club_id AND d.user_id=target AND d.status='active' AND da.table_id=c.game_table_id
   AND da.table_session_id=p_session AND da.status='assigned' AND da.released_at IS NULL
   AND att.status IN ('checked_in','overtime') AND att.check_out_time IS NULL FOR SHARE OF d,da,att;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 OR public.is_club_tracker(target,c.club_id) IS NOT TRUE THEN RAISE EXCEPTION 'tracker_assignment_changed'; END IF;
 IF NOT p_return THEN target:=a; END IF;
 UPDATE public.tournament_hands SET locked_by_user_id=target,locked_at=now(),updated_at=now() WHERE id=p_hand;
 INSERT INTO floor_private.variance_handoffs(hand_id,actor,request,prior_holder,next_holder,returned,session_id,epoch,revision)
 VALUES(p_hand,a,p_request,c.locked_by_user_id,target,p_return,p_session,p_epoch,c.source_revision);
 receipt:=jsonb_build_object('request',p_request,'previous',c.locked_by_user_id,'holder',target,'returned',p_return,'session',p_session);
 INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
 VALUES(c.club_id,a,'tracker_handoff','tournament_hand',p_hand,receipt);
 RETURN receipt;
END $body$;
REVOKE ALL ON FUNCTION public.variance_handoff(uuid,uuid,uuid,bigint,boolean,uuid) FROM public,anon,service_role;
GRANT EXECUTE ON FUNCTION public.variance_handoff(uuid,uuid,uuid,bigint,boolean,uuid) TO authenticated;
COMMIT;
