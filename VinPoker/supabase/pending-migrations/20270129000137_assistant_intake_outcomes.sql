-- After 074, 133 and 136. Roll back by disabling this trigger. Keep snapshots.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_intake() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz; cases jsonb;
BEGIN
 NEW.report:=NEW.report-'standaloneCases';
 IF lo IS NULL OR hi IS NULL OR hi<=lo OR NEW.report->'staffRequestRoots' IS NULL
 OR NEW.report->'verifiedCases' IS NULL THEN RETURN NEW; END IF;
 -- Only new intake IDs. A later staff ticket explicitly linked to an older
 -- request is not another intake. No inference of closure from silence.
 WITH cohort AS (
 SELECT i.case_id,r.event_key,
 CASE WHEN c.id IS NOT NULL THEN
   CASE WHEN d.event_key IS NOT NULL AND c.bot_id::text=split_part(r.event_key,':',1)
     AND c.chat_id=r.chat_id AND c.club_id=r.club_id AND r.needs_staff
     AND r.state='accepted' AND r.finished_at<=d.queued_at AND d.queued_at<=c.opened_at
     AND NEW.report->'staffRequestRoots'->>c.id::text=c.id::text THEN 'staff'
     ELSE 'unknown' END
 WHEN v.id IS NOT NULL AND NEW.report->'verifiedCases'->>v.id::text=r.event_key THEN 'verified'
 WHEN f.value=1 OR (r.state IN ('unknown','suppressed') AND r.finished_at<hi) THEN 'unknown'
 ELSE 'open' END AS outcome
 FROM public.assistant_request_intake i JOIN public.assistant_replies r USING(event_key)
 LEFT JOIN public.assistant_verified_cases v ON v.event_key=r.event_key
 LEFT JOIN public.assistant_feedback_events f ON f.event_key=r.event_key AND f.kind='resolution' AND f.received_at<hi
 LEFT JOIN public.assistant_support_cases c ON c.offer_key=r.event_key AND c.opened_at<hi
 LEFT JOIN public.assistant_replies d ON d.event_key=c.decision_key AND d.offer_key=r.event_key
   AND d.support_outcome='waiting' AND d.chat_id=r.chat_id AND d.club_id=r.club_id
   AND split_part(d.event_key,':',1)=split_part(r.event_key,':',1)
 WHERE r.club_id=NEW.club_id AND r.queued_at>=lo AND r.queued_at<hi
 AND (c.id IS NULL OR NEW.report->'staffRequestRoots'->>c.id::text IS NOT DISTINCT FROM c.id::text
      OR NOT (NEW.report->'staffRequestRoots' ? c.id::text))
 )
 SELECT jsonb_object_agg(case_id,jsonb_build_object('source',event_key,'outcome',outcome)) INTO cases FROM cohort;
 IF cases IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('standaloneCases',cases); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_intake() FROM PUBLIC,anon,authenticated,service_role;
-- Name places this after assistant_capture_verified_cases and staff_request_roots.
CREATE TRIGGER assistant_capture_webhook_intake BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_intake();
COMMIT;
