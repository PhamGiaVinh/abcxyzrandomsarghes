-- Disable assistant_capture_quality to roll back. Historical reports remain untouched.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_quality() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 IF NEW.report->'activity' IS NULL THEN RETURN NEW; END IF;
 WITH messages AS (
 SELECT r.locale,r.event_key,a.kind,f.value,
 CASE WHEN r.finished_at>=r.queued_at THEN extract(epoch FROM r.finished_at-r.queued_at)*1000 END AS ms
 FROM jsonb_each(NEW.report->'activity') a(kind,ids)
 CROSS JOIN LATERAL jsonb_array_elements_text(a.ids) k(id)
 JOIN public.assistant_replies r ON r.event_key=k.id AND r.club_id=NEW.club_id
 LEFT JOIN public.assistant_feedback_events f ON f.event_key=r.event_key AND f.kind='resolution'
 AND f.received_at>=r.finished_at AND f.received_at<(NEW.report->>'endExclusive')::timestamptz
 WHERE a.kind IN ('answers','offers','clarifications')
 ), grouped AS (
 SELECT locale,jsonb_build_object(
 'answers',count(*) FILTER(WHERE kind='answers'),
 'offers',count(*) FILTER(WHERE kind='offers'),
 'clarifications',count(*) FILTER(WHERE kind='clarifications'),
 'resolved',count(*) FILTER(WHERE kind='answers' AND value=1),
 'unresolved',count(*) FILTER(WHERE kind='answers' AND value=0),
 'medianMs',round((percentile_cont(0.5) WITHIN GROUP(ORDER BY ms))::numeric),
 'timed',count(ms),'events',jsonb_agg(event_key ORDER BY event_key)) AS metrics
 FROM messages GROUP BY locale
 )
 SELECT coalesce(jsonb_object_agg(locale,metrics),'{}') INTO summary FROM grouped;
 NEW.report:=NEW.report||jsonb_build_object('quality',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_quality() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_quality BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_quality();
COMMIT;
