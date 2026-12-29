-- Rollback: drop assistant_capture_categories on assistant_owner_support_days,
-- drop assistant_snapshot_categories() and assistant_queue_counts(jsonb),
-- then rename assistant_queue_before_complaints to assistant_queue_counts.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_categories() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 tickets jsonb:=(NEW.report#>'{sources,waiting}')||(NEW.report#>'{sources,assigned}');
 evidence jsonb; matched bigint;
BEGIN
 NEW.report:=NEW.report-'openCategories';
 IF hi IS NULL OR public.assistant_queue_counts(NEW.report) IS NULL THEN RETURN NEW; END IF;
 SELECT count(*),coalesce(jsonb_object_agg(c.id,CASE WHEN k.id IS NOT NULL
   THEN jsonb_build_object('kind',k.category,'event',k.id::text) END),'{}'::jsonb)
 INTO matched,evidence
 FROM jsonb_array_elements_text(tickets) t(ticket)
 JOIN public.assistant_support_cases c ON c.id=t.ticket::uuid AND c.club_id=NEW.club_id
 LEFT JOIN LATERAL (
   SELECT * FROM public.assistant_case_categories WHERE assistant_case_categories.ticket=c.id AND recorded_at<hi
   ORDER BY recorded_at DESC,id DESC LIMIT 1
 ) k ON true
 LEFT JOIN public.assistant_case_events e ON e.id=k.assignment AND e.case_id=c.id
   AND e.actor=k.actor AND e.action='take' AND e.happened_at BETWEEN c.opened_at AND k.recorded_at
 WHERE c.opened_at<hi AND (c.closed_at IS NULL OR c.closed_at>=hi)
 AND (k.id IS NULL OR e.id IS NOT NULL);
 IF matched=jsonb_array_length(tickets) THEN
   NEW.report:=NEW.report||jsonb_build_object('openCategories',evidence);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_categories() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_categories BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_categories();

ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_complaints;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_complaints(r);
 evidence jsonb:=r->'openCategories'; waiting jsonb:=r#>'{sources,waiting}';
 tickets jsonb:=waiting||(r#>'{sources,assigned}');
 total bigint; unknown_count bigint; classified bigint; complaints bigint; pending bigint;
BEGIN
 IF q IS NULL OR jsonb_typeof(evidence) IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 SELECT count(*),count(*) FILTER(WHERE v='null'::jsonb),
 count(DISTINCT v->>'event') FILTER(WHERE v->>'kind' IN ('support','complaint')
   AND jsonb_typeof(v->'event')='string' AND v->>'event' ~ '^[1-9][0-9]*$'),
 count(*) FILTER(WHERE v->>'kind'='complaint'),
 count(*) FILTER(WHERE v->>'kind'='complaint' AND waiting ? k)
 INTO total,unknown_count,classified,complaints,pending FROM jsonb_each(evidence) x(k,v);
 IF total<>jsonb_array_length(tickets) OR total<>unknown_count+classified
 OR EXISTS(SELECT FROM jsonb_array_elements_text(tickets) x(id) WHERE NOT (evidence ? id))
 THEN RETURN q; END IF;
 RETURN q||jsonb_build_object('complaints',complaints,'unclassified',unknown_count,'waitingComplaints',pending);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
