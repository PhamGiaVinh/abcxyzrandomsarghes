-- CLI scaffold 20261207142601; pending order after 35000 (04:00 valid timestamp).
-- Read-only staff view of real quote/deposit facts, never synthetic registrations.
-- WIP / no production approval. Recovery: revoke this reader and restore prior UI;
-- retain every quote, acceptance, registration and financial fact.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('public.cashier_intent_worklist_v2(uuid,uuid,text,text,integer,integer)') IS NOT NULL
 OR to_regprocedure('public.cashier_route_app_registration_v2(uuid,uuid,boolean)') IS NULL
 OR md5(replace(pg_get_functiondef('private.v04_intent_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'34ceb645885914eb1130de5687b474c4' THEN
 RAISE EXCEPTION 'v04_intent_worklist_parent_or_namespace_drift';END IF;
END $parent$;
CREATE FUNCTION public.cashier_intent_worklist_v2(p_club_id uuid,p_tournament_id uuid,
 p_query text DEFAULT '',p_bucket text DEFAULT 'active',p_page integer DEFAULT 0,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();q text:=btrim(coalesce(p_query,''));result jsonb;
BEGIN
 IF actor IS NULL OR NOT public.is_club_cashier(actor,p_club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=p_tournament_id AND t.club_id=p_club_id) THEN
  RETURN jsonb_build_object('ok',false,'error','tournament_not_in_club');END IF;
 IF p_page IS NULL OR p_page<0 OR p_page>10000 OR p_limit IS NULL OR p_limit<1 OR p_limit>100
 OR length(q)>120 OR p_bucket IS NULL OR p_bucket NOT IN('active','committed','cancelled','all') THEN
  RETURN jsonb_build_object('ok',false,'error','invalid_pagination_or_query');END IF;
 WITH scoped AS MATERIALIZED(
  SELECT i.id,i.player_id,i.reference_code,i.status,i.created_at,
   coalesce(m.full_name,p.display_name,'Người chơi') AS player_name,m.member_card_id,coalesce(m.phone,p.phone) AS phone
  FROM private.v04_intents_v1 i
  LEFT JOIN public.profiles p ON p.user_id=i.player_id
  LEFT JOIN LATERAL(SELECT cm.full_name,cm.member_card_id,cm.phone FROM public.club_members cm
   WHERE cm.club_id=p_club_id AND cm.player_user_id=i.player_id
   ORDER BY cm.updated_at DESC,cm.id LIMIT 1)m ON true
  WHERE i.club_id=p_club_id AND i.tournament_id=p_tournament_id
 ),searched AS MATERIALIZED(
  SELECT * FROM scoped WHERE q='' OR id::text=q OR player_id::text=q
   OR reference_code ILIKE '%'||q||'%' OR player_name ILIKE '%'||q||'%'
   OR member_card_id ILIKE '%'||q||'%' OR phone ILIKE '%'||q||'%'
 ),page_rows AS(
  SELECT * FROM searched WHERE p_bucket='all' OR status=p_bucket
   OR(p_bucket='active' AND status IN('open','funding','needs_review'))
  ORDER BY created_at DESC,id DESC LIMIT p_limit OFFSET p_page*p_limit
 )
 SELECT jsonb_build_object('ok',true,'workflow','v04_intent_worklist_v2',
  'club_id',p_club_id,'tournament_id',p_tournament_id,'updated_at',now(),
  'enabled',public.cashier_tour_active_v1(p_club_id) AND coalesce((SELECT s.enabled FROM private.v04_settings_v1 s WHERE s.club_id=p_club_id),false),
  'page',p_page,'limit',p_limit,
  'counts',(SELECT jsonb_build_object('active',count(*) FILTER(WHERE status IN('open','funding','needs_review')),
   'committed',count(*) FILTER(WHERE status='committed'),'cancelled',count(*) FILTER(WHERE status='cancelled'),'total',count(*)) FROM searched),
  'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('player_name',player_name,'member_card_id',member_card_id,
   'phone',phone,'created_at',created_at,'receipt',private.v04_intent_receipt_v1(id)) ORDER BY created_at DESC,id DESC) FROM page_rows),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.cashier_intent_worklist_v2(uuid,uuid,text,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_intent_worklist_v2(uuid,uuid,text,text,integer,integer) TO authenticated;
COMMENT ON FUNCTION public.cashier_intent_worklist_v2(uuid,uuid,text,text,integer,integer) IS 'Current club cashier only; quote/deposit reader, no registration or payment writes. Disabled gates preserve visibility of existing liabilities.';
COMMIT;
