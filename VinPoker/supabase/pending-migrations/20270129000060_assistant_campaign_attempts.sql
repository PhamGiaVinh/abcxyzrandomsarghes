-- Pause automated delivery before rollback. Preserve attempts for reconciliation.
BEGIN;
CREATE TABLE public.assistant_campaign_attempts(
 post_id uuid NOT NULL, channel text NOT NULL CHECK(channel IN ('telegram','facebook')),
 club_id uuid NOT NULL, claim timestamptz NOT NULL, target text NOT NULL,
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(), followup_at timestamptz,
 PRIMARY KEY(post_id,channel)
);
ALTER TABLE public.assistant_campaign_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_campaign_attempts FROM PUBLIC,anon,authenticated,service_role;

-- A committed reservation is a possible external send, not a delivery receipt.
-- Do not expire it on a timeout, new worker claim, or missing result row.
CREATE FUNCTION public.assistant_campaign_begin_send(p_post uuid,p_claim timestamptz,p_channel text,
 p_target text,p_content jsonb,p_followup boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid;
BEGIN
 SELECT club_id INTO club FROM public.marketing_posts WHERE id=p_post AND status='processing'
 AND claimed_at=p_claim FOR UPDATE;
 IF NOT FOUND OR p_followup IS NULL OR NOT public.assistant_campaign_can_send(p_post,p_claim,p_channel,p_target,p_content)
 OR EXISTS(SELECT FROM public.post_channel_status WHERE post_id=p_post AND channel::text=p_channel
   AND (status='sent' OR sent_at IS NOT NULL OR external_message_id IS NOT NULL)) THEN RETURN false; END IF;
 IF p_followup THEN
   UPDATE public.assistant_campaign_attempts SET followup_at=clock_timestamp()
   WHERE post_id=p_post AND channel=p_channel AND channel='telegram' AND claim=p_claim
   AND target=p_target AND followup_at IS NULL;
 ELSE
   INSERT INTO public.assistant_campaign_attempts(post_id,channel,club_id,claim,target)
   VALUES(p_post,p_channel,club,p_claim,p_target) ON CONFLICT DO NOTHING;
 END IF;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_begin_send(uuid,timestamptz,text,text,jsonb,boolean)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_begin_send(uuid,timestamptz,text,text,jsonb,boolean) TO service_role;
COMMIT;
