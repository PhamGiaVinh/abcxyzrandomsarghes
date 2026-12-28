-- Disable the capture trigger for rollback. Existing snapshots stay immutable.
BEGIN;
CREATE INDEX assistant_followup_day ON public.assistant_case_followups(recorded_at);
CREATE FUNCTION public.assistant_snapshot_followups() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 NEW.report:=NEW.report||jsonb_build_object('followups',(
   SELECT coalesce(jsonb_object_agg(f.ticket::text,f.previous),'{}'::jsonb)
   FROM public.assistant_case_followups f
   JOIN public.assistant_support_cases c ON c.id=f.ticket AND c.club_id=NEW.club_id
   JOIN public.assistant_support_cases p ON p.id=f.previous AND p.club_id=c.club_id
   WHERE f.recorded_at>=(NEW.report->>'start')::timestamptz
   AND f.recorded_at<(NEW.report->>'endExclusive')::timestamptz
 ));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_followups() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_followups BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_followups();
COMMIT;
