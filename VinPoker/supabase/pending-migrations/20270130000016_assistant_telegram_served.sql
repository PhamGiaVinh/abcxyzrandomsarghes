-- After 015. Join the two frozen cohorts by Telegram peer within one club.
-- Private lookups use recording time. Support uses queue time and acceptance before cutoff.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_telegram_served() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a jsonb:=NEW.report->'activity'; p jsonb:=NEW.report->'privateLookups'; evidence jsonb;
BEGIN
 NEW.report:=NEW.report-'telegramServed';
 IF a IS NULL OR p IS NULL THEN RETURN NEW; END IF;
 WITH support_keys AS (
   SELECT value AS k FROM jsonb_array_elements_text(
     (a->'answers')||(a->'offers')||(a->'clarifications')||(a->'decisions'))
 ), lookup_keys AS (
   SELECT value::uuid AS id FROM jsonb_array_elements_text((p->'ticket')||(p->'food')||(p->'journey'))
 ), support AS (
   SELECT r.chat_id, min(r.event_key) AS event_key, count(*) AS n
   FROM support_keys k JOIN public.assistant_replies r ON r.event_key=k.k
   WHERE r.club_id=NEW.club_id AND r.state='accepted' AND r.message_id>0
   AND r.finished_at<(NEW.report->>'endExclusive')::timestamptz
   GROUP BY r.chat_id
 ), lookups AS (
   SELECT l.chat, min(r.id::text) AS receipt, count(*) AS n
   FROM lookup_keys k JOIN public.assistant_lookup_receipts r ON r.id=k.id
   JOIN public.assistant_links l ON l.id=r.binding AND l.club_id=r.club_id AND l.bot=r.bot
   WHERE r.club_id=NEW.club_id AND l.chat IS NOT NULL GROUP BY l.chat
 )
 SELECT jsonb_build_object(
   'supportOnly',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE receipt IS NULL),'[]'),
   'lookupOnly',coalesce(jsonb_agg(receipt ORDER BY receipt) FILTER(WHERE event_key IS NULL),'[]'),
   'both',coalesce(jsonb_agg(jsonb_build_object('support',event_key,'lookup',receipt) ORDER BY event_key)
     FILTER(WHERE event_key IS NOT NULL AND receipt IS NOT NULL),'[]'))
 INTO evidence FROM support s FULL JOIN lookups l ON l.chat=s.chat_id
 HAVING coalesce(sum(s.n),0)=(SELECT count(*) FROM support_keys)
 AND sum(l.n)=(SELECT count(*) FROM lookup_keys);
 IF evidence IS NOT NULL THEN NEW.report:=NEW.report||jsonb_build_object('telegramServed',evidence); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_telegram_served() FROM PUBLIC,anon,authenticated,service_role;
-- Trigger names sort after assistant_capture_activity and assistant_capture_lookups.
CREATE TRIGGER assistant_capture_telegram_served BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_telegram_served();

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_served;
REVOKE ALL ON FUNCTION public.assistant_claim_before_served(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; evidence jsonb;
BEGIN
 job:=public.assistant_claim_before_served(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'privateLookups' THEN RETURN job; END IF;
 SELECT report->'telegramServed' INTO STRICT evidence FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF evidence IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('telegramServed',jsonb_build_object(
   'supportOnly',jsonb_array_length(evidence->'supportOnly'),
   'lookupOnly',jsonb_array_length(evidence->'lookupOnly'),
   'both',jsonb_array_length(evidence->'both')));
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
