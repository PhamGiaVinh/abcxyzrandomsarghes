-- Batch corrections are atomic. Only the validating Edge function calls this writer.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE FUNCTION public.variance_open_batch(p_actor uuid,p_request uuid,p_hand uuid,p_table uuid,p_session uuid,
 p_epoch bigint,p_revision bigint,p_plan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 c record; original jsonb; receipt jsonb; previous record; n int; a uuid:=p_actor;
 cut int:=(p_plan->>'cut')::int; pos int:=(p_plan->>'order')::int; rec record; last_order int:=0;
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_revision IS NULL OR p_session IS NULL OR p_epoch IS NULL OR
   jsonb_typeof(p_plan) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('edit:'||a::text||p_request::text,0));
 IF EXISTS(SELECT FROM floor_private.variance_cancelled_edits WHERE actor=a AND request=p_request)
 THEN RAISE EXCEPTION 'edit_cancelled'; END IF;
 SELECT * INTO previous FROM floor_private.variance_edits WHERE actor=a AND request=p_request;
 IF FOUND THEN
   IF previous.hand_id IS DISTINCT FROM p_hand OR previous.revision<>p_revision OR previous.plan<>p_plan
     THEN RAISE EXCEPTION 'request_mismatch'; END IF;
   RETURN previous.receipt;
 END IF;
 SELECT t.club_id,tt.game_table_id,tt.max_seats,h.* INTO STRICT c
 FROM public.tournament_hands h JOIN public.tournament_tables tt ON tt.id=h.tournament_table_id AND tt.tournament_id=h.tournament_id
 JOIN public.tournaments t ON t.id=tt.tournament_id
 JOIN public.table_sessions s ON s.id=tt.table_session_id AND s.game_table_id=tt.game_table_id AND s.tournament_id=t.id
 WHERE h.id=p_hand AND tt.id=p_table AND s.id=p_session AND h.table_session_id=s.id AND s.control_epoch=p_epoch
   AND h.status='in_progress' AND NOT coalesce(h.is_voided,false) AND s.closed_at IS NULL AND s.control_mode='tracker'
   AND tt.status='active' AND h.source_revision=p_revision AND h.locked_by_user_id=a
   AND h.locked_at>now()-public.tracker_lock_ttl() FOR UPDATE OF t,tt,s,h;
 IF public.is_club_floor(a,c.club_id) IS NOT TRUE THEN
   PERFORM da.id FROM public.dealers d JOIN public.dealer_assignments da ON da.dealer_id=d.id
   JOIN public.dealer_attendance att ON att.id=da.attendance_id
   WHERE d.club_id=c.club_id AND d.user_id=a AND d.status='active' AND da.table_id=c.game_table_id
     AND da.table_session_id=p_session AND da.status='assigned' AND da.released_at IS NULL
     AND att.status IN ('checked_in','overtime') AND att.check_out_time IS NULL FOR SHARE OF d,da,att;
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>1 OR public.is_club_tracker(a,c.club_id) IS NOT TRUE THEN RAISE EXCEPTION 'not_assigned';END IF;
 END IF;
 PERFORM id FROM public.hand_actions WHERE hand_id=p_hand ORDER BY action_order FOR UPDATE;
 IF EXISTS(SELECT FROM public.hand_players WHERE hand_id=p_hand AND jsonb_array_length(coalesce(hole_cards,'[]'))>0)
 THEN RAISE EXCEPTION 'revealed_cards_require_review'; END IF;
 IF jsonb_typeof(p_plan->'board') IS DISTINCT FROM 'array' OR jsonb_array_length(p_plan->'board') NOT IN (0,3,4,5)
   OR EXISTS(SELECT FROM jsonb_array_elements(p_plan->'board') WITH ORDINALITY b(card,i)
      WHERE b.card IS DISTINCT FROM c.community_cards->(b.i::integer-1))
 THEN RAISE EXCEPTION 'invalid_board_prefix';END IF;
 SELECT jsonb_build_object('actions',jsonb_agg(to_jsonb(h) ORDER BY h.action_order),'board',c.community_cards,
 'button',c.button_seat,'sb',c.tracker_sb_position,'bb',c.tracker_bb_position,'stacks',
 (SELECT jsonb_object_agg(player_id,starting_stack) FROM public.hand_players WHERE hand_id=p_hand))
 INTO original FROM public.hand_actions h WHERE h.hand_id=p_hand;
 IF cut IS NOT NULL THEN
   IF cut<=pos OR EXISTS(SELECT FROM public.hand_actions WHERE hand_id=p_hand AND action_order>=cut AND action_type LIKE 'post%')
      THEN RAISE EXCEPTION 'invalid_cut';END IF;
   DELETE FROM public.hand_actions WHERE hand_id=p_hand AND action_order>=cut;
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n=0 OR n IS DISTINCT FROM (p_plan->>'dropped')::int THEN RAISE EXCEPTION 'stale_cut';END IF;
 END IF;
 IF jsonb_typeof(p_plan->'changes') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_plan->'changes')<2 OR p_plan ? 'setup'
    OR pos IS NULL OR pos IS DISTINCT FROM (p_plan#>>'{changes,0,order}')::int
 THEN RAISE EXCEPTION 'invalid_batch'; END IF;
 FOR rec IN SELECT * FROM jsonb_to_recordset(p_plan->'changes') AS row_edit("order" int,type text,amount bigint)
 LOOP
   IF rec."order" IS NULL OR rec."order"<=last_order OR rec."order">=cut
      OR rec.type IS NULL OR rec.type NOT IN ('bet','call','check','fold','raise','all_in')
      OR rec.amount IS NULL OR rec.amount<0
   THEN RAISE EXCEPTION 'invalid_action'; END IF;
   UPDATE public.hand_actions SET action_type=rec.type, action_amount=rec.amount
     WHERE hand_id=p_hand AND action_order=rec."order" AND action_type NOT LIKE 'post%';
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>1 THEN RAISE EXCEPTION 'stale_batch'; END IF;
   last_order:=rec."order";
 END LOOP;
 UPDATE public.tournament_hands SET community_cards=p_plan->'board',locked_at=now(),updated_at=now() WHERE id=p_hand;
 receipt:=jsonb_build_object('request',p_request,'hand',p_hand,'source',p_revision,'cut',cut,'order',pos);
 INSERT INTO floor_private.variance_edits(actor,request,hand_id,revision,original,plan,receipt)
 VALUES(a,p_request,p_hand,p_revision,original,p_plan,receipt);
 INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
 VALUES(c.club_id,a,'tracker_open_edit','tournament_hand',p_hand,receipt);
 RETURN receipt;
END $body$;
REVOKE ALL ON FUNCTION public.variance_open_batch(uuid,uuid,uuid,uuid,uuid,bigint,bigint,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.variance_open_batch(uuid,uuid,uuid,uuid,uuid,bigint,bigint,jsonb) TO service_role;
COMMIT;
