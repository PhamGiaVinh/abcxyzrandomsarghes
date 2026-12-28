-- Rollback: restore assistant_run_daily from 108 and retain snapshots.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_run_daily() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; completed integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('assistant_run_daily',0)) THEN RETURN 0; END IF;
 FOR item IN
  SELECT c.id,candidate.due FROM public.assistant_daily_optins o
  JOIN public.clubs c ON c.id=o.club_id AND c.owner_id=o.owner_id AND c.status='approved'
  JOIN public.club_settings s ON s.club_id=c.id
  JOIN pg_catalog.pg_timezone_names z ON z.name=btrim(to_jsonb(s)->>'timezone')
  CROSS JOIN LATERAL (SELECT statement_timestamp() AT TIME ZONE z.name AS local_time) stamp
  CROSS JOIN LATERAL (
    SELECT local_time::date-1-days_back AS due,last_failure.attempted_at
    FROM generate_series(0,CASE WHEN isfinite(o.enabled_at)
      THEN local_time::date-(o.enabled_at AT TIME ZONE z.name)::date END) AS offsets(days_back)
    LEFT JOIN LATERAL (
      SELECT f.attempted_at FROM public.assistant_daily_failures f
      WHERE f.club_id=c.id AND f.business_day=local_time::date-1-days_back
        AND f.attempted_at>=o.enabled_at ORDER BY f.attempted_at DESC LIMIT 1
    ) last_failure ON true
    -- Keep same-day activation. Recover only eligible mornings or a failed first run.
    WHERE (days_back=0 OR last_failure.attempted_at IS NOT NULL OR
      (((local_time::date-days_back)+time '07:00') AT TIME ZONE z.name)>=o.enabled_at)
    AND NOT EXISTS(SELECT FROM public.assistant_owner_support_days d
      WHERE d.club_id=c.id AND d.business_day=local_time::date-1-days_back)
    ORDER BY last_failure.attempted_at NULLS FIRST,days_back LIMIT 1
  ) candidate
  WHERE local_time::time>=time '07:00' AND o.enabled_at<=statement_timestamp()
  ORDER BY candidate.attempted_at NULLS FIRST,candidate.due DESC,o.enabled_at,c.id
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
