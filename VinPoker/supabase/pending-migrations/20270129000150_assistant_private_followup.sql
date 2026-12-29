-- After 088. Rollback: disable assistant_capture_private_followup on
-- assistant_owner_support_days. Never rewrite previously sealed reports.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_private_followup() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 zone_name text:=NEW.report->>'timezone';
 lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 history jsonb;
BEGIN
 IF zone_name IS NULL OR lo IS NULL OR hi IS NULL THEN RETURN NEW; END IF;
 -- Include one extra business day so late sends can mature across a 23h day.
 -- Each send gets exactly 168 hours, clipped at this snapshot's exclusive end.
 WITH delivered AS (
   SELECT ((t.finished_at AT TIME ZONE zone_name)-interval '6 hours')::date AS sent_day,
     l.actor,t.attempt,t.finished_at,r.recorded_at
   FROM public.assistant_private_recipients t
   JOIN public.assistant_private_batches b ON b.id=t.batch AND b.club_id=NEW.club_id
   JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
   LEFT JOIN public.assistant_private_responses r ON r.attempt=t.attempt
     AND r.recorded_at>=t.finished_at AND r.recorded_at<hi
     AND r.recorded_at<t.finished_at+interval '168 hours'
   WHERE t.state='accepted' AND t.finished_at<lo AND
     t.finished_at>=((NEW.business_day-8)+time '06:00') AT TIME ZONE zone_name
 ), ranked AS (
   SELECT sent_day,attempt,finished_at,recorded_at,
     row_number() OVER(PARTITION BY sent_day,actor ORDER BY finished_at,attempt) AS first_send,
     row_number() OVER(PARTITION BY sent_day,actor ORDER BY recorded_at NULLS LAST,attempt) AS first_response
   FROM delivered
 ), cohorts AS (
   SELECT sent_day,jsonb_build_object(
     'day',sent_day,'complete',max(finished_at)+interval '168 hours'<=hi,
     'accepted',jsonb_agg(attempt ORDER BY attempt),
     'accounts',jsonb_agg(attempt ORDER BY attempt) FILTER(WHERE first_send=1),
     'responded',coalesce(jsonb_agg(attempt ORDER BY attempt)
       FILTER(WHERE first_response=1 AND recorded_at IS NOT NULL),'[]')
   ) AS cohort FROM ranked GROUP BY sent_day
 )
 SELECT coalesce(jsonb_agg(cohort ORDER BY sent_day DESC),'[]') INTO history FROM cohorts;
 NEW.report:=NEW.report||jsonb_build_object('privateFollowup',history);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_private_followup() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_private_followup BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_private_followup();
COMMIT;
