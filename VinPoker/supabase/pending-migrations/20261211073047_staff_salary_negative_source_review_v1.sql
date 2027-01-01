-- Pending read contract only. Never changes a run, source, request or payment.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $parents$
DECLARE r record;p pg_catalog.pg_proc%ROWTYPE;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'staff_salary_review_installer_forbidden';END IF;
 FOR r IN SELECT * FROM (VALUES
  ('public.get_staff_salary_adjustments_v1(uuid,integer,integer)','60f7e0e7e6a10977fdf13adbba0d5e2b','s','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('floor_private.staff_salary_source_v1(uuid,integer,integer,jsonb)','306fd2bb26e1ab32b1f7bee179fe3e8d','v','{postgres=X/postgres}'),
  ('floor_private.staff_salary_adjustment_operator_v1(uuid,uuid)','badefe5b66006b4c13027fd0b1bbd42c','s','{postgres=X/postgres}')
 )AS pins(signature,definition,volatility,acl)
 LOOP
  SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure(r.signature);
  IF p.oid IS NULL OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),'')) IS DISTINCT FROM r.definition
   OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef OR p.prokind<>'f' OR p.provolatile::text<>r.volatility
   OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[] OR p.proacl::text IS DISTINCT FROM r.acl
   OR (SELECT count(*)FROM pg_catalog.pg_proc q WHERE q.pronamespace=p.pronamespace AND q.proname=p.proname)<>1
  THEN RAISE EXCEPTION 'staff_salary_review_parent_drift:%',r.signature;END IF;
 END LOOP;
END $parents$;

CREATE OR REPLACE FUNCTION public.get_staff_salary_adjustments_v1(p_club_id uuid,p_year integer,p_month integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $requests_read$
DECLARE base record;frozen jsonb;completed integer;rate bigint;standard_days integer;bhxh bigint;tax bigint;
 current_gross bigint;current_net bigint;children_net bigint;children_gross bigint;delta bigint;gross_delta bigint;
 reviews jsonb:='[]'::jsonb;requests jsonb;
BEGIN
 IF NOT floor_private.staff_salary_adjustment_operator_v1(auth.uid(),p_club_id) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 IF p_year NOT BETWEEN 1 AND 9998 OR p_month NOT BETWEEN 1 AND 12 OR p_year IS NULL OR p_month IS NULL THEN
  RAISE EXCEPTION 'staff_salary_review_invalid_period' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'base_run_id',q.base_run_id,'staff_id',q.staff_id,'amount_vnd',q.amount_vnd,'gross_delta_vnd',q.gross_delta_vnd,'state',q.state,
  'source_fingerprint',q.source_fingerprint,'child_run_id',q.child_run_id,'created_at',q.created_at,'approved_at',q.approved_at,'approved_by',q.approved_by)
  ORDER BY q.created_at,q.id),'[]'::jsonb) INTO requests FROM floor_private.staff_salary_adjustment_requests_v1 q
 WHERE q.club_id=p_club_id AND q.period_year=p_year AND q.period_month=p_month;
 FOR base IN
  SELECT r.*,proof.snapshot FROM public.staff_salary_runs r JOIN floor_private.staff_salary_sources_v1 proof ON proof.run_id=r.id
  JOIN public.staff s ON s.id=r.staff_id AND s.club_id=r.club_id AND s.deleted_at IS NULL AND s.employment_type='full_time'
  WHERE r.club_id=p_club_id AND r.period_year=p_year AND r.period_month=p_month
   AND r.employment_type='full_time' AND r.adjusts_id IS NULL AND r.status IN('locked','paid') ORDER BY r.id
 LOOP
  frozen:=base.snapshot;
  IF frozen->>'version' IS DISTINCT FROM '1' OR frozen->>'staff_id' IS DISTINCT FROM base.staff_id::text
   OR frozen->>'club_id' IS DISTINCT FROM base.club_id::text OR frozen->>'period_year' IS DISTINCT FROM p_year::text
   OR frozen->>'period_month' IS DISTINCT FROM p_month::text THEN
   RAISE EXCEPTION 'staff_salary_review_source_unverified' USING ERRCODE='22023';END IF;
  rate:=(frozen->>'monthly_salary_vnd')::bigint;standard_days:=(frozen->>'standard_shifts_per_month')::integer;
  bhxh:=(frozen->>'manual_bhxh_vnd')::bigint;tax:=(frozen->>'manual_tax_vnd')::bigint;
  IF rate IS NULL OR rate<0 OR standard_days IS NULL OR standard_days<=0 OR bhxh IS NULL OR tax IS NULL THEN
   RAISE EXCEPTION 'staff_salary_review_source_unverified' USING ERRCODE='22023';END IF;
  -- Same v1 completed-day / frozen-policy formula as the pinned source producer.
  -- Keep all reads in this STABLE snapshot; do not call the VOLATILE refresh/producer.
  SELECT count(DISTINCT a.shift_date) INTO completed FROM public.staff_attendance a
  WHERE a.staff_id=base.staff_id AND a.shift_date>=make_date(p_year,p_month,1)
   AND a.shift_date<(make_date(p_year,p_month,1)+interval'1 month')::date
   AND a.status='checked_out' AND a.check_in_time IS NOT NULL AND a.check_out_time IS NOT NULL
   AND a.check_out_time>=a.check_in_time AND a.check_out_time<=now();
  current_gross:=floor(rate::numeric*least(completed,standard_days)/standard_days)::bigint;
  current_net:=greatest(0,current_gross-bhxh-tax);
  SELECT coalesce(sum(r.net_vnd),0),coalesce(sum(r.gross_vnd),0) INTO children_net,children_gross
  FROM public.staff_salary_runs r WHERE r.adjusts_id=base.id AND r.status IN('locked','paid');
  delta:=current_net-base.net_vnd-children_net;gross_delta:=current_gross-base.gross_vnd-children_gross;
  IF delta<0 OR gross_delta<0 THEN
   reviews:=reviews||jsonb_build_array(jsonb_build_object('base_run_id',base.id,'staff_id',base.staff_id,'status','needs_review',
    'recorded_net_vnd',base.net_vnd+children_net,'source_net_vnd',current_net,'delta_vnd',delta,'gross_delta_vnd',gross_delta));
  END IF;
 END LOOP;
 RETURN jsonb_build_object('club_id',p_club_id,'period_year',p_year,'period_month',p_month,
  'review_contract_version',1,'requests',requests,'reviews',reviews);
END $requests_read$;
COMMIT;
