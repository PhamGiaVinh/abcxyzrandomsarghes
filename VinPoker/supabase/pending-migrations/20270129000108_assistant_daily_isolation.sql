-- Rollback: restore assistant_run_daily from 16 using CREATE OR REPLACE.
-- Retain the private failure history. No change to schedule or delivery grants.
BEGIN;
CREATE TABLE public.assistant_daily_failures (
 club_id uuid NOT NULL, business_day date NOT NULL,
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 error_code text NOT NULL CHECK(error_code ~ '^[0-9A-Z]{5}$')
);
CREATE INDEX assistant_daily_failure_latest ON public.assistant_daily_failures
 (club_id,business_day,attempted_at DESC);
ALTER TABLE public.assistant_daily_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_daily_failures FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_run_daily() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; completed integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('assistant_run_daily',0)) THEN RETURN 0; END IF;
 FOR item IN
  SELECT c.id,local_time::date-1 AS due FROM public.assistant_daily_optins o
  JOIN public.clubs c ON c.id=o.club_id AND c.owner_id=o.owner_id AND c.status='approved'
  JOIN public.club_settings s ON s.club_id=c.id
  JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(s)->>'timezone')
  CROSS JOIN LATERAL (SELECT statement_timestamp() AT TIME ZONE z.name AS local_time) stamp
  LEFT JOIN LATERAL (
    SELECT f.attempted_at FROM public.assistant_daily_failures f
    WHERE f.club_id=c.id AND f.business_day=local_time::date-1 ORDER BY f.attempted_at DESC LIMIT 1
  ) last_failure ON true
  WHERE local_time::time>=time '07:00' AND NOT EXISTS(
    SELECT FROM public.assistant_owner_support_days d WHERE d.club_id=c.id AND d.business_day=local_time::date-1)
  ORDER BY last_failure.attempted_at NULLS FIRST,o.enabled_at,c.id
  LIMIT 10 FOR SHARE OF c,o,s SKIP LOCKED
 LOOP
  BEGIN
   -- Same key as the manual builder. Avoid spending the batch timeout behind a manual read.
   IF NOT pg_try_advisory_xact_lock(hashtextextended(item.id::text||':'||(item.due-date '2000-01-01')::text,0))
   THEN RAISE lock_not_available; END IF;
   PERFORM public.assistant_build_day(item.id,item.due);
   completed:=completed+1;
  EXCEPTION
   WHEN transaction_rollback THEN RAISE;
   WHEN OTHERS THEN
    -- PL/pgSQL OTHERS excludes query cancellation and assertion failure.
    -- The subtransaction has rolled back all effects for this club.
    INSERT INTO public.assistant_daily_failures(club_id,business_day,error_code)
    VALUES(item.id,item.due,SQLSTATE);
  END;
 END LOOP;
 RETURN completed;
END $$;
REVOKE ALL ON FUNCTION public.assistant_run_daily() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
