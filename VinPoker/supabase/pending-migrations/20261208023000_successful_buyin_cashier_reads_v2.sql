-- WIP V04 cashier read integration; remaining reports/refunds/Edge/UI unqualified.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))<>'39848a6c5466b391af322869bebeee05' THEN RAISE EXCEPTION 'v04_worklist_paid_helper_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)'::regprocedure),chr(13),''))<>'177b8926583317e1a33348954cc27089' THEN RAISE EXCEPTION 'v04_worklist_legacy_parent_drift';END IF;
 IF md5(replace(pg_get_functiondef('public.cashier_lookup_tour_v1(uuid,uuid,text)'::regprocedure),chr(13),''))<>'b2468f326e42ea26116a5a372dba7521' THEN RAISE EXCEPTION 'v04_worklist_legacy_parent_drift';END IF;
END $parent$;

CREATE OR REPLACE FUNCTION public.cashier_tour_worklist_v1(p_club_id uuid, p_tournament_id uuid, p_query text DEFAULT ''::text, p_bucket text DEFAULT 'counter'::text, p_page integer DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_result jsonb; v_query text:=btrim(coalesce(p_query,''));
BEGIN
  IF v_actor IS NULL OR NOT public.is_club_cashier(v_actor,p_club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=p_tournament_id AND t.club_id=p_club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','tournament_not_in_club'); END IF;
  IF p_page IS NULL OR p_page<0 OR p_page>10000 OR p_limit IS NULL OR p_limit<1 OR p_limit>100
    OR length(v_query)>120 OR p_bucket IS NULL
    OR p_bucket NOT IN ('counter','waiting_seat','completed','needs_review','all') THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_pagination_or_query'); END IF;
  WITH scoped AS MATERIALIZED (
    SELECT r.id,r.player_id,r.tournament_id,r.status,r.reference_code,r.total_pay,r.committed_at,
      r.cashier_seating_error,
      coalesce(m.full_name,p.display_name,'Người chơi') AS player_name,
      coalesce(m.phone,p.phone) AS phone,m.member_card_id,
      coalesce(pay.received,0) AS received,
      (r.club_id IS DISTINCT FROM p_club_id OR r.price_snapshot IS NULL
        OR (r.status='confirmed' AND pay.received IS NULL)) AS legacy_detail_missing,
      receipt.receipt_code,receipt.table_number,receipt.seat_number,
      CASE WHEN r.status='confirmed' AND receipt.receipt_code IS NULL THEN 'needs_review'
        WHEN r.status='confirmed' THEN 'completed'
        WHEN r.cashier_seating_error IS NOT NULL THEN 'needs_review'
        WHEN coalesce(pay.received,0)>=r.total_pay THEN 'waiting_seat'
        ELSE 'counter' END AS bucket
    FROM public.tournament_registrations r
    LEFT JOIN LATERAL (SELECT cm.full_name,cm.phone,cm.member_card_id
      FROM public.club_members cm WHERE cm.club_id=p_club_id AND cm.player_user_id=r.player_id
      ORDER BY cm.updated_at DESC,cm.id LIMIT 1) m ON true
    LEFT JOIN public.profiles p ON p.user_id=r.player_id
    LEFT JOIN LATERAL (SELECT CASE WHEN EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
        OR EXISTS(SELECT 1 FROM public.cashier_buyin_movements bm WHERE bm.registration_id=r.id
          AND bm.purpose='buyin' AND bm.direction='in')
        THEN private.v04_registration_paid_v1(r.id) ELSE NULL END AS received) pay ON true
    LEFT JOIN LATERAL (SELECT s.receipt_code,s.table_number,s.seat_number
      FROM public.seat_draw_receipts s WHERE s.registration_id=r.id AND s.status IN ('issued','printed')
      ORDER BY s.issued_at DESC,s.id DESC LIMIT 1) receipt ON true
    WHERE r.tournament_id=p_tournament_id
      AND r.status IN ('pending','confirmed')
  ), searched AS MATERIALIZED (
    SELECT * FROM scoped WHERE v_query=''
      OR id::text=v_query OR player_id::text=v_query OR reference_code ILIKE '%'||v_query||'%'
      OR receipt_code ILIKE '%'||v_query||'%'
      OR member_card_id ILIKE '%'||v_query||'%'
      OR player_name ILIKE '%'||v_query||'%'
      OR phone ILIKE '%'||v_query||'%'
  ), page_rows AS (
    SELECT * FROM searched WHERE p_bucket='all' OR bucket=p_bucket
    ORDER BY CASE bucket WHEN 'counter' THEN 0 WHEN 'needs_review' THEN 1
      WHEN 'waiting_seat' THEN 2 ELSE 3 END,
      committed_at DESC,id DESC LIMIT p_limit OFFSET p_page*p_limit
  )
  SELECT jsonb_build_object('ok',true,'enabled',public.cashier_tour_active_v1(p_club_id),
    'updated_at',now(),'page',p_page,'limit',p_limit,
    'counts',(SELECT jsonb_build_object('counter',count(*) FILTER (WHERE bucket='counter'),
      'waiting_seat',count(*) FILTER (WHERE bucket='waiting_seat'),
      'needs_review',count(*) FILTER (WHERE bucket='needs_review'),
      'completed',count(*) FILTER (WHERE bucket='completed'),'total',count(*)) FROM searched),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(page_rows)) FROM page_rows),'[]'::jsonb))
    INTO v_result;
  RETURN v_result;
END $function$
;

CREATE OR REPLACE FUNCTION public.cashier_lookup_tour_v1(p_club_id uuid, p_serving_tournament_id uuid, p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=auth.uid(); v_query text:=btrim(coalesce(p_query,'')); v_rows jsonb;
BEGIN
  IF v_actor IS NULL OR NOT public.is_club_cashier(v_actor,p_club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  IF length(v_query)<3 OR length(v_query)>120 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_query'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tournaments t
    WHERE t.id=p_serving_tournament_id AND t.club_id=p_club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','tournament_not_in_club'); END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO v_rows FROM (
    SELECT r.id AS registration_id,r.tournament_id,t.name AS tournament_name,
      r.reference_code,r.status,coalesce(cm.full_name,p.display_name,'Người chơi') AS player_name,
      r.total_pay,pay.received,greatest(r.total_pay-pay.received,0) AS remaining
    FROM public.tournament_registrations r
    JOIN public.tournaments t ON t.id=r.tournament_id AND t.club_id=p_club_id
    LEFT JOIN public.profiles p ON p.user_id=r.player_id
    CROSS JOIN LATERAL (SELECT private.v04_registration_paid_v1(r.id) AS received) pay
    LEFT JOIN LATERAL (SELECT full_name,phone,member_card_id FROM public.club_members m
      WHERE m.club_id=p_club_id AND m.player_user_id=r.player_id
      ORDER BY m.updated_at DESC,m.id LIMIT 1) cm ON true
    WHERE r.tournament_id<>p_serving_tournament_id
      AND r.status IN ('pending','confirmed')
      AND (r.id::text=v_query OR r.player_id::text=v_query OR r.reference_code ILIKE '%'||v_query||'%'
        OR cm.member_card_id ILIKE '%'||v_query||'%'
        OR cm.full_name ILIKE '%'||v_query||'%'
        OR cm.phone ILIKE '%'||v_query||'%'
        OR p.display_name ILIKE '%'||v_query||'%' OR p.phone ILIKE '%'||v_query||'%'
        OR EXISTS(SELECT 1 FROM public.seat_draw_receipts sr
          WHERE sr.registration_id=r.id AND sr.receipt_code ILIKE '%'||v_query||'%'))
    ORDER BY r.committed_at DESC,r.id DESC LIMIT 10
  ) x;
  RETURN jsonb_build_object('ok',true,'rows',v_rows);
END $function$
;
COMMIT;
