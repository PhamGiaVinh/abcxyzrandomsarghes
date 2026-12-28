-- Stop private workers before rollout or rollback. Restore prior worker only after
-- reconciling sending attempts. Revoke the RPC and retain timestamps for audit.
BEGIN;
ALTER TABLE public.assistant_private_recipients ADD COLUMN authorized_at timestamptz;
CREATE FUNCTION public.assistant_private_authorize(
 p_club uuid,p_bot bigint,p_attempt uuid,p_chat bigint,p_body text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.assistant_private_recipients; b public.assistant_private_batches;
 due timestamptz; ready boolean;
BEGIN
 SELECT t.* INTO item FROM public.assistant_private_recipients t
 JOIN public.assistant_private_batches batch ON batch.id=t.batch
 JOIN public.assistant_links l ON l.id=t.binding
 WHERE batch.club_id=p_club AND batch.bot=p_bot AND t.attempt=p_attempt
 AND l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat
 AND t.state='sending' AND t.authorized_at IS NULL FOR UPDATE OF t;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO STRICT b FROM public.assistant_private_batches WHERE id=item.batch FOR SHARE;
 ready:=public.assistant_marketing_allowed(p_club,item.binding,item.revision);
 SELECT send_at INTO due FROM public.assistant_campaign_reviews WHERE id=b.review;
 IF ready IS NOT TRUE OR b.approved_at IS NULL OR p_body IS NULL OR
    public.assistant_private_body(p_club,b.review,b.owner_id) IS DISTINCT FROM p_body OR
    due IS NULL OR due>clock_timestamp() OR due+interval '24 hours'<=clock_timestamp() THEN
   UPDATE public.assistant_private_recipients SET state='suppressed',finished_at=clock_timestamp()
   WHERE attempt=p_attempt;
   RETURN false;
 END IF;
 UPDATE public.assistant_private_recipients SET authorized_at=clock_timestamp() WHERE attempt=p_attempt;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_authorize(uuid,bigint,uuid,bigint,text) TO service_role;
COMMIT;
