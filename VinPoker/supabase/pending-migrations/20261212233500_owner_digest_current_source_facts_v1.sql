-- CRITICAL / HOLD. Forward source composition for the current guarded writers.
-- Reuses the exact read-only facts body from 20261207160000 (LF SHA256 fb435b2efbe93a1ae16506cce21a08c13028a32c29bd22753fbc4057a096fcbf).
-- The old migration stays immutable: its pre-112/pre-manual-bank and pre-304 writer pins
-- intentionally reject the current catalog. This candidate pins the full current
-- definition AND owner/ACL/config/posture; it does not reinstall any financial writer.
-- Cash definition was reconciled exactly to the original13580 core plus112 receipt/
-- actor and355 declared-bank patches.304 retains paid_at/subtotal and records the
-- cancellation clock; its inventory/COGS changes do not change this net-revenue grain.
-- This step installs no schedule, publisher, notification, external call or client grant.
-- The unchanged publication1900 guard must still pass before installing the producer.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE expected jsonb; actual jsonb; target oid;
BEGIN
 IF current_user<>'postgres' OR to_regprocedure('private.owner_digest_source_facts_v3(uuid,date,text)') IS NOT NULL THEN
  RAISE EXCEPTION 'digest_current_facts_actor_or_collision';END IF;
 FOR expected IN SELECT value FROM jsonb_array_elements($profiles$[{"signature":"public.cashier_create_app_registration_v1(uuid,uuid)","definitionLfMd5":"39980168a154cbbb2f4e603bbb47c8a3","owner":"postgres","acl":"{postgres=X/postgres,service_role=X/postgres}","config":["search_path=public, pg_temp"],"securityDefiner":true,"volatility":"v"},{"signature":"public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)","definitionLfMd5":"8b046658652f7b578f15817a6914a480","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres}","config":["search_path=public, pg_temp"],"securityDefiner":true,"volatility":"v"},{"signature":"public.fnb_cancel_order(uuid,text)","definitionLfMd5":"4938151ac3defa49bba60c13f83f9504","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=\"\""],"securityDefiner":true,"volatility":"v"}]$profiles$::jsonb) LOOP
  target:=to_regprocedure(expected->>'signature');
  SELECT jsonb_build_object('signature',expected->>'signature','definitionLfMd5',md5(replace(pg_get_functiondef(p.oid),chr(13),'')),
   'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'config',p.proconfig,'securityDefiner',p.prosecdef,'volatility',p.provolatile)
   INTO actual FROM pg_proc p WHERE p.oid=target;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'digest_current_facts_writer_profile_drift: %',expected->>'signature';END IF;
 END LOOP;
END $guard$;

CREATE FUNCTION private.owner_digest_source_facts_v3(p_club_id uuid,p_business_date date,p_timezone text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $function$
DECLARE v_start timestamptz; v_end timestamptz; v_as_of timestamptz:=statement_timestamp(); v_result jsonb;
BEGIN
  IF p_club_id IS NULL OR p_business_date IS NULL OR NOT isfinite(p_business_date)
    OR p_business_date<'0001-01-01'::date OR p_business_date>'9998-12-31'::date
    OR p_timezone IS NULL OR length(p_timezone)>100
    OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN
    RAISE EXCEPTION 'digest_facts_invalid_request';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id=p_club_id) THEN
    RAISE EXCEPTION 'digest_facts_club_not_found';
  END IF;
  v_start:=(p_business_date+time '06:00') AT TIME ZONE p_timezone;
  v_end:=((p_business_date+1)+time '06:00') AT TIME ZONE p_timezone;
  IF v_start>v_as_of THEN RAISE EXCEPTION 'digest_facts_day_not_started'; END IF;

  -- STABLE: one caller statement snapshot across every source. Window facts and
  -- current-as-of obligations have different, explicit grains. No current-price fallback.
  WITH cohort AS (
    SELECT id FROM public.tournaments WHERE club_id=p_club_id AND deleted_at IS NULL
      AND start_time>=v_start AND start_time<v_end
  ), missing_start AS (
    SELECT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.club_id=p_club_id
      AND t.deleted_at IS NULL AND t.start_time IS NULL AND (
        EXISTS(SELECT 1 FROM public.tournament_registrations r WHERE r.tournament_id=t.id
          AND r.status='confirmed' AND r.confirmed_at>=v_start AND r.confirmed_at<v_end)
        OR EXISTS(SELECT 1 FROM public.tournament_entries e WHERE e.tournament_id=t.id
          AND e.status<>'cancelled' AND e.created_at>=v_start AND e.created_at<v_end))) AS bad
  ), registrations AS (
    SELECT r.* FROM public.tournament_registrations r JOIN cohort c ON c.id=r.tournament_id
      WHERE r.status='confirmed'
  ), reg_quality AS (
    SELECT EXISTS(SELECT 1 FROM registrations WHERE club_id IS NOT NULL AND club_id<>p_club_id) AS bad_club,
      (SELECT bad FROM missing_start) AS bad_start
  ), checked_price AS (
    SELECT r.*, CASE WHEN jsonb_typeof(r.price_snapshot)='object'
      AND r.price_snapshot ?& ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']
      AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['buy_in','rake','service_fee','platform_fee','total_pay']) k
        WHERE CASE WHEN jsonb_typeof(r.price_snapshot->k)='number'
          THEN (r.price_snapshot->>k)::numeric<0 OR (r.price_snapshot->>k)::numeric>9007199254740991
            OR trunc((r.price_snapshot->>k)::numeric)<>(r.price_snapshot->>k)::numeric ELSE true END)
      THEN (r.price_snapshot->>'buy_in')::numeric=r.buy_in
        AND (r.price_snapshot->>'total_pay')::numeric=r.total_pay
        AND (r.price_snapshot->>'buy_in')::numeric+(r.price_snapshot->>'rake')::numeric
          +(r.price_snapshot->>'service_fee')::numeric+(r.price_snapshot->>'platform_fee')::numeric=r.total_pay
      ELSE false END AS price_ok
    FROM registrations r
  ), registration_metrics AS (
    SELECT count(DISTINCT player_id)::numeric AS registrations,
      coalesce(sum(CASE WHEN price_ok THEN (price_snapshot->>'rake')::numeric END),0) AS rake,
      coalesce(sum(CASE WHEN price_ok THEN (price_snapshot->>'service_fee')::numeric END),0) AS service_fee,
      count(*) FILTER(WHERE NOT price_ok)>0 AS bad_price FROM checked_price
  ), entry_integrity AS (
    SELECT EXISTS(SELECT 1 FROM public.tournament_entries e JOIN cohort c ON c.id=e.tournament_id
      LEFT JOIN public.tournament_registrations r ON r.id=e.registration_id
      WHERE e.status<>'cancelled' AND (r.id IS NULL OR r.player_id<>e.player_id
        OR r.tournament_id<>e.tournament_id OR (r.club_id IS NOT NULL AND r.club_id<>p_club_id)
        OR (r.status<>'confirmed' AND (e.checked_in_at IS NOT NULL OR e.seated_at IS NOT NULL
          OR e.status IN ('seated','busted','finished','bagged'))))) AS bad
  ), entry_metrics AS (
    SELECT count(*)::numeric AS entries,
      count(DISTINCT e.player_id) FILTER(WHERE e.checked_in_at IS NOT NULL OR e.seated_at IS NOT NULL
        OR e.status IN ('seated','busted','finished','bagged'))::numeric AS attendance,
      coalesce(bool_or(e.player_id<>r.player_id OR e.tournament_id<>r.tournament_id),false)
        OR (SELECT bad FROM entry_integrity) AS bad_link
    FROM public.tournament_entries e JOIN registrations r ON r.id=e.registration_id
      WHERE e.status<>'cancelled'
  ), worker_rows AS (
    SELECT coalesce(s.user_id::text,'staff:'||s.id::text) AS worker,
      a.check_in_time AS began,a.check_out_time AS ended,a.status
    FROM public.staff_attendance a JOIN public.staff s ON s.id=a.staff_id WHERE s.club_id=p_club_id
    UNION ALL
    SELECT coalesce(d.user_id::text,'dealer:'||d.id::text),a.check_in_time,a.check_out_time,a.status
    FROM public.dealer_attendance a JOIN public.dealers d ON d.id=a.dealer_id WHERE d.club_id=p_club_id
  ), worker_metrics AS (
    SELECT count(DISTINCT worker) FILTER(WHERE began<v_end AND began<=v_as_of
      AND coalesce(ended,v_as_of)>v_start AND status NOT IN ('cancelled','no_show','absent'))::numeric AS staff,
      coalesce(bool_or(ended<began) FILTER(WHERE began>=v_start AND began<v_end),false) AS bad_times
    FROM worker_rows
  ), fnb_events AS (
    SELECT subtotal_vnd::numeric AS amount FROM public.fnb_orders
      WHERE club_id=p_club_id AND NOT is_comp AND paid_at>=v_start AND paid_at<v_end AND paid_at<=v_as_of
    UNION ALL
    SELECT -subtotal_vnd::numeric FROM public.fnb_orders WHERE club_id=p_club_id AND NOT is_comp
      AND status='cancelled' AND paid_at IS NOT NULL AND cancelled_at>=v_start AND cancelled_at<v_end AND cancelled_at<=v_as_of
  ), fnb_metrics AS (
    SELECT coalesce(sum(amount),0) AS revenue FROM fnb_events
  ), applied_runs AS (
    SELECT r.tournament_id,count(*) AS n,max(r.itm_places) AS itm_places
    FROM public.tournament_payout_runs r JOIN public.tournaments t ON t.id=r.tournament_id
      WHERE t.club_id=p_club_id AND r.status='applied' GROUP BY r.tournament_id
  ), finishers AS (
    SELECT e.tournament_id,e.finished_place,count(*) AS n FROM public.tournament_entries e
      JOIN applied_runs a ON a.tournament_id=e.tournament_id
      WHERE e.status<>'cancelled' AND e.finished_place>0 GROUP BY e.tournament_id,e.finished_place
  ), paid_prizes AS (
    SELECT p.tournament_id,p.finished_place,sum(p.prize_amount) AS paid,
      bool_or(p.club_id<>p_club_id OR p.prize_amount<0 OR p.prize_amount<>trunc(p.prize_amount)) AS bad
    FROM public.tournament_prize_payments p JOIN public.tournaments t ON t.id=p.tournament_id
      WHERE t.club_id=p_club_id AND p.status='paid' AND p.paid_at<=v_as_of GROUP BY p.tournament_id,p.finished_place
  ), awards AS (
    SELECT a.n AS runs,a.itm_places,f.n AS finishers,p.amount,coalesce(m.paid,0) AS paid,coalesce(m.bad,false) AS bad_payment
    FROM applied_runs a JOIN finishers f ON f.tournament_id=a.tournament_id
      LEFT JOIN public.tournament_prizes p ON p.tournament_id=f.tournament_id AND p.position=f.finished_place
      LEFT JOIN paid_prizes m ON m.tournament_id=f.tournament_id AND m.finished_place=f.finished_place
      WHERE a.itm_places IS NULL OR f.finished_place<=a.itm_places
  ), payout_metrics AS (
    SELECT coalesce(sum(amount-paid),0) AS pending,
      coalesce(bool_or(runs<>1 OR finishers<>1 OR itm_places IS NULL OR amount IS NULL
        OR amount<0 OR amount<>trunc(amount) OR paid>amount OR bad_payment),false) AS bad
    FROM awards
  ), payroll_rows AS (
    SELECT p.id,p.status,
      (SELECT coalesce(sum(d.net_pay_vnd),0) FROM public.dealer_payroll d WHERE d.period_id=p.id AND coalesce(d.status,'')<>'excluded') AS provisional_net,
      EXISTS(SELECT 1 FROM public.dealer_payroll d WHERE d.period_id=p.id AND coalesce(d.status,'')<>'excluded'
        AND (d.club_id<>p_club_id OR d.net_pay_vnd IS NULL OR d.net_pay_vnd<0)) AS bad_net,
      m.status AS pay_status,m.paid_at,m.reconciled_at,m.prepared_at,m.total_net_vnd,m.club_id AS payment_club
    FROM public.payroll_periods p LEFT JOIN LATERAL (
      SELECT * FROM public.payment_records m WHERE m.period_id=p.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1
    )m ON true WHERE p.club_id=p_club_id
  ), payroll_effective AS (
    SELECT *,CASE WHEN reconciled_at IS NOT NULL OR pay_status='reconciled' THEN 'reconciled'
      WHEN paid_at IS NOT NULL OR pay_status='paid' THEN 'paid'
      WHEN prepared_at IS NOT NULL OR pay_status IN ('prepared','payment_prepared') THEN 'payment_prepared'
      ELSE lower(coalesce(status,'')) END AS effective_status FROM payroll_rows
  ), payroll_metrics AS (
    SELECT coalesce(sum(CASE WHEN effective_status='payment_prepared' AND prepared_at IS NOT NULL
      THEN total_net_vnd ELSE provisional_net END),0) AS pending,
      coalesce(bool_or(bad_net OR (payment_club IS NOT NULL AND payment_club<>p_club_id)
        OR (effective_status='payment_prepared' AND prepared_at IS NOT NULL AND (total_net_vnd IS NULL OR total_net_vnd<0))),false) AS bad
    FROM payroll_effective WHERE effective_status IN ('submitted','approved','locked','payment_prepared')
  ), raw_metrics(key,value,reasons) AS (
    SELECT 'registrations',r.registrations,array_remove(ARRAY[CASE WHEN q.bad_start THEN 'MISSING_TOURNAMENT_START' END,CASE WHEN q.bad_club THEN 'REGISTRATION_CLUB_MISMATCH' END],NULL) FROM registration_metrics r CROSS JOIN reg_quality q
    UNION ALL SELECT 'attendance',e.attendance,array_remove(ARRAY[CASE WHEN q.bad_start THEN 'MISSING_TOURNAMENT_START' END,CASE WHEN q.bad_club OR e.bad_link THEN 'ENTRY_SOURCE_MISMATCH' END],NULL) FROM entry_metrics e CROSS JOIN reg_quality q
    UNION ALL SELECT 'entries',e.entries,array_remove(ARRAY[CASE WHEN q.bad_start THEN 'MISSING_TOURNAMENT_START' END,CASE WHEN q.bad_club OR e.bad_link THEN 'ENTRY_SOURCE_MISMATCH' END],NULL) FROM entry_metrics e CROSS JOIN reg_quality q
    UNION ALL SELECT 'staff',w.staff,array_remove(ARRAY[CASE WHEN w.bad_times THEN 'INVALID_ATTENDANCE_INTERVAL' END],NULL) FROM worker_metrics w
    UNION ALL SELECT 'rake_retained_vnd',r.rake,array_remove(ARRAY[CASE WHEN q.bad_start THEN 'MISSING_TOURNAMENT_START' END,CASE WHEN q.bad_club THEN 'REGISTRATION_CLUB_MISMATCH' END,CASE WHEN r.bad_price THEN 'UNVERIFIED_REGISTRATION_PRICE' END],NULL) FROM registration_metrics r CROSS JOIN reg_quality q
    UNION ALL SELECT 'service_fee_vnd',r.service_fee,array_remove(ARRAY[CASE WHEN q.bad_start THEN 'MISSING_TOURNAMENT_START' END,CASE WHEN q.bad_club THEN 'REGISTRATION_CLUB_MISMATCH' END,CASE WHEN r.bad_price THEN 'UNVERIFIED_REGISTRATION_PRICE' END],NULL) FROM registration_metrics r CROSS JOIN reg_quality q
    UNION ALL SELECT 'fnb_net_revenue_vnd',f.revenue,ARRAY[]::text[] FROM fnb_metrics f
    UNION ALL SELECT 'pending_liabilities_vnd',p.pending,array_remove(ARRAY[CASE WHEN p.bad THEN 'PAYOUT_SOURCE_INCONSISTENT' END],NULL) FROM payout_metrics p
    UNION ALL SELECT 'payroll_provisional_vnd',p.pending,array_remove(ARRAY[CASE WHEN p.bad THEN 'PAYROLL_SOURCE_INCONSISTENT' END],NULL) FROM payroll_metrics p
  ), checked_metrics AS (
    SELECT key,value,reasons||CASE WHEN value IS NULL OR value<>trunc(value) OR abs(value)>9007199254740991
      OR (key<>'fnb_net_revenue_vnd' AND value<0) THEN ARRAY['INVALID_METRIC_AMOUNT'] ELSE ARRAY[]::text[] END AS codes FROM raw_metrics
  )
  SELECT jsonb_build_object('version','owner-digest-source-facts-v3','clubId',p_club_id,'businessDate',p_business_date,
    'effectiveTimezone',p_timezone,'windowStartUtc',v_start,'windowEndUtc',v_end,'sourceAsOf',v_as_of,
    'moneyState','PROVISIONAL','freshnessState',CASE WHEN bool_or(cardinality(codes)>0) OR v_end>v_as_of THEN 'PARTIAL' ELSE 'FRESH' END,
    'metrics',jsonb_object_agg(key,jsonb_build_object('value',CASE WHEN cardinality(codes)=0 THEN value ELSE NULL END,
      'state',CASE WHEN cardinality(codes)=0 THEN 'AVAILABLE' ELSE 'UNAVAILABLE' END,'reasonCodes',to_jsonb(codes))))
    INTO v_result FROM checked_metrics;
  RETURN v_result;
END $function$;

REVOKE ALL ON FUNCTION private.owner_digest_source_facts_v3(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;

DO $post$
DECLARE p pg_proc%ROWTYPE;
BEGIN
 SELECT * INTO STRICT p FROM pg_proc WHERE oid='private.owner_digest_source_facts_v3(uuid,date,text)'::regprocedure;
 IF md5(replace(pg_get_functiondef(p.oid),chr(13),''))<>'383c9fc4bc2146570e530cfb488a6f1a'
  OR pg_get_userbyid(p.proowner)<>'postgres' OR p.prosecdef OR p.provolatile<>'s'
  OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[]
  OR EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE a.grantee<>p.proowner OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable) THEN
  RAISE EXCEPTION 'digest_current_facts_postcondition';END IF;
END $post$;
COMMIT;
