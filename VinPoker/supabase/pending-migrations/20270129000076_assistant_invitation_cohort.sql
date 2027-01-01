-- Rollback: disable assistant_capture_invites. Existing snapshots remain untouched.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_invites() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; cohort jsonb;
BEGIN
 WITH eligible AS (
 SELECT r.event_key,r.feedback_invited,f.value AS resolution,s.value AS stars
 FROM public.assistant_replies r
 LEFT JOIN public.assistant_feedback_events f ON f.event_key=r.event_key AND f.kind='resolution'
 AND f.received_at>=r.finished_at AND f.received_at<hi
 LEFT JOIN public.assistant_feedback_events s ON s.event_key=r.event_key AND s.kind='rating'
 AND s.received_at>=r.finished_at AND s.received_at<hi
 WHERE r.club_id=NEW.club_id AND r.state='accepted' AND r.finished_at>=lo AND r.finished_at<hi
 AND NOT r.needs_staff AND r.clarification IS NULL AND r.support_outcome IS NULL AND jsonb_array_length(r.sources)>0
 )
 SELECT jsonb_build_object(
 'sent',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE feedback_invited),'[]'),
 'unknown',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE feedback_invited IS NULL),'[]'),
 'confirmed',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE feedback_invited AND resolution=1),'[]'),
 'unresolved',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE feedback_invited AND resolution=0),'[]'),
 'rated',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE feedback_invited AND stars IS NOT NULL),'[]'))
 INTO cohort FROM eligible;
 NEW.report:=NEW.report||jsonb_build_object('invitations',cohort);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_invites() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_invites BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_invites();
COMMIT;
