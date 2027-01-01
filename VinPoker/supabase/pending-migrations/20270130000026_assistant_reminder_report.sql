-- Apply after 025, before enabling reminders. Preserve source keys across shutdown.
BEGIN;
ALTER TABLE public.assistant_reminders ADD COLUMN receipt_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE FUNCTION public.assistant_snapshot_reminder_delivery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'reminderDelivery';
 IF lo IS NULL OR hi IS NULL OR lo>=hi THEN RETURN NEW; END IF;
 WITH scoped AS (
   SELECT m.receipt_id,m.state,m.claimed_at,m.finished_at
   FROM public.assistant_reminders m
   JOIN public.assistant_links l ON l.id=m.binding AND l.club_id=NEW.club_id
   JOIN public.tournament_registrations r ON r.id=m.registration AND r.club_id=l.club_id AND r.player_id=l.actor
 ), receipts AS (
   SELECT receipt_id,state,finished_at AS at FROM scoped
   WHERE state IN ('accepted','suppressed','unknown') AND finished_at>=lo AND finished_at<hi
   UNION ALL
   SELECT receipt_id,'pending',claimed_at FROM scoped
   WHERE claimed_at<hi AND (finished_at IS NULL OR finished_at>=hi)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',receipt_id,'state',state,'at',at)
   ORDER BY at,receipt_id),'[]'::jsonb) INTO evidence FROM receipts;
 NEW.report:=NEW.report||jsonb_build_object('reminderDelivery',evidence);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_reminder_delivery() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_reminder_delivery BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_reminder_delivery();
COMMIT;
