-- Rollback: stop polling and revoke claim_due. Never reset claimed recipients.
BEGIN;
CREATE INDEX assistant_private_pending ON public.assistant_private_recipients(batch,binding) WHERE state='queued';
CREATE INDEX assistant_private_ready ON public.assistant_private_batches(club_id,bot,review) WHERE approved_at IS NOT NULL;

CREATE FUNCTION public.assistant_private_due(p_club uuid,p_bot bigint,p_now timestamptz)
RETURNS SETOF uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT b.id FROM public.assistant_private_batches b
 JOIN public.assistant_campaign_reviews r ON r.id=b.review AND r.club_id=b.club_id AND r.post_id=b.post_id
 WHERE b.club_id=p_club AND b.bot=p_bot AND b.approved_at IS NOT NULL
 AND r.send_at<=p_now AND r.send_at>p_now-interval '24 hours'
 AND EXISTS(SELECT FROM public.assistant_private_recipients q WHERE q.batch=b.id AND q.state='queued')
 ORDER BY r.send_at,b.id
$$;
REVOKE ALL ON FUNCTION public.assistant_private_due(uuid,bigint,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Selection is advisory. The actual claim rechecks schedule, approval,
-- post contents and consent and locks the recipient in this transaction.
CREATE FUNCTION public.assistant_private_claim_due(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bid uuid; job jsonb;
BEGIN
 FOR bid IN SELECT * FROM public.assistant_private_due(p_club,p_bot,clock_timestamp()) LOOP
   job:=public.assistant_private_claim(p_club,bid,p_bot);
   IF job IS NOT NULL THEN RETURN job; END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_claim_due(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_claim_due(uuid,bigint) TO service_role;
COMMIT;
