-- Preserve ACL and revision checks. A stale report revision cannot succeed by retrying the same request.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_correct_support_day(uuid,date,integer,uuid,text)'::regprocedure)
     IS DISTINCT FROM '4daed9a6e9e2c62691f47c6b0b1e07851f0f751f89915e364fd221d695bb6de8'
 THEN RAISE EXCEPTION 'Support correction definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_correct_support_day(p_club uuid,p_day date,p_expected integer,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); prior public.assistant_owner_support_days; result jsonb;
 zone_name text; lo timestamptz; hi timestamptz;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_day IS NULL OR NOT isfinite(p_day) OR p_expected IS NULL OR p_expected<1 OR p_request IS NULL
 OR p_reason IS NULL OR p_reason NOT IN ('late_event','reconciliation','source_fix') THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||(p_day-date '2000-01-01')::text,0));
 SELECT * INTO prior FROM public.assistant_owner_support_days WHERE club_id=p_club AND correction_request=p_request;
 IF FOUND THEN
   IF prior.business_day<>p_day OR prior.revision-1<>p_expected OR prior.corrected_by<>actor OR prior.correction_reason<>p_reason
   THEN RAISE invalid_parameter_value; END IF;
   RETURN prior.report;
 END IF;
 SELECT * INTO STRICT prior FROM public.assistant_owner_support_days WHERE club_id=p_club AND business_day=p_day
 ORDER BY revision DESC LIMIT 1;
 IF prior.revision<>p_expected THEN RAISE SQLSTATE 'PT409' USING MESSAGE='Support report changed. Read the current revision.'; END IF;
 -- Use the original interval even after the club changes its timezone.
 zone_name:=prior.report->>'timezone';
 lo:=(prior.report->>'start')::timestamptz;
 hi:=(prior.report->>'endExclusive')::timestamptz;
 IF zone_name IS NULL OR lo IS NULL OR hi IS NULL OR hi<=lo THEN RAISE invalid_parameter_value; END IF;
 -- Same base measures as assistant_build_day. Snapshot triggers add enabled domains.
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
 SELECT jsonb_build_object('revision',p_expected+1,'day',p_day,'timezone',zone_name,'start',lo,'endExclusive',hi,
 'generatedAt',statement_timestamp(),'opened',coalesce(cardinality(opened),0),
 'closed',coalesce(cardinality(closed),0),'waiting',coalesce(cardinality(waiting),0),
 'assigned',coalesce(cardinality(assigned),0),'backlog',coalesce(cardinality(waiting),0)+coalesce(cardinality(assigned),0),
 'oldestWaitingSeconds',floor(extract(epoch FROM hi-oldest)),'uncertainStaff',coalesce(cardinality(ids),0),
 'sources',jsonb_build_object('opened',coalesce(opened,'{}'),'closed',coalesce(closed,'{}'),
 'assigned',coalesce(assigned,'{}'),'waiting',coalesce(waiting,'{}'),'uncertainStaff',coalesce(ids,'{}')))
 INTO result FROM totals CROSS JOIN uncertain;
 INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report,corrected_by,correction_request,correction_reason)
 VALUES(p_club,p_day,p_expected+1,result||jsonb_build_object('correctionReason',p_reason),actor,p_request,p_reason)
 RETURNING report INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.assistant_correction_receipt(p_club uuid,p_day date,p_expected integer,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $receipt$
DECLARE actor uuid:=auth.uid();
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 -- Read an existing receipt only, even if the original request never committed.
 RETURN (SELECT r.report FROM public.assistant_owner_support_days r
    WHERE r.club_id=p_club AND r.business_day=p_day AND r.correction_request=p_request
      AND r.revision-1=p_expected AND r.corrected_by=actor AND r.correction_reason=p_reason);
END $receipt$;
REVOKE ALL ON FUNCTION public.assistant_correction_receipt(uuid,date,integer,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_correction_receipt(uuid,date,integer,uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
