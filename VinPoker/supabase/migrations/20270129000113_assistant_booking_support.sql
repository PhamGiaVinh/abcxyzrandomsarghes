-- Rollback: drop assistant_capture_bookings_support on assistant_owner_support_days
-- and its function. Retain the previously captured revisions.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_booking_support() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cutoff timestamptz:=(NEW.report->>'endExclusive')::timestamptz; evidence jsonb;
BEGIN
 IF cutoff IS NULL OR jsonb_typeof(NEW.report#>'{bookings,review}') IS DISTINCT FROM 'array'
 THEN RETURN NEW; END IF;
 SELECT jsonb_object_agg(item.id,jsonb_build_object('kind',ord->>'kind','tickets',(
   SELECT coalesce(jsonb_object_agg(c.id,CASE WHEN c.closed_at<cutoff THEN 'closed' ELSE 'open' END),'{}')
   FROM public.assistant_journey_help h
   JOIN public.assistant_support_cases c ON c.id=h.ticket AND c.club_id=l.club_id
     AND c.bot_id=l.bot AND c.chat_id=l.chat AND c.opened_at<cutoff
   JOIN public.assistant_case_inbound i ON i.event_key=h.decision AND i.case_id=c.id AND i.received_at<cutoff
   WHERE h.journey=j.id
 ))) INTO evidence
 FROM jsonb_array_elements_text(NEW.report#>'{bookings,review}') item(id)
 JOIN public.assistant_journeys j ON j.id=(NEW.report#>>ARRAY['bookings','journeys',item.id])::uuid
 JOIN public.assistant_links l ON l.id=j.binding AND l.club_id=NEW.club_id
 CROSS JOIN LATERAL jsonb_array_elements(j.result->'orders') ord
 WHERE ord->>'id'=item.id AND ord->>'status'='NEEDS_REVIEW' AND ord->>'kind' IN ('room','ride');
 IF evidence IS NOT NULL THEN
   NEW.report:=jsonb_set(NEW.report,'{bookings,reviewEvidence}',evidence);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_booking_support() FROM PUBLIC,anon,authenticated,service_role;
-- Trigger names determine ordering. The original bookings cohort must exist first.
CREATE TRIGGER assistant_capture_bookings_support BEFORE INSERT ON public.assistant_owner_support_days
 FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_booking_support();
COMMIT;
