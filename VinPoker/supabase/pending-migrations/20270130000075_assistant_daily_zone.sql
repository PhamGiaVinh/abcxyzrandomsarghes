-- Reuse the exact timezone validated by the locked scheduler query. No cron registration.
BEGIN;
CREATE FUNCTION public.assistant_build_day_scoped(p_club uuid,p_day date,p_zone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE zone_name text; lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_day IS NULL OR NOT isfinite(p_day) THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||(p_day-date '2000-01-01')::text,0));
 SELECT report INTO result FROM public.assistant_owner_support_days WHERE club_id=p_club AND business_day=p_day
 ORDER BY revision DESC LIMIT 1;
 IF FOUND THEN RETURN result; END IF;
 IF p_zone IS NULL THEN
 SELECT z.name INTO zone_name FROM public.club_settings s JOIN pg_catalog.pg_timezone_names z
 ON z.name=btrim(to_jsonb(s)->>'timezone') WHERE s.club_id=p_club;
 ELSE
   -- The scheduler validated this name against pg_timezone_names and holds the settings row.
   SELECT p_zone INTO zone_name FROM public.club_settings s
   WHERE s.club_id=p_club AND btrim(to_jsonb(s)->>'timezone')=p_zone;
 END IF;
 IF zone_name IS NULL OR statement_timestamp()<((p_day+1)+time '07:00') AT TIME ZONE zone_name
 THEN RAISE invalid_parameter_value; END IF;
 lo:=(p_day+time '06:00') AT TIME ZONE zone_name;
 hi:=((p_day+1)+time '06:00') AT TIME ZONE zone_name;
 WITH cases AS (
 SELECT c.id,c.opened_at,coalesce(last_event.action='take',false) AS taken,
 coalesce(last_event.happened_at,c.opened_at) AS waiting_since,
 (c.closed_at IS NULL OR c.closed_at>=hi) AS pending
 FROM public.assistant_support_cases c LEFT JOIN LATERAL (
 SELECT e.action,e.happened_at FROM public.assistant_case_events e
 WHERE e.case_id=c.id AND e.happened_at<hi AND e.action IN ('take','return')
 ORDER BY e.happened_at DESC,e.id DESC LIMIT 1
 ) last_event ON true WHERE c.club_id=p_club AND c.opened_at<hi
 AND (c.closed_at IS NULL OR c.closed_at>=lo)
 ), totals AS (
 SELECT array_agg(id ORDER BY id) FILTER(WHERE opened_at>=lo) AS opened,
 array_agg(id ORDER BY id) FILTER(WHERE NOT pending) AS closed,
 array_agg(id ORDER BY id) FILTER(WHERE pending AND taken) AS assigned,
 array_agg(id ORDER BY waiting_since,id) FILTER(WHERE pending AND NOT taken) AS waiting,
 min(waiting_since) FILTER(WHERE pending AND NOT taken) AS oldest FROM cases
 ), uncertain AS (
 SELECT array_agg(o.request_id ORDER BY o.request_id) AS ids FROM public.assistant_staff_outbox o
 JOIN public.assistant_support_cases c ON c.id=o.case_id WHERE c.club_id=p_club
 AND o.queued_at>=lo AND o.queued_at<hi AND o.claimed_at<hi
 AND (o.state='unknown' OR o.finished_at IS NULL OR o.finished_at>=hi)
 )
 SELECT jsonb_build_object('revision',1,'day',p_day,'timezone',zone_name,'start',lo,'endExclusive',hi,
 'generatedAt',statement_timestamp(),'opened',coalesce(cardinality(opened),0),
 'closed',coalesce(cardinality(closed),0),'waiting',coalesce(cardinality(waiting),0),
 'assigned',coalesce(cardinality(assigned),0),'backlog',coalesce(cardinality(waiting),0)+coalesce(cardinality(assigned),0),
 'oldestWaitingSeconds',floor(extract(epoch FROM hi-oldest)),'uncertainStaff',coalesce(cardinality(ids),0),
 'sources',jsonb_build_object('opened',coalesce(opened,'{}'),'closed',coalesce(closed,'{}'),
 'assigned',coalesce(assigned,'{}'),'waiting',coalesce(waiting,'{}'),'uncertainStaff',coalesce(ids,'{}')))
 INTO result FROM totals CROSS JOIN uncertain;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,report) VALUES(p_club,p_day,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_build_day_scoped(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_build_day(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN public.assistant_build_day_scoped(p_club,p_day,NULL);
END $$;
REVOKE ALL ON FUNCTION public.assistant_build_day(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_run_daily() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; completed integer:=0;
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtextextended('assistant_run_daily',0)) THEN RETURN 0; END IF;
 FOR item IN
  SELECT c.id,candidate.due,z.name AS validated_zone FROM public.assistant_daily_optins o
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
   PERFORM public.assistant_build_day_scoped(item.id,item.due,item.validated_zone);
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
