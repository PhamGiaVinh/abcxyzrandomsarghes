-- Rollback: revoke the revision RPCs. Preserve all versions and delivery evidence.
BEGIN;
-- The scheduled claim already uses ON CONFLICT DO NOTHING. Never send a second
-- automatic digest after a correction, even for an ambiguous first delivery.
CREATE UNIQUE INDEX assistant_one_owner_delivery_per_day
 ON public.assistant_owner_deliveries(club_id,business_day);

ALTER TABLE public.assistant_owner_support_days
 ADD COLUMN corrected_by uuid,
 ADD COLUMN correction_request uuid,
 ADD COLUMN correction_reason text,
 ADD CONSTRAINT assistant_correction_metadata CHECK (
 (corrected_by IS NULL AND correction_request IS NULL AND correction_reason IS NULL)
 OR (revision>1 AND corrected_by IS NOT NULL AND correction_request IS NOT NULL
 AND correction_reason IS NOT NULL AND correction_reason IN ('late_event','reconciliation','source_fix'))),
 ADD UNIQUE (club_id,correction_request);

CREATE FUNCTION public.assistant_support_version(p_club uuid,p_day date,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT report FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=p_day AND revision=p_revision);
END $$;

CREATE FUNCTION public.assistant_correct_support_day(p_club uuid,p_day date,p_expected integer,p_request uuid,p_reason text)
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
 IF prior.revision<>p_expected THEN RAISE serialization_failure; END IF;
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
REVOKE ALL ON FUNCTION public.assistant_support_version(uuid,date,integer),
 public.assistant_correct_support_day(uuid,date,integer,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_support_version(uuid,date,integer),
 public.assistant_correct_support_day(uuid,date,integer,uuid,text) TO authenticated;
COMMIT;
