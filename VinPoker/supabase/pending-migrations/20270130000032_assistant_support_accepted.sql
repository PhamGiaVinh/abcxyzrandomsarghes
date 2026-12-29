-- After 031. Missing lookup evidence does not imply zero lookups.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_support_accepted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a jsonb:=NEW.report->'activity'; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'supportAccepted';
 IF NEW.report ? 'telegramServed' OR a IS NULL THEN RETURN NEW; END IF;
 WITH keys AS (
   SELECT value AS k FROM jsonb_array_elements_text(
     (a->'answers')||(a->'offers')||(a->'clarifications')||(a->'decisions'))
 ), peers AS (
   SELECT r.chat_id,min(r.event_key) AS source,count(*) AS n
   FROM keys k JOIN public.assistant_replies r ON r.event_key=k.k
   WHERE r.club_id=NEW.club_id AND r.chat_id>0 AND r.state='accepted' AND r.message_id>0
     AND r.queued_at>=(NEW.report->>'start')::timestamptz
     AND r.queued_at<(NEW.report->>'endExclusive')::timestamptz
     AND r.finished_at<(NEW.report->>'endExclusive')::timestamptz
   GROUP BY r.chat_id
 )
 SELECT coalesce(jsonb_agg(source ORDER BY source),'[]'::jsonb) INTO evidence FROM peers
 HAVING coalesce(sum(n),0)=(SELECT count(*) FROM keys);
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('supportAccepted',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_support_accepted() FROM PUBLIC,anon,authenticated,service_role;
-- Sort after assistant_capture_telegram_served so the complete union takes priority.
CREATE TRIGGER assistant_capture_telegram_support BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_support_accepted();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_support_accepted;
REVOKE ALL ON FUNCTION public.assistant_claim_before_support_accepted(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; evidence jsonb;
BEGIN
 job:=public.assistant_claim_before_support_accepted(p_club,p_bot);
 IF job IS NULL OR job ? 'telegramServed' THEN RETURN job; END IF;
 SELECT report->'supportAccepted' INTO STRICT evidence FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF evidence IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('supportAccepted',jsonb_array_length(evidence));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
