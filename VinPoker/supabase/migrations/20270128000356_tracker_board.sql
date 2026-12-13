BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE floor_private.variance_board_receipts(
 actor uuid NOT NULL, request uuid NOT NULL, intent jsonb NOT NULL, receipt jsonb NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(actor,request)
);
REVOKE ALL ON floor_private.variance_board_receipts FROM public,anon,authenticated,service_role;
CREATE FUNCTION public.variance_board(p_tournament uuid,p_table uuid,p_session uuid,p_epoch bigint,p_hand uuid,
 p_request uuid,p_revision bigint,p_old jsonb,p_new jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE
 a uuid:=auth.uid(); ctx jsonb; h record; previous record; n int; m int; result jsonb; receipt jsonb;
 intent jsonb:=jsonb_build_array(p_tournament,p_table,p_session,p_epoch,p_hand,p_revision,p_old,p_new);
BEGIN
 IF a IS NULL OR p_request IS NULL OR p_session IS NULL OR p_epoch IS NULL OR p_revision IS NULL
   OR jsonb_typeof(p_old) IS DISTINCT FROM 'array' OR jsonb_typeof(p_new) IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION 'invalid_request';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('board:'||a::text||p_request::text,0));
 SELECT * INTO previous FROM floor_private.variance_board_receipts r WHERE r.actor=a AND r.request=p_request;
 IF FOUND THEN
   IF previous.intent IS DISTINCT FROM intent THEN RAISE EXCEPTION 'request_mismatch'; END IF;
   RETURN previous.receipt;
 END IF;
 SELECT community_cards,source_revision INTO STRICT h FROM public.tournament_hands
 WHERE id=p_hand AND tournament_id=p_tournament AND tournament_table_id=p_table AND table_session_id=p_session FOR UPDATE;
 ctx:=public._tracker_correction_uat_context(p_tournament,p_table,p_hand,'undo_open_hand');
 IF ctx->>'ok' IS DISTINCT FROM 'true' OR (ctx->>'control_epoch')::bigint IS DISTINCT FROM p_epoch OR
    h.community_cards IS DISTINCT FROM p_old OR h.source_revision IS DISTINCT FROM p_revision THEN
   RAISE EXCEPTION 'stale_board';
 END IF;
 n:=jsonb_array_length(p_old);m:=jsonb_array_length(p_new);
 IF n NOT IN (3,4,5) OR m NOT IN (0,3,4,5) OR m>n OR p_old=p_new THEN RAISE EXCEPTION 'invalid_board';END IF;
 IF m<n AND (m<>CASE n WHEN 3 THEN 0 ELSE n-1 END OR
   EXISTS(SELECT FROM generate_series(0,m-1) i WHERE p_old->i IS DISTINCT FROM p_new->i)
   OR EXISTS(SELECT FROM public.hand_actions WHERE hand_id=p_hand AND
     (street IS NULL OR street NOT IN ('preflop','flop','turn') OR (n<=4 AND street='turn') OR (n=3 AND street='flop'))))
 THEN RAISE EXCEPTION 'undo_actions_first';END IF;
 IF EXISTS(SELECT FROM public.hand_players WHERE hand_id=p_hand AND jsonb_array_length(coalesce(hole_cards,'[]'::jsonb))>0)
 THEN RAISE EXCEPTION 'revealed_cards_require_review'; END IF;
 result:=public.update_community_cards(p_hand,p_new,a);
 IF result->>'status' IS DISTINCT FROM 'success' THEN RAISE EXCEPTION 'board_denied';END IF;
 receipt:=jsonb_build_object('request',p_request,'hand',p_hand,'old',p_old,'board',p_new,'revision',p_revision);
 INSERT INTO floor_private.variance_board_receipts(actor,request,intent,receipt) VALUES(a,p_request,intent,receipt);
 INSERT INTO public.audit_logs(club_id,actor_id,action,entity_type,entity_id,payload)
 VALUES((ctx->>'club_id')::uuid,a,'tracker_board_correction','tournament_hand',p_hand,receipt);
 RETURN receipt;
END $body$;
REVOKE ALL ON FUNCTION public.variance_board(uuid,uuid,uuid,bigint,uuid,uuid,bigint,jsonb,jsonb) FROM public,anon,service_role;
GRANT EXECUTE ON FUNCTION public.variance_board(uuid,uuid,uuid,bigint,uuid,uuid,bigint,jsonb,jsonb) TO authenticated;
COMMIT;
