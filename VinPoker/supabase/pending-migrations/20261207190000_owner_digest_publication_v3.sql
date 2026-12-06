-- CRITICAL / HOLD. Default-OFF schedule; no Cron or delivery is installed.
-- V3 JSON is canonical; the legacy table is an exactly checked projection, never a zero bridge.
BEGIN;
DO $guard$
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'digest_publish_apply_actor'; END IF;
  IF to_regclass('private.owner_digest_snapshots_v3') IS NOT NULL
    OR to_regclass('private.owner_digest_generation_runs_v3') IS NOT NULL
    OR to_regclass('private.owner_digest_settings_v3') IS NOT NULL
    OR to_regclass('private.owner_digest_outbox_v3') IS NOT NULL
    OR to_regprocedure('private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz)') IS NOT NULL
    OR to_regprocedure('public.generate_owner_daily_digest_v3(uuid,date,uuid,text)') IS NOT NULL
    OR to_regprocedure('public.get_owner_daily_digest_v3(uuid,date,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'digest_publish_catalog_collision';
  END IF;
  IF md5(replace(pg_get_functiondef('private.owner_digest_source_facts_v3(uuid,date,text)'::regprocedure),chr(13),''))<>'383c9fc4bc2146570e530cfb488a6f1a'
    OR md5(replace(pg_get_functiondef('public.get_latest_owner_daily_digest_artifact(uuid,date)'::regprocedure),chr(13),''))<>'5e1995a10c502c15b45bc39bcaa93452'
    OR md5(replace(pg_get_functiondef('public.can_read_owner_daily_digest(uuid,uuid)'::regprocedure),chr(13),''))<>'52d07d16321eb9b3d9331fc12909889d' THEN
    RAISE EXCEPTION 'digest_publish_source_authority_drift';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.owner_daily_digest_reports'::regclass
      AND attname IN ('calculation_version','service_fee_vnd') AND NOT attisdropped)
    OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.owner_daily_digest_reports'::regclass
      AND conname='owner_daily_digest_reports_fnb_net_revenue_vnd_check') THEN
    RAISE EXCEPTION 'digest_publish_projection_drift';
  END IF;
END $guard$;

CREATE FUNCTION private.owner_digest_source_facts_at_v3(p_club_id uuid,p_business_date date,p_timezone text,p_source_as_of timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $function$
DECLARE v_start timestamptz; v_end timestamptz; v_as_of timestamptz:=p_source_as_of; v_result jsonb;
BEGIN
  IF p_source_as_of IS NULL OR NOT isfinite(p_source_as_of) OR p_club_id IS NULL OR p_business_date IS NULL OR NOT isfinite(p_business_date)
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
REVOKE ALL ON FUNCTION private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;


-- Keep existing callers; the publisher passes a real server clock after lock acquisition.
CREATE OR REPLACE FUNCTION private.owner_digest_source_facts_v3(p_club_id uuid,p_business_date date,p_timezone text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
  SELECT private.owner_digest_source_facts_at_v3(p_club_id,p_business_date,p_timezone,statement_timestamp());
$$;
REVOKE ALL ON FUNCTION private.owner_digest_source_facts_v3(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.owner_daily_digest_reports
  ADD COLUMN calculation_version text CHECK(calculation_version IS NULL OR calculation_version='owner-digest-source-v3'),
  ADD COLUMN service_fee_vnd bigint CHECK(service_fee_vnd>=0),
  ALTER COLUMN registrations DROP NOT NULL,
  ALTER COLUMN attendance DROP NOT NULL,
  ALTER COLUMN entries DROP NOT NULL,
  ALTER COLUMN staff_count DROP NOT NULL,
  ALTER COLUMN rake_retained_vnd DROP NOT NULL,
  ALTER COLUMN fnb_net_revenue_vnd DROP NOT NULL,
  ALTER COLUMN pending_liabilities_vnd DROP NOT NULL,
  ALTER COLUMN payroll_provisional_vnd DROP NOT NULL,
  ADD CONSTRAINT owner_digest_legacy_values_required CHECK(
    calculation_version IS NOT DISTINCT FROM 'owner-digest-source-v3' OR (
      registrations IS NOT NULL AND attendance IS NOT NULL AND entries IS NOT NULL AND staff_count IS NOT NULL
      AND rake_retained_vnd IS NOT NULL AND fnb_net_revenue_vnd IS NOT NULL
      AND pending_liabilities_vnd IS NOT NULL AND payroll_provisional_vnd IS NOT NULL));

CREATE TABLE private.owner_digest_settings_v3(
  club_id uuid PRIMARY KEY REFERENCES public.clubs(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT false,
  effective_timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE private.owner_digest_generation_runs_v3(
  request_id uuid PRIMARY KEY,run_id uuid NOT NULL UNIQUE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  business_date date NOT NULL,mode text NOT NULL CHECK(mode IN ('manual','scheduled')),
  status text NOT NULL CHECK(status IN ('CREATED','UNCHANGED_REUSED','FAILED')),
  artifact_id uuid REFERENCES public.owner_daily_digest_reports(artifact_id) ON DELETE RESTRICT,
  error_code text,result jsonb NOT NULL,finished_at timestamptz NOT NULL,
  CHECK((status='FAILED' AND artifact_id IS NULL AND error_code IS NOT NULL)
    OR (status<>'FAILED' AND artifact_id IS NOT NULL AND error_code IS NULL))
);
CREATE TABLE private.owner_digest_snapshots_v3(
  artifact_id uuid PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  business_date date NOT NULL,revision integer NOT NULL CHECK(revision>0),
  calculation_version text NOT NULL CHECK(calculation_version='owner-digest-source-v3'),
  source_hash text NOT NULL CHECK(source_hash~'^[a-f0-9]{64}$'),
  generated_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,
  origin_request_id uuid NOT NULL,facts jsonb NOT NULL,
  UNIQUE(club_id,business_date,revision),
  UNIQUE(artifact_id,event_id),
  CONSTRAINT owner_digest_snapshot_report_fk FOREIGN KEY(artifact_id)
    REFERENCES public.owner_daily_digest_reports(artifact_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  CHECK(expires_at>generated_at),
  CHECK(facts->>'version'='owner-digest-source-facts-v3' AND facts->>'moneyState'='PROVISIONAL'
    AND (facts->>'clubId')::uuid=club_id AND (facts->>'businessDate')::date=business_date)
);
CREATE TABLE private.owner_digest_outbox_v3(
  event_id uuid PRIMARY KEY,artifact_id uuid NOT NULL,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK(event_type='owner.daily_digest.snapshot_created.v3'),
  payload jsonb NOT NULL,created_at timestamptz NOT NULL,
  FOREIGN KEY(artifact_id,event_id) REFERENCES private.owner_digest_snapshots_v3(artifact_id,event_id) ON DELETE RESTRICT
);
CREATE INDEX owner_digest_runs_v3_club_day ON private.owner_digest_generation_runs_v3(club_id,business_date,finished_at DESC);
ALTER TABLE private.owner_digest_settings_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.owner_digest_generation_runs_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.owner_digest_snapshots_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.owner_digest_outbox_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.owner_digest_settings_v3,private.owner_digest_generation_runs_v3,
  private.owner_digest_snapshots_v3,private.owner_digest_outbox_v3 FROM PUBLIC,anon,authenticated,service_role;
REVOKE UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.owner_daily_digest_reports FROM service_role;

CREATE FUNCTION private.owner_digest_settings_validate_v3() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.effective_timezone) THEN
    RAISE EXCEPTION 'digest_settings_invalid_timezone'; END IF;
  NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
CREATE TRIGGER owner_digest_settings_validate_v3 BEFORE INSERT OR UPDATE ON private.owner_digest_settings_v3
FOR EACH ROW EXECUTE FUNCTION private.owner_digest_settings_validate_v3();
CREATE FUNCTION private.owner_digest_rows_immutable_v3() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'digest_v3_history_immutable';END $$;
CREATE TRIGGER owner_digest_snapshots_immutable_v3 BEFORE UPDATE OR DELETE ON private.owner_digest_snapshots_v3
FOR EACH ROW EXECUTE FUNCTION private.owner_digest_rows_immutable_v3();
CREATE TRIGGER owner_digest_runs_immutable_v3 BEFORE UPDATE OR DELETE ON private.owner_digest_generation_runs_v3
FOR EACH ROW EXECUTE FUNCTION private.owner_digest_rows_immutable_v3();
CREATE TRIGGER owner_digest_outbox_immutable_v3 BEFORE UPDATE OR DELETE ON private.owner_digest_outbox_v3
FOR EACH ROW EXECUTE FUNCTION private.owner_digest_rows_immutable_v3();

CREATE FUNCTION private.owner_digest_projection_guard_v3() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private AS $$
DECLARE s private.owner_digest_snapshots_v3%ROWTYPE;k text;col text;m jsonb;v numeric;
BEGIN
  IF TG_OP<>'INSERT' THEN
    RAISE EXCEPTION 'digest_report_history_immutable';
  END IF;
  IF NEW.calculation_version IS NULL THEN RETURN NEW;END IF;
  SELECT * INTO s FROM private.owner_digest_snapshots_v3 WHERE artifact_id=NEW.artifact_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'digest_projection_source_missing';END IF;
  IF NEW.club_id IS DISTINCT FROM s.club_id OR NEW.business_date IS DISTINCT FROM s.business_date
    OR NEW.event_id IS DISTINCT FROM s.event_id OR NEW.generated_at IS DISTINCT FROM s.generated_at
    OR NEW.expires_at IS DISTINCT FROM s.expires_at OR NEW.content_sha256 IS DISTINCT FROM s.source_hash
    OR NEW.money_state IS DISTINCT FROM 'PROVISIONAL' OR NEW.freshness_state IS DISTINCT FROM (s.facts->>'freshnessState') THEN
    RAISE EXCEPTION 'digest_projection_header_mismatch';END IF;
  FOR k,col IN SELECT * FROM (VALUES('registrations','registrations'),('attendance','attendance'),('entries','entries'),
    ('staff','staff_count'),('rake_retained_vnd','rake_retained_vnd'),('service_fee_vnd','service_fee_vnd'),
    ('fnb_net_revenue_vnd','fnb_net_revenue_vnd'),('pending_liabilities_vnd','pending_liabilities_vnd'),
    ('payroll_provisional_vnd','payroll_provisional_vnd')) AS keys(k,col)
  LOOP
    m:=s.facts#>ARRAY['metrics',k];
    IF jsonb_typeof(m) IS DISTINCT FROM 'object' OR jsonb_typeof(m->'reasonCodes') IS DISTINCT FROM 'array'
      OR (m->>'state') IS NULL OR (m->>'state') NOT IN ('AVAILABLE','UNAVAILABLE') THEN
      RAISE EXCEPTION 'digest_projection_metric_invalid';END IF;
    IF m->>'state'='AVAILABLE' THEN
      IF jsonb_typeof(m->'value') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'digest_projection_metric_invalid';END IF;
      v:=(m->>'value')::numeric;
      IF v<>trunc(v) OR abs(v)>9007199254740991 OR (k<>'fnb_net_revenue_vnd' AND v<0)
        OR jsonb_array_length(m->'reasonCodes')<>0 THEN RAISE EXCEPTION 'digest_projection_metric_invalid';END IF;
    ELSE
      IF m->'value' IS DISTINCT FROM 'null'::jsonb OR jsonb_array_length(m->'reasonCodes')=0 THEN
        RAISE EXCEPTION 'digest_projection_metric_invalid';END IF;
    END IF;
    IF (to_jsonb(NEW)->col) IS DISTINCT FROM (m->'value') THEN RAISE EXCEPTION 'digest_projection_metric_mismatch';END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER owner_digest_projection_guard_v3 BEFORE INSERT OR UPDATE OR DELETE ON public.owner_daily_digest_reports
FOR EACH ROW EXECUTE FUNCTION private.owner_digest_projection_guard_v3();

CREATE FUNCTION public.generate_owner_daily_digest_v3(p_club_id uuid,p_business_date date,p_request_id uuid,p_mode text DEFAULT 'manual')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE cfg private.owner_digest_settings_v3%ROWTYPE;prior private.owner_digest_generation_runs_v3%ROWTYPE;
  snap private.owner_digest_snapshots_v3%ROWTYPE;f jsonb;h text;result jsonb;
  run_id uuid:=gen_random_uuid();artifact uuid;event uuid;rev integer;now_at timestamptz;
  created boolean:=false;err text;due_at timestamptz;window_end timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'digest_generate_forbidden' USING ERRCODE='42501';END IF;
  IF p_club_id IS NULL OR p_request_id IS NULL OR p_business_date IS NULL OR NOT isfinite(p_business_date)
    OR p_mode IS NULL OR p_mode NOT IN ('manual','scheduled') THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clubs WHERE id=p_club_id) THEN RETURN jsonb_build_object('ok',false,'error','club_not_found');END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner-digest-request-v3|'||p_request_id::text,0));
  SELECT * INTO prior FROM private.owner_digest_generation_runs_v3 WHERE request_id=p_request_id;
  IF FOUND THEN
    IF prior.club_id<>p_club_id OR prior.business_date<>p_business_date OR prior.mode<>p_mode THEN
      RETURN jsonb_build_object('ok',false,'error','idempotency_conflict');END IF;
    RETURN prior.result;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('owner-digest-day-v3|'||p_club_id::text||'|'||p_business_date::text,0));
  INSERT INTO private.owner_digest_settings_v3(club_id) VALUES(p_club_id) ON CONFLICT(club_id) DO NOTHING;
  SELECT * INTO cfg FROM private.owner_digest_settings_v3 WHERE club_id=p_club_id FOR SHARE;
  now_at:=clock_timestamp();
  IF p_mode='scheduled' THEN
    window_end:=((p_business_date+1)+time '06:00') AT TIME ZONE cfg.effective_timezone;
    due_at:=((p_business_date+1)+time '07:00') AT TIME ZONE cfg.effective_timezone;
    IF NOT cfg.enabled THEN RETURN jsonb_build_object('ok',false,'error','schedule_disabled');END IF;
    IF now_at<due_at OR window_end<now_at-interval '24 hours' THEN
      RETURN jsonb_build_object('ok',false,'error','not_due');END IF;
  END IF;
  BEGIN
    IF md5(replace(pg_get_functiondef('private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz)'::regprocedure),chr(13),''))
      <>'0b888752c71e54fb6e97f0e5497f6b94' THEN RAISE EXCEPTION 'digest_source_profile_drift';END IF;
    SELECT private.owner_digest_source_facts_at_v3(p_club_id,p_business_date,cfg.effective_timezone,clock_timestamp()) INTO f;
    -- Publication cannot precede the source capture, including after lock waits.
    now_at:=clock_timestamp();
    f:=f||jsonb_build_object(
      'windowStartUtc',to_char((f->>'windowStartUtc')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'windowEndUtc',to_char((f->>'windowEndUtc')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'sourceAsOf',to_char((f->>'sourceAsOf')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
    h:=encode(sha256(convert_to((f-'sourceAsOf')::text,'UTF8')),'hex');
    SELECT * INTO snap FROM private.owner_digest_snapshots_v3
      WHERE club_id=p_club_id AND business_date=p_business_date
      ORDER BY revision DESC LIMIT 1;
    -- Only reuse the current revision. A -> B -> A needs a new latest A revision.
    IF FOUND AND snap.calculation_version='owner-digest-source-v3' AND snap.source_hash=h THEN artifact:=snap.artifact_id;rev:=snap.revision;
    ELSE
      artifact:=gen_random_uuid();event:=gen_random_uuid();
      SELECT coalesce(max(revision),0)+1 INTO rev FROM private.owner_digest_snapshots_v3 WHERE club_id=p_club_id AND business_date=p_business_date;
      INSERT INTO private.owner_digest_snapshots_v3(artifact_id,event_id,club_id,business_date,revision,calculation_version,source_hash,generated_at,expires_at,origin_request_id,facts)
        VALUES(artifact,event,p_club_id,p_business_date,rev,'owner-digest-source-v3',h,now_at,now_at+interval '2 days',p_request_id,f);
      INSERT INTO public.owner_daily_digest_reports(artifact_id,event_id,club_id,business_date,generated_at,expires_at,
        freshness_state,money_state,registrations,attendance,entries,staff_count,rake_retained_vnd,service_fee_vnd,
        fnb_net_revenue_vnd,pending_liabilities_vnd,payroll_provisional_vnd,warning_codes,action_codes,content_sha256,calculation_version)
      VALUES(artifact,event,p_club_id,p_business_date,now_at,now_at+interval '2 days',f->>'freshnessState','PROVISIONAL',
        (f#>>'{metrics,registrations,value}')::integer,(f#>>'{metrics,attendance,value}')::integer,
        (f#>>'{metrics,entries,value}')::integer,(f#>>'{metrics,staff,value}')::integer,
        (f#>>'{metrics,rake_retained_vnd,value}')::bigint,(f#>>'{metrics,service_fee_vnd,value}')::bigint,
        (f#>>'{metrics,fnb_net_revenue_vnd,value}')::bigint,(f#>>'{metrics,pending_liabilities_vnd,value}')::bigint,
        (f#>>'{metrics,payroll_provisional_vnd,value}')::bigint,ARRAY['MONEY_PROVISIONAL'],ARRAY['REVIEW_DAILY_CLOSE'],h,'owner-digest-source-v3');
      INSERT INTO private.owner_digest_outbox_v3(event_id,artifact_id,club_id,event_type,payload,created_at)
        VALUES(event,artifact,p_club_id,'owner.daily_digest.snapshot_created.v3',jsonb_build_object('artifactId',artifact,'clubId',p_club_id,
          'businessDate',p_business_date,'revision',rev,'sourceHash',h,'schemaVersion',3),now_at);
      created:=true;
    END IF;
    result:=jsonb_build_object('ok',true,'status',CASE WHEN created THEN 'created' ELSE 'unchanged' END,
      'runId',run_id,'artifactId',artifact,'clubId',p_club_id,'businessDate',p_business_date,'revision',rev,'sourceHash',h);
    INSERT INTO private.owner_digest_generation_runs_v3(request_id,run_id,club_id,business_date,mode,status,artifact_id,result,finished_at)
      VALUES(p_request_id,run_id,p_club_id,p_business_date,p_mode,CASE WHEN created THEN 'CREATED' ELSE 'UNCHANGED_REUSED' END,artifact,result,clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    err:=CASE WHEN SQLERRM IN ('digest_facts_invalid_request','digest_facts_day_not_started','digest_source_profile_drift') THEN 'source_rejected' ELSE 'source_unavailable' END;
    result:=jsonb_build_object('ok',false,'status','failed','error',err,'runId',run_id);
    INSERT INTO private.owner_digest_generation_runs_v3(request_id,run_id,club_id,business_date,mode,status,error_code,result,finished_at)
      VALUES(p_request_id,run_id,p_club_id,p_business_date,p_mode,'FAILED',err,result,clock_timestamp());
  END;
  RETURN result;
END $$;

CREATE FUNCTION public.get_owner_daily_digest_v3(p_club_id uuid,p_business_date date DEFAULT NULL,p_artifact_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,private AS $$
DECLARE actor uuid:=auth.uid();allowed boolean;s private.owner_digest_snapshots_v3%ROWTYPE;
  r private.owner_digest_generation_runs_v3%ROWTYPE;artifact jsonb:=NULL;run_summary jsonb:=NULL;
BEGIN
  SELECT EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND
    (c.owner_id=actor OR public.has_role(actor,'super_admin'::public.app_role) OR public.can_read_owner_daily_digest(actor,c.id))) INTO allowed;
  IF actor IS NULL OR NOT allowed THEN RAISE EXCEPTION 'digest_read_forbidden' USING ERRCODE='42501';END IF;
  SELECT * INTO s FROM private.owner_digest_snapshots_v3 WHERE club_id=p_club_id
    AND (p_business_date IS NULL OR business_date=p_business_date) AND (p_artifact_id IS NULL OR artifact_id=p_artifact_id)
    ORDER BY business_date DESC,revision DESC LIMIT 1;
  IF FOUND THEN
    artifact:=jsonb_build_object('artifact_type','OWNER_DAILY_DIGEST','schema_version',3,'artifact_id',s.artifact_id,'club_id',s.club_id,
      'generated_at',s.generated_at,'expires_at',s.expires_at,'content_sha256',s.source_hash,'snapshot_version',s.revision,'content_payload',s.facts);
  END IF;
  SELECT * INTO r FROM private.owner_digest_generation_runs_v3 WHERE club_id=p_club_id
    AND (p_business_date IS NULL OR business_date=p_business_date) AND (p_artifact_id IS NULL OR artifact_id=p_artifact_id)
    ORDER BY business_date DESC,finished_at DESC,run_id DESC LIMIT 1;
  IF FOUND THEN run_summary:=jsonb_build_object('runId',r.run_id,'status',r.status,'errorCode',r.error_code,'finishedAt',r.finished_at,'businessDate',r.business_date);END IF;
  SELECT EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND
    (c.owner_id=actor OR public.has_role(actor,'super_admin'::public.app_role) OR public.can_read_owner_daily_digest(actor,c.id))) INTO allowed;
  IF actor IS DISTINCT FROM auth.uid() OR NOT allowed THEN RAISE EXCEPTION 'digest_read_forbidden' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('version','owner-digest-read-v3','artifact',artifact,'latestRun',run_summary);
END $$;

REVOKE ALL ON FUNCTION private.owner_digest_source_facts_at_v3(uuid,date,text,timestamptz),
  private.owner_digest_settings_validate_v3(),private.owner_digest_rows_immutable_v3(),private.owner_digest_projection_guard_v3()
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text),public.get_owner_daily_digest_v3(uuid,date,uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.generate_owner_daily_digest_v3(uuid,date,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_owner_daily_digest_v3(uuid,date,uuid) TO authenticated;
COMMIT;
