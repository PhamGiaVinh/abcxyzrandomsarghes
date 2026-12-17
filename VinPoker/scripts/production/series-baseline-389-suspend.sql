-- CRITICAL release control: owner-approved production scope required.
-- Block new issuance; preserve exact read/cancel and immutable facts.
BEGIN;
SET LOCAL search_path='';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('series-forecast-389-release-control',0));
DO $control389$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'series389_requires_postgres_executor'; END IF;
 IF (SELECT md5(jsonb_build_object('definition',replace(pg_get_functiondef(p.oid),chr(13),''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)::text)FROM pg_proc p WHERE p.oid=to_regprocedure('public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)')) NOT IN('61f09bf9e6606b917e95312ade2a3f2c','491f60df7283608f5e28749d02e3a80c') OR (SELECT md5(jsonb_build_object('definition',replace(pg_get_functiondef(p.oid),chr(13),''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)::text)FROM pg_proc p WHERE p.oid=to_regprocedure('public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)')) IS NULL THEN
  RAISE EXCEPTION 'series389_control_entry_drift'; END IF;
 IF (SELECT md5(jsonb_build_object('definition',replace(pg_get_functiondef(p.oid),chr(13),''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)::text)FROM pg_proc p WHERE p.oid=to_regprocedure('floor_private.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)')) IS DISTINCT FROM '8e8b4e4943930d322987d25d94553c9d' THEN RAISE EXCEPTION 'series389_control_dependency_drift'; END IF;
 IF (SELECT md5(jsonb_build_object('definition',replace(pg_get_functiondef(p.oid),chr(13),''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)::text)FROM pg_proc p WHERE p.oid=to_regprocedure('public.get_series_forecast_baseline_v1(uuid,uuid)')) IS DISTINCT FROM '8f53103bc15cb6c7b0bd25d4c051f79f' THEN RAISE EXCEPTION 'series389_control_dependency_drift'; END IF;
END;
$control389$;
CREATE OR REPLACE FUNCTION public.resolve_series_forecast_issue_v1(p_club_id uuid, p_request_id uuid, p_snapshot jsonb, p_baseline jsonb, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_action='issue' THEN RAISE EXCEPTION 'series_forecast_issuance_suspended' USING ERRCODE='55000'; END IF;
 IF p_action IS NULL OR p_action NOT IN('issue','read','cancel') THEN
  RAISE EXCEPTION 'series_forecast_invalid_action' USING ERRCODE='22023'; END IF;
 RETURN floor_private.resolve_series_forecast_issue_v1(p_club_id,p_request_id,p_snapshot,p_baseline,p_action);
END;
$function$;
DO $post389$
BEGIN IF (SELECT md5(jsonb_build_object('definition',replace(pg_get_functiondef(p.oid),chr(13),''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)::text)FROM pg_proc p WHERE p.oid=to_regprocedure('public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)')) IS DISTINCT FROM '491f60df7283608f5e28749d02e3a80c' THEN RAISE EXCEPTION 'series389_control_postcheck_failed'; END IF; END;
$post389$;
COMMIT;
