-- Freeze all known AI work alongside the existing staff ticket sets. No backfill.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_club_backlog() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; cases jsonb;
BEGIN
 NEW.report:=NEW.report-'aiBacklog';
 IF lo IS NULL OR hi IS NULL OR hi<=lo OR NEW.report->'sources' IS NULL THEN RETURN NEW; END IF;
 -- Match assistant_inbox, using a half-open business day and only outcomes known at cutoff.
 SELECT coalesce(jsonb_object_agg(i.case_id,jsonb_build_object(
   'source',r.event_key,'carried',r.queued_at<lo,
   'status',CASE WHEN (r.state IN ('unknown','suppressed') AND r.finished_at<hi)
     OR f.value=1 THEN 'review' ELSE 'open' END)), '{}') INTO cases
 FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
 LEFT JOIN public.assistant_feedback_events f ON f.event_key=i.event_key
   AND f.kind='resolution' AND f.received_at<hi
 WHERE r.club_id=NEW.club_id AND r.queued_at<hi
   AND NOT EXISTS(SELECT FROM public.assistant_support_cases s
     WHERE s.offer_key=i.event_key AND s.club_id=NEW.club_id AND s.opened_at<hi)
   AND NOT EXISTS(SELECT FROM public.assistant_verified_cases v
     WHERE v.event_key=i.event_key AND f.value=1 AND r.state='accepted'
       AND r.finished_at BETWEEN r.queued_at AND f.received_at);
 NEW.report:=NEW.report||jsonb_build_object('aiBacklog',cases);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_club_backlog() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_z_club_backlog BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_club_backlog();

ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_club_backlog;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_club_backlog(r); counts jsonb;
BEGIN
 IF q IS NULL OR jsonb_typeof(r->'aiBacklog') IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 SELECT jsonb_build_object('aiOpen',count(*) FILTER(WHERE value->>'status'='open'),
    'aiReview',count(*) FILTER(WHERE value->>'status'='review')) INTO counts
 FROM jsonb_each(r->'aiBacklog')
 HAVING count(*)=count(DISTINCT value->>'source')
    AND count(*)=count(*) FILTER(WHERE value->>'status' IN ('open','review')
      AND jsonb_typeof(value->'carried')='boolean');
 RETURN q||coalesce(counts,'{}');
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
