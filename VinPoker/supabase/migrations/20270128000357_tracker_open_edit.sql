-- Only the Edge validator can submit a normalized continuation. Recheck scope under lock.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE floor_private.variance_edits(
 actor uuid NOT NULL,request uuid NOT NULL,hand_id uuid NOT NULL,revision bigint NOT NULL,
 original jsonb NOT NULL,plan jsonb NOT NULL,receipt jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor,request)
);
REVOKE ALL ON floor_private.variance_edits FROM public,anon,authenticated,service_role;
-- Recovery and commit serialize on the same key. A late delivery cannot write
-- once the original request has been resolved as cancelled.
CREATE TABLE floor_private.variance_cancelled_edits(
 actor uuid NOT NULL, request uuid NOT NULL, hand_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor,request)
);
REVOKE ALL ON floor_private.variance_cancelled_edits FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.variance_resolve_edit(p_hand uuid,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='3s' AS $resolve$
DECLARE a uuid:=auth.uid(); saved record;
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_hand IS NULL THEN RAISE EXCEPTION 'invalid_request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('edit:'||a::text||p_request::text,0));
 SELECT * INTO saved FROM floor_private.variance_edits WHERE actor=a AND request=p_request;
 IF FOUND THEN
   IF saved.hand_id<>p_hand THEN RAISE EXCEPTION 'request_mismatch'; END IF;
   RETURN saved.receipt||jsonb_build_object('status','committed');
 END IF;
 IF NOT EXISTS(SELECT FROM public.tournament_hands WHERE id=p_hand AND locked_by_user_id=a)
 THEN RAISE EXCEPTION 'not_holder'; END IF;
 INSERT INTO floor_private.variance_cancelled_edits(actor,request,hand_id)
 VALUES(a,p_request,p_hand) ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT FROM floor_private.variance_cancelled_edits WHERE actor=a AND request=p_request AND hand_id=p_hand)
 THEN RAISE EXCEPTION 'request_mismatch'; END IF;
 RETURN jsonb_build_object('request',p_request,'hand',p_hand,'status','cancelled');
END $resolve$;
REVOKE ALL ON FUNCTION public.variance_resolve_edit(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.variance_resolve_edit(uuid,uuid) TO authenticated;
CREATE FUNCTION public.variance_open_edit(p_actor uuid,p_request uuid,p_hand uuid,p_table uuid,p_session uuid,
 p_epoch bigint,p_revision bigint,p_plan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 c record; original jsonb; receipt jsonb; previous record; n int; a uuid:=p_actor;
 cut int:=(p_plan->>'cut')::int; pos int:=(p_plan->>'order')::int; target record; rec record; x record;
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
 IF pos IS NOT NULL THEN
   IF p_plan->>'type' NOT IN ('bet','call','check','fold','raise','all_in') OR (p_plan->>'amount')::integer<0
     THEN RAISE EXCEPTION 'invalid_action'; END IF;
   UPDATE public.hand_actions SET action_type=p_plan->>'type',action_amount=(p_plan->>'amount')::int
    WHERE hand_id=p_hand AND action_order=pos AND action_type NOT LIKE 'post%';
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>1 THEN RAISE EXCEPTION 'invalid_order'; END IF;
 ELSIF jsonb_typeof(p_plan->'setup')='object' THEN
   IF (p_plan#>>'{setup,button}')::int NOT BETWEEN 1 AND c.max_seats OR
      (SELECT count(*) FROM public.hand_players WHERE hand_id=p_hand)<>jsonb_array_length(p_plan#>'{setup,seeds}') OR
      (SELECT sum(starting_stack) FROM public.hand_players WHERE hand_id=p_hand) IS DISTINCT FROM
      (SELECT sum((v->>'starting_stack')::int) FROM jsonb_array_elements(p_plan#>'{setup,seeds}') v)
   THEN RAISE EXCEPTION 'invalid_roster'; END IF;
   FOR rec IN SELECT * FROM jsonb_to_recordset(p_plan#>'{setup,seeds}') f(player_id uuid,seat_number int,starting_stack int) ORDER BY seat_number LOOP
      SELECT * INTO STRICT target FROM public.hand_players WHERE hand_id=p_hand AND seat_number=rec.seat_number AND player_id=rec.player_id FOR UPDATE;
      IF rec.starting_stack<1 OR rec.starting_stack IS NULL THEN RAISE EXCEPTION 'invalid_stack';END IF;
      IF target.starting_stack IS DISTINCT FROM rec.starting_stack THEN
        SELECT s.id seat_id,e.id entry_id,cc.id count_id INTO STRICT x
        FROM public.tournament_seats s JOIN public.tournament_entries e ON e.id=s.entry_id AND e.player_id=s.player_id
         AND e.tournament_id=s.tournament_id AND e.entry_no=s.entry_number
        JOIN public.tournament_chip_counts cc ON cc.player_id=s.player_id AND cc.entry_number=s.entry_number AND cc.tournament_id=s.tournament_id
        WHERE s.tournament_table_id=p_table AND s.tournament_id=c.tournament_id AND s.table_session_id=p_session
         AND s.is_active AND s.status='active' AND e.status='seated' AND s.seat_number=rec.seat_number
         AND s.player_id=rec.player_id AND s.entry_number=target.entry_number AND s.chip_count=target.starting_stack
         AND e.current_stack=target.starting_stack AND cc.chip_count=target.starting_stack FOR UPDATE OF s,e,cc;
        UPDATE public.tournament_entries SET current_stack=rec.starting_stack,updated_at=now() WHERE id=x.entry_id;
        UPDATE public.tournament_chip_counts SET chip_count=rec.starting_stack,updated_at=now() WHERE id=x.count_id;
        UPDATE public.tournament_seats SET chip_count=rec.starting_stack WHERE id=x.seat_id;
        UPDATE public.hand_players SET starting_stack=rec.starting_stack WHERE hand_id=p_hand AND player_id=rec.player_id AND entry_number=target.entry_number;
      END IF;
   END LOOP;
   -- Blind receipts and the previous hand's dead-button lineage are frozen.
   IF (p_plan#>>'{setup,button}')::int IS DISTINCT FROM c.button_seat
      OR (p_plan#>>'{setup,sb}')::int IS DISTINCT FROM c.tracker_sb_position
      OR (p_plan#>>'{setup,bb}')::int IS DISTINCT FROM c.tracker_bb_position
      OR EXISTS(SELECT FROM jsonb_to_recordset(p_plan#>'{setup,posts}') f(n int,player uuid)
          WHERE NOT EXISTS(SELECT FROM public.hand_actions a WHERE a.hand_id=p_hand
           AND a.action_order=f.n AND a.player_id=f.player AND a.action_type IN ('post_bb','post_sb','post_ante')))
   THEN RAISE EXCEPTION 'frozen_blind_positions';END IF;
 ELSE
   RAISE EXCEPTION 'missing_edit';
 END IF;
 UPDATE public.tournament_hands SET community_cards=p_plan->'board',locked_at=now(),updated_at=now() WHERE id=p_hand;
 receipt:=jsonb_build_object('request',p_request,'hand',p_hand,'source',p_revision,'cut',cut,'order',pos);
 INSERT INTO floor_private.variance_edits(actor,request,hand_id,revision,original,plan,receipt)
 VALUES(a,p_request,p_hand,p_revision,original,p_plan,receipt);
 INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
 VALUES(c.club_id,a,'tracker_open_edit','tournament_hand',p_hand,receipt);
 RETURN receipt;
END $body$;
REVOKE ALL ON FUNCTION public.variance_open_edit(uuid,uuid,uuid,uuid,uuid,bigint,bigint,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.variance_open_edit(uuid,uuid,uuid,uuid,uuid,bigint,bigint,jsonb) TO service_role;
COMMIT;
