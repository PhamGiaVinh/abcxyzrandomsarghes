-- Read-only history for one print point. Keep the immutable original even after
-- more than 50 reprints, without changing the existing history API or records.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres'
 OR md5(replace(pg_get_functiondef('floor_private.fnb_print_actor_v1(uuid,uuid)'::regprocedure),chr(13),''))<>'f9549391200290819443c8bfc4e0bc30'
 OR md5(replace(pg_get_functiondef('floor_private.fnb_print_job_receipt_v1(uuid)'::regprocedure),chr(13),''))<>'a51c2abf8e1a66b451c5bb1cf8af9910'
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='fnb_list_print_jobs_for_point_v1')
 THEN RAISE EXCEPTION 'fnb_print_point_history_dependency_or_namespace_drift';END IF;
END $guard$;
CREATE FUNCTION public.fnb_list_print_jobs_for_point_v1(p_club_id uuid,p_order_id uuid,p_point text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE jobs jsonb;root_id uuid;
BEGIN
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 IF p_point IS NULL OR p_point<>btrim(p_point) OR length(p_point)NOT BETWEEN 1 AND 64
 OR NOT EXISTS(SELECT 1 FROM public.fnb_orders WHERE id=p_order_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'fnb_print_order_scope_invalid' USING ERRCODE='22023';END IF;
 SELECT id INTO root_id FROM floor_private.fnb_print_jobs_v1
 WHERE club_id=p_club_id AND order_id=p_order_id AND point=p_point AND original_job_id IS NULL;
 WITH recent AS(
  SELECT id,created_at FROM floor_private.fnb_print_jobs_v1
  WHERE club_id=p_club_id AND order_id=p_order_id AND point=p_point AND original_job_id IS NOT NULL
  ORDER BY created_at DESC,id LIMIT 49
 ), selected AS(
  SELECT id,created_at FROM recent UNION ALL
  SELECT id,created_at FROM floor_private.fnb_print_jobs_v1 WHERE id=root_id
 )
 SELECT coalesce(jsonb_agg(floor_private.fnb_print_job_receipt_v1(id)ORDER BY created_at DESC,id),'[]'::jsonb)INTO jobs FROM selected;
 RETURN jsonb_build_object('ok',true,'jobs',jobs);
END $fn$;
REVOKE ALL ON FUNCTION public.fnb_list_print_jobs_for_point_v1(uuid,uuid,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_list_print_jobs_for_point_v1(uuid,uuid,text,uuid)TO authenticated;
COMMIT;
