-- Disable assistant_capture_timing for rollback. Never modify prior snapshots.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_timing() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; timing jsonb;
BEGIN
 WITH cases AS (
 SELECT c.id,c.opened_at,c.closed_at,
 (NEW.report#>'{sources,opened}') ? c.id::text AS opened,
 (NEW.report#>'{sources,closed}') ? c.id::text AS closed
 FROM public.assistant_support_cases c
 WHERE c.club_id=NEW.club_id AND c.id IN (
 SELECT value::uuid FROM jsonb_array_elements_text((NEW.report#>'{sources,opened}')||(NEW.report#>'{sources,closed}')))
 AND NOT coalesce((NEW.report->'closedForRelink') ? c.id::text,false)
 ), durations AS (
 SELECT c.id,c.opened,c.closed,t.id::text AS take_id,o.request_id,
 extract(epoch FROM t.happened_at-c.opened_at) AS take_seconds,
 extract(epoch FROM o.finished_at-c.opened_at) AS reply_seconds,
 CASE WHEN c.closed AND c.closed_at>=c.opened_at THEN extract(epoch FROM c.closed_at-c.opened_at) END AS close_seconds
 FROM cases c
 LEFT JOIN LATERAL (
 SELECT e.id,e.happened_at FROM public.assistant_case_events e WHERE e.case_id=c.id AND e.action='take'
 AND e.happened_at>=c.opened_at AND e.happened_at<hi AND (NOT c.closed OR e.happened_at<=c.closed_at)
 ORDER BY e.happened_at,e.id LIMIT 1
 ) t ON c.opened
 LEFT JOIN LATERAL (
 SELECT s.request_id,s.finished_at FROM public.assistant_staff_outbox s
 WHERE s.case_id=c.id AND s.state='accepted' AND s.message_id>0 AND s.queued_at>=c.opened_at
 AND s.finished_at>=s.queued_at AND s.finished_at<hi AND (NOT c.closed OR s.finished_at<=c.closed_at)
 ORDER BY s.finished_at,s.request_id LIMIT 1
 ) o ON c.opened
 )
 SELECT jsonb_build_object('take',round((percentile_cont(0.5) WITHIN GROUP(ORDER BY take_seconds))::numeric,3),
 'reply',round((percentile_cont(0.5) WITHIN GROUP(ORDER BY reply_seconds))::numeric,3),
 'close',round((percentile_cont(0.5) WITHIN GROUP(ORDER BY close_seconds))::numeric,3),
 'cases',coalesce(jsonb_agg(to_jsonb(d) ORDER BY id),'[]')) INTO timing FROM durations d;
 NEW.report:=NEW.report||jsonb_build_object('timing',timing);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_timing() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_timing BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_timing();
COMMIT;
