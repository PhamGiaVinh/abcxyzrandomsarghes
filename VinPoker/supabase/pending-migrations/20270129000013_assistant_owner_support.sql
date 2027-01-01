-- Rollback: revoke RPC access and retain snapshots. Independent of financial digest schemas.
BEGIN;
CREATE TABLE public.assistant_owner_support_days(
 club_id uuid NOT NULL REFERENCES public.clubs(id), business_day date NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), report jsonb NOT NULL,
 PRIMARY KEY(club_id,business_day,revision)
);
ALTER TABLE public.assistant_owner_support_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_owner_support_days FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_case_day ON public.assistant_support_cases(club_id,opened_at);
CREATE INDEX assistant_assignment_day ON public.assistant_case_events(case_id,happened_at DESC,id DESC);

CREATE FUNCTION public.assistant_owner_support(p_club uuid,p_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE zone_name text; lo timestamptz; hi timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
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
REVOKE ALL ON FUNCTION public.assistant_owner_support(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_support(uuid,date) TO authenticated;
COMMIT;
