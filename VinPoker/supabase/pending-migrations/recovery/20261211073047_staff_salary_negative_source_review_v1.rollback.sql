-- Revert the FT review consumer before applying this read-contract rollback.
BEGIN;
DO $guard$ DECLARE p pg_catalog.pg_proc%ROWTYPE;BEGIN
 SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.get_staff_salary_adjustments_v1(uuid,integer,integer)');
 IF current_user<>'postgres' OR p.oid IS NULL OR md5(replace(p.prosrc,chr(13),'')) IS DISTINCT FROM 'e8f13c1bed47490e6a9d87ebc6920450'
  OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef OR p.prokind<>'f' OR p.provolatile<>'s'
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
  OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
  OR (SELECT count(*)FROM pg_catalog.pg_proc q WHERE q.pronamespace=p.pronamespace AND q.proname=p.proname)<>1
 THEN RAISE EXCEPTION 'staff_salary_review_recovery_drift';END IF;END $guard$;
CREATE OR REPLACE FUNCTION public.get_staff_salary_adjustments_v1(p_club_id uuid,p_year integer,p_month integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $requests_read$
BEGIN
 IF NOT floor_private.staff_salary_adjustment_operator_v1(auth.uid(),p_club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('club_id',p_club_id,'period_year',p_year,'period_month',p_month,'requests',coalesce((
  SELECT jsonb_agg(jsonb_build_object('id',q.id,'base_run_id',q.base_run_id,'staff_id',q.staff_id,'amount_vnd',q.amount_vnd,'gross_delta_vnd',q.gross_delta_vnd,'state',q.state,
   'source_fingerprint',q.source_fingerprint,'child_run_id',q.child_run_id,'created_at',q.created_at,'approved_at',q.approved_at,'approved_by',q.approved_by)
   ORDER BY q.created_at,q.id) FROM floor_private.staff_salary_adjustment_requests_v1 q
   WHERE q.club_id=p_club_id AND q.period_year=p_year AND q.period_month=p_month),'[]'::jsonb));
END $requests_read$;
COMMIT;
