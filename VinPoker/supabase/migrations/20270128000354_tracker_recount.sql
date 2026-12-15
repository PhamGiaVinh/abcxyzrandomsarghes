-- Between-hands recount. Immutable receipts, no retroactive hand edits.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $preflight$
BEGIN
 IF to_regclass('floor_private.variance_recounts') IS NOT NULL OR
    to_regprocedure('public.variance_recount(uuid,uuid,uuid,bigint,uuid,jsonb,text)') IS NOT NULL THEN
   RAISE EXCEPTION 'recount_collision';
 END IF;
END $preflight$;
CREATE TABLE floor_private.variance_recounts(
 actor uuid NOT NULL, request uuid NOT NULL, intent jsonb NOT NULL, receipt jsonb NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor,request)
);
REVOKE ALL ON floor_private.variance_recounts FROM public,anon,authenticated,service_role;
CREATE FUNCTION public.variance_recount(p_tournament uuid,p_table uuid,p_session uuid,p_epoch bigint,p_request uuid,p_counts jsonb,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 a uuid:=auth.uid(); c record; item record; x record; previous record;
 intent jsonb:=jsonb_build_array(p_tournament,p_table,p_session,p_epoch,p_counts,p_reason);
 receipt jsonb; changes jsonb:='[]'; delta bigint:=0; assignment_count integer;
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
    OR jsonb_typeof(p_counts) IS DISTINCT FROM 'array' OR jsonb_array_length(p_counts) NOT BETWEEN 1 AND 10 THEN
   RAISE EXCEPTION 'invalid_request';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('recount:'||a::text||p_request::text,0));
 SELECT t.club_id,tt.game_table_id INTO c FROM public.tournaments t
 JOIN public.tournament_tables tt ON tt.tournament_id=t.id
 JOIN public.table_sessions s ON s.id=tt.table_session_id AND s.game_table_id=tt.game_table_id AND s.tournament_id=t.id
 WHERE t.id=p_tournament AND tt.id=p_table AND s.id=p_session AND s.control_epoch=p_epoch
   AND s.closed_at IS NULL AND s.control_mode='tracker' AND tt.status='active'
   AND t.status::text IN ('live','registration_closed','registration_open','running','in_progress','paused','break')
 FOR UPDATE OF t,tt,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale_table'; END IF;
 IF public.is_club_floor(a,c.club_id) IS NOT TRUE THEN
   PERFORM da.id FROM public.dealers d JOIN public.dealer_assignments da ON da.dealer_id=d.id
   JOIN public.dealer_attendance att ON att.id=da.attendance_id
   WHERE d.club_id=c.club_id AND d.user_id=a AND d.status='active' AND da.table_id=c.game_table_id
     AND da.table_session_id=p_session AND da.status='assigned' AND da.released_at IS NULL
     AND att.status IN ('checked_in','overtime') AND att.check_out_time IS NULL FOR SHARE OF d,da,att;
   GET DIAGNOSTICS assignment_count=ROW_COUNT;
   IF assignment_count<>1 OR public.is_club_tracker(a,c.club_id) IS NOT TRUE THEN RAISE EXCEPTION 'not_assigned'; END IF;
 END IF;
 SELECT * INTO previous FROM floor_private.variance_recounts r WHERE r.actor=a AND r.request=p_request;
 IF FOUND THEN
   IF previous.intent IS DISTINCT FROM intent THEN RAISE EXCEPTION 'request_mismatch'; END IF;
   RETURN previous.receipt;
 END IF;
 IF EXISTS(SELECT 1 FROM public.tournament_hands WHERE tournament_id=p_tournament AND
     (tournament_table_id=p_table OR table_session_id=p_session) AND status='in_progress' AND NOT coalesce(is_voided,false))
 THEN RAISE EXCEPTION 'hand_in_progress'; END IF;
 IF (SELECT count(DISTINCT (v->>'seat')::int) FROM jsonb_array_elements(p_counts) v)<>jsonb_array_length(p_counts)
 THEN RAISE EXCEPTION 'duplicate_seat'; END IF;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_counts) f(seat int,player uuid,entry int,old_stack int,new_stack int) ORDER BY seat LOOP
   IF item.new_stack IS NULL OR item.new_stack<1 OR item.old_stack IS NULL OR item.old_stack<1
      OR item.new_stack=item.old_stack THEN RAISE EXCEPTION 'invalid_count'; END IF;
   SELECT s.id seat_id,e.id entry_id,cc.id count_id INTO STRICT x
   FROM public.tournament_seats s JOIN public.tournament_entries e ON e.id=s.entry_id AND e.player_id=s.player_id
    AND e.tournament_id=s.tournament_id AND e.entry_no=s.entry_number
   JOIN public.tournament_chip_counts cc ON cc.player_id=s.player_id AND cc.entry_number=s.entry_number AND cc.tournament_id=s.tournament_id
   WHERE s.tournament_table_id=p_table AND s.tournament_id=p_tournament AND s.table_session_id=p_session
    AND s.is_active AND s.status='active' AND e.status='seated' AND s.seat_number=item.seat
    AND s.player_id=item.player AND s.entry_number=item.entry AND s.chip_count=item.old_stack
    AND e.current_stack=item.old_stack AND cc.chip_count=item.old_stack FOR UPDATE OF s,e,cc;
   UPDATE public.tournament_entries SET current_stack=item.new_stack,updated_at=now() WHERE id=x.entry_id;
   UPDATE public.tournament_chip_counts SET chip_count=item.new_stack,updated_at=now() WHERE id=x.count_id;
   UPDATE public.tournament_seats SET chip_count=item.new_stack WHERE id=x.seat_id;
   delta:=delta+item.new_stack-item.old_stack;
   changes:=changes||jsonb_build_array(to_jsonb(item)||jsonb_build_object('entry_id',x.entry_id,'delta',item.new_stack-item.old_stack));
 END LOOP;
 receipt:=jsonb_build_object('actor',a,'request',p_request,'tournament',p_tournament,'table',p_table,'session',p_session,
    'epoch',p_epoch,'reason',p_reason,'at',now(),'changes',changes,'delta',delta);
 INSERT INTO floor_private.variance_recounts(actor,request,intent,receipt) VALUES(a,p_request,intent,receipt);
 INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
 VALUES(c.club_id,a,'tracker_break_recount','tournament_table',p_table,receipt);
 RETURN receipt;
END $body$;
REVOKE ALL ON FUNCTION public.variance_recount(uuid,uuid,uuid,bigint,uuid,jsonb,text) FROM public,anon,service_role;
GRANT EXECUTE ON FUNCTION public.variance_recount(uuid,uuid,uuid,bigint,uuid,jsonb,text) TO authenticated;
COMMIT;
