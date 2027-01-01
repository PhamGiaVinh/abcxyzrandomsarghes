-- CLI-generated candidate, TEST composition only; not promoted or production-approved.
-- Forward calendar adapter for the verified canonical304 financial source already
-- present on FP/current65. Migration264 retains its original predecessor guard.
-- V1 definition/body/authority match canonical304 (body72b2f8e7..., def2836fc44...).
-- No source report replacement, booked-money rewrite, payroll recalculation or backfill.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $parent$
DECLARE p pg_catalog.pg_proc%ROWTYPE;
BEGIN
 SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.get_club_finance_summary(timestamptz,timestamptz,uuid)');
 IF current_user<>'postgres' OR p.oid IS NULL
 OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),'')) IS DISTINCT FROM '2836fc44cbc74dcdbd47bffeaca387bd'
 OR pg_catalog.pg_get_userbyid(p.proowner)<>'postgres' OR NOT p.prosecdef OR p.provolatile<>'s'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public']::text[]
 OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 OR pg_catalog.to_regprocedure('floor_private.fnb_cancel_cogs_reversal_v1(uuid,bigint,timestamp with time zone)') IS NULL
 THEN RAISE EXCEPTION 'finance_calendar_current_source_parent_drift'; END IF;
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261208102125')
 OR pg_catalog.to_regprocedure('public.get_club_finance_summary_v2(date,date,uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'finance_calendar_current_source_namespace_drift'; END IF;
END $parent$;

-- Same date contract as canonical264. Security-invoker retains V1's owner /
-- accountant / super-admin scope, and passes every result field through unchanged.
CREATE FUNCTION public.get_club_finance_summary_v2(p_from_date date,p_to_date date,p_club_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path='' SET timezone='Asia/Ho_Chi_Minh' AS $$
DECLARE start_at timestamptz;end_at timestamptz;result jsonb;
BEGIN
 IF p_from_date IS NULL OR p_to_date IS NULL OR NOT isfinite(p_from_date) OR NOT isfinite(p_to_date)
 OR p_from_date>p_to_date OR p_from_date<date '0001-01-01'
 THEN RAISE EXCEPTION 'finance_report_invalid_dates' USING ERRCODE='22023';END IF;
 start_at := p_from_date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh';
 end_at := (p_to_date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh';
 result := public.get_club_finance_summary(start_at,end_at-interval '1 microsecond',p_club_id);
 IF jsonb_typeof(result) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'finance_report_invalid_source';
 END IF;
 RETURN result || jsonb_build_object('fromDate',p_from_date,'toDate',p_to_date,'clubId',p_club_id,
  'periodFrom',start_at,'periodTo',end_at,'periodEndExclusive',true,'timeZone','Asia/Ho_Chi_Minh');
END $$;
REVOKE ALL ON FUNCTION public.get_club_finance_summary_v2(date,date,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_club_finance_summary_v2(date,date,uuid) TO authenticated;
COMMIT;
