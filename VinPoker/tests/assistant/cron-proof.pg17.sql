\set ON_ERROR_STOP on
-- Local-only verification. Neither worker is called manually by this check.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 snap jsonb; due date; zone text; first_start timestamptz; first_end timestamptz;
BEGIN
 IF current_database()<>'vp_ai_00' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int/10000<>17
 OR current_setting('cron.use_background_workers')<>'on'
 OR EXISTS(SELECT FROM pg_extension WHERE extname='pg_net')
 OR (SELECT count(*) FROM public.clubs WHERE name IN ('AI TEST A','AI TEST B'))<>2
 THEN RAISE EXCEPTION 'disposable PG17 fixture required'; END IF;
 IF (SELECT count(*) FROM cron.job)<>2 OR
 (SELECT count(DISTINCT jobname) FROM cron.job WHERE active AND username='postgres'
   AND database=current_database() AND schedule='*/5 * * * *'
   AND jobname IN ('assistant-owner-support-daily','assistant-arrival-draft-expiry'))<>2
 THEN RAISE EXCEPTION 'unexpected job configuration'; END IF;
 IF EXISTS (
   WITH runs AS (
     SELECT j.jobname, d.status, d.start_time, d.end_time, d.command=j.command AS expected,
       date_trunc('minute',d.start_time) - lag(date_trunc('minute',d.start_time))
         OVER (PARTITION BY j.jobid ORDER BY d.runid) AS gap
     FROM cron.job j LEFT JOIN cron.job_run_details d ON d.jobid=j.jobid
      AND d.username=j.username AND d.database=j.database
   )
   SELECT jobname FROM runs GROUP BY jobname
   HAVING count(*)<3 OR NOT bool_and((status='succeeded' AND expected
     AND end_time>=start_time AND extract(minute FROM start_time)::int%5=0
     AND (gap IS NULL OR gap=interval '5 minutes')) IS TRUE)
 ) THEN RAISE EXCEPTION 'missing, failed or off-cadence runs'; END IF;
 SELECT d.start_time,d.end_time INTO STRICT first_start,first_end
 FROM cron.job_run_details d JOIN cron.job j USING(jobid)
 WHERE jobname='assistant-owner-support-daily' ORDER BY runid LIMIT 1;
 IF EXISTS(SELECT FROM public.assistant_daily_failures)
 OR (SELECT count(*) FROM public.assistant_owner_support_days)<>1
 THEN RAISE EXCEPTION 'unexpected failure or snapshot count'; END IF;
 SELECT report,business_day,report->>'timezone' INTO STRICT snap,due,zone
 FROM public.assistant_owner_support_days WHERE club_id=a AND revision=1;
 IF due IS DISTINCT FROM (first_start AT TIME ZONE zone)::date-1
 OR zone IS DISTINCT FROM (SELECT timezone FROM public.club_settings WHERE club_id=a)
 OR (first_start AT TIME ZONE zone)::time<time '07:00'
 OR (snap->>'start')::timestamptz IS DISTINCT FROM ((due+time '06:00') AT TIME ZONE zone)
 OR (snap->>'endExclusive')::timestamptz IS DISTINCT FROM ((due+1+time '06:00') AT TIME ZONE zone)
 OR ((snap#>>'{registrations,seatCheck,asOf}')::timestamptz BETWEEN first_start AND first_end) IS NOT TRUE
 OR snap#>'{registrations,seatCheck,states}' IS DISTINCT FROM '{}'::jsonb
 OR snap#>'{serviceUsage,orders}' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'unexpected snapshot window or source'; END IF;
 IF (SELECT count(*) FROM public.assistant_arrivals)<>1
 OR NOT EXISTS(SELECT FROM public.assistant_arrivals WHERE request_id=1 AND confirmed_at IS NOT NULL)
 THEN RAISE EXCEPTION 'draft expiry affected confirmed pickup or missed draft'; END IF;
 IF (SELECT count(*) FROM public.assistant_owner_deliveries)<>1 OR NOT EXISTS (
   SELECT FROM public.assistant_owner_deliveries d JOIN public.assistant_links l ON l.id=d.binding
   WHERE d.club_id=a AND d.business_day=due AND d.revision=1 AND d.bot=222
   AND l.club_id=a AND l.chat=81 AND d.state='accepted' AND d.message_id=42
   AND d.claimed_at>=first_end AND d.finished_at>=d.claimed_at
   AND extract(minute FROM d.claimed_at)::int%5=1
 ) THEN RAISE EXCEPTION 'wrong scheduled receipt'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_owner_support(a,due); RAISE EXCEPTION 'other owner read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_claim(a,222) IS NOT NULL THEN RAISE EXCEPTION 'duplicate delivery'; END IF;
END $$;
ROLLBACK;
SELECT jobname,runid,status,start_time,end_time FROM cron.job_run_details JOIN cron.job USING(jobid) ORDER BY runid;
SELECT 'PASS scheduled snapshot, isolated owner receipt, three consecutive runs and confirmed pickup retention';
