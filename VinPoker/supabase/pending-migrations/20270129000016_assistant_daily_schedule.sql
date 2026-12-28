-- Rollback: unschedule first, revoke schedule RPC and retain daily history.
BEGIN;
CREATE TABLE public.assistant_daily_optins(
 club_id uuid PRIMARY KEY REFERENCES public.clubs(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL, enabled_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_daily_optins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_daily_optins FROM PUBLIC,anon,authenticated,service_role;

-- Same snapshot contract as 000013, behind a private builder shared by owner and cron.
CREATE FUNCTION public.assistant_build_day(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone_name text; lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_day IS NULL OR NOT isfinite(p_day) THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||(p_day-date '2000-01-01')::text,0));
 SELECT report INTO result FROM public.assistant_owner_support_days WHERE club_id=p_club AND business_day=p_day
 ORDER BY revision DESC LIMIT 1;
 IF FOUND THEN RETURN result; END IF;
 SELECT z.name INTO zone_name FROM public.club_settings s JOIN pg_catalog.pg_timezone_names z
 ON z.name=btrim(to_jsonb(s)->>'timezone') WHERE s.club_id=p_club;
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
REVOKE ALL ON FUNCTION public.assistant_build_day(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_ensure_support_day(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN public.assistant_build_day(p_club,p_day);
END $$;

CREATE FUNCTION public.assistant_clear_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM public.assistant_daily_optins WHERE club_id=OLD.id;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_clear_schedule() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_schedule_transfer AFTER UPDATE OF owner_id ON public.clubs
FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id) EXECUTE FUNCTION public.assistant_clear_schedule();

CREATE FUNCTION public.assistant_daily_schedule(p_club uuid,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_enabled THEN
  IF NOT EXISTS(SELECT FROM public.club_settings s JOIN pg_catalog.pg_timezone_names z
    ON z.name=btrim(to_jsonb(s)->>'timezone') WHERE s.club_id=p_club)
  THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO public.assistant_daily_optins(club_id,owner_id) VALUES(p_club,auth.uid())
  ON CONFLICT(club_id) DO NOTHING;
 ELSIF NOT p_enabled THEN
  DELETE FROM public.assistant_daily_optins WHERE club_id=p_club;
 END IF;
 RETURN EXISTS(SELECT FROM public.assistant_daily_optins WHERE club_id=p_club AND owner_id=auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.assistant_daily_schedule(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_daily_schedule(uuid,boolean) TO authenticated;

CREATE FUNCTION public.assistant_run_daily() RETURNS integer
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
  WHERE local_time::time>=time '07:00' AND NOT EXISTS(
    SELECT FROM public.assistant_owner_support_days d WHERE d.club_id=c.id AND d.business_day=local_time::date-1)
  ORDER BY o.enabled_at,c.id LIMIT 10 FOR SHARE OF c,o,s SKIP LOCKED
 LOOP
  PERFORM public.assistant_build_day(item.id,item.due);
  completed:=completed+1;
 END LOOP;
 RETURN completed;
END $$;
REVOKE ALL ON FUNCTION public.assistant_run_daily() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
