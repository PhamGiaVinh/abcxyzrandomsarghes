-- After 111, 087 and 132. Pause private workers before rollback.
-- Revoke reaction approval and recording, restore the old claim name/grant.
-- Preserve existing approvals and first-response evidence.
BEGIN;
ALTER TABLE public.assistant_private_batches ADD COLUMN reaction boolean NOT NULL DEFAULT false;
ALTER TABLE public.assistant_private_responses
 ALTER COLUMN reply_id DROP NOT NULL,
 ADD COLUMN click_update bigint CHECK(click_update>=0),
 ADD CONSTRAINT assistant_response_source CHECK(num_nonnulls(reply_id,click_update)=1);

CREATE FUNCTION public.assistant_private_approve_reaction(p_club uuid,p_batch uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.assistant_private_batches;
BEGIN
 SELECT * INTO b FROM public.assistant_private_batches
 WHERE id=p_batch AND club_id=p_club AND owner_id=auth.uid() FOR UPDATE;
 IF NOT FOUND OR (b.approved_at IS NOT NULL AND NOT b.reaction) THEN RETURN false; END IF;
 IF public.assistant_private_approve(p_club,p_batch) IS NOT TRUE THEN RETURN false; END IF;
 IF b.approved_at IS NULL THEN
   UPDATE public.assistant_private_batches SET reaction=true WHERE id=b.id;
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_approve_reaction(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_approve_reaction(uuid,uuid) TO authenticated;

ALTER FUNCTION public.assistant_private_claim(uuid,uuid,bigint) RENAME TO assistant_private_claim_before_reaction;
REVOKE ALL ON FUNCTION public.assistant_private_claim_before_reaction(uuid,uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_private_claim(p_club uuid,p_batch uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb:=public.assistant_private_claim_before_reaction(p_club,p_batch,p_bot);
BEGIN
 IF job ? 'attempt' AND EXISTS(SELECT FROM public.assistant_private_batches
   WHERE id=p_batch AND club_id=p_club AND bot=p_bot AND approved_at IS NOT NULL AND reaction)
 THEN RETURN job||'{"reaction":true}'::jsonb; END IF;
 RETURN job;
END $$;

CREATE FUNCTION public.assistant_private_react(p_club uuid,p_bot bigint,p_chat bigint,
 p_parent bigint,p_attempt uuid,p_update bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.assistant_private_recipients;
BEGIN
 IF p_update IS NULL OR p_update<0 THEN RETURN false; END IF;
 SELECT t.* INTO item FROM public.assistant_private_recipients t
 JOIN public.assistant_private_batches b ON b.id=t.batch
 JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
 WHERE b.club_id=p_club AND b.bot=p_bot AND b.approved_at IS NOT NULL AND b.reaction
 AND t.attempt=p_attempt AND l.chat=p_chat AND t.message_id=p_parent
 AND t.state='accepted' AND t.authorized_at IS NOT NULL FOR SHARE OF t;
 IF NOT FOUND OR public.assistant_marketing_allowed(p_club,item.binding,item.revision) IS NOT TRUE
 OR item.finished_at IS NULL OR item.finished_at>clock_timestamp()
 OR item.finished_at+interval '168 hours'<=clock_timestamp() THEN RETURN false; END IF;
 -- The first attributable interaction wins, including when text and click race.
 INSERT INTO public.assistant_private_responses(attempt,click_update) VALUES(p_attempt,p_update)
 ON CONFLICT(attempt) DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_claim(uuid,uuid,bigint),
 public.assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_claim(uuid,uuid,bigint),
 public.assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint) TO service_role;
COMMIT;
