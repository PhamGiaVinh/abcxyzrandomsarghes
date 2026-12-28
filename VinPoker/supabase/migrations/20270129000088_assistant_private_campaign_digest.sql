-- Rollback: disable assistant_capture_private_campaigns. Preserve existing snapshots.
BEGIN;
CREATE INDEX assistant_private_accepted_day ON public.assistant_private_recipients(finished_at,batch)
 WHERE state='accepted';
CREATE FUNCTION public.assistant_snapshot_private_campaigns() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 summary jsonb;
BEGIN
 -- One denominator per VinPoker account across all accepted private campaigns.
 -- Retain attempt references only, including the first qualifying response.
 WITH delivered AS (
   SELECT t.attempt,l.actor,t.finished_at,r.recorded_at
   FROM public.assistant_private_recipients t
   JOIN public.assistant_private_batches b ON b.id=t.batch AND b.club_id=NEW.club_id
   JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
   LEFT JOIN public.assistant_private_responses r ON r.attempt=t.attempt
     AND r.recorded_at>=t.finished_at AND r.recorded_at<hi
   WHERE t.state='accepted' AND t.finished_at>=lo AND t.finished_at<hi
 ), ranked AS (
   SELECT attempt,recorded_at,
    row_number() OVER(PARTITION BY actor ORDER BY finished_at,attempt) AS first_send,
    row_number() OVER(PARTITION BY actor ORDER BY recorded_at NULLS LAST,attempt) AS first_response
   FROM delivered
 )
 SELECT jsonb_build_object(
   'accepted',coalesce(jsonb_agg(attempt ORDER BY attempt),'[]'),
   'accounts',coalesce(jsonb_agg(attempt ORDER BY attempt) FILTER(WHERE first_send=1),'[]'),
   'responded',coalesce(jsonb_agg(attempt ORDER BY attempt) FILTER(WHERE first_response=1 AND recorded_at IS NOT NULL),'[]')
 ) INTO summary FROM ranked;
 NEW.report:=NEW.report||jsonb_build_object('privateCampaigns',summary);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_private_campaigns() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_private_campaigns BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_private_campaigns();
COMMIT;
