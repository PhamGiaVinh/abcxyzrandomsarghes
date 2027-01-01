-- After 152. To roll back, pause attribution and revoke both public RPCs.
-- Preserve responses and reports. Do not restore the ungated text recorder.
BEGIN;
-- A text reply and a button compete for the same first response. Check
-- consent under the link lock before capturing the timestamp used by reports.
CREATE FUNCTION public.assistant_record_private_interaction(
 p_club uuid,p_bot bigint,p_chat bigint,p_parent bigint,
 p_reply bigint,p_attempt uuid,p_update bigint
) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE item public.assistant_private_recipients; observed timestamptz;
BEGIN
 IF p_reply IS NULL THEN
   IF p_attempt IS NULL OR p_update IS NULL OR p_update<0 THEN RETURN false; END IF;
 ELSIF p_reply<=p_parent OR p_attempt IS NOT NULL OR p_update IS NOT NULL THEN
   RETURN false;
 END IF;
 SELECT t.* INTO STRICT item FROM public.assistant_private_recipients t
 JOIN public.assistant_private_batches b ON b.id=t.batch
 JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
 WHERE b.club_id=p_club AND b.bot=p_bot AND b.approved_at IS NOT NULL
   AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
   AND t.message_id=p_parent AND t.state='accepted' AND t.authorized_at IS NOT NULL
   AND (p_reply IS NOT NULL OR (b.reaction AND t.attempt=p_attempt))
 FOR SHARE OF t;
 IF public.assistant_marketing_allowed(p_club,item.binding,item.revision) IS NOT TRUE
 THEN RETURN false; END IF;
 observed:=clock_timestamp();
 IF item.finished_at IS NULL OR observed<item.finished_at
   OR observed>=item.finished_at+interval '168 hours' THEN RETURN false; END IF;
 INSERT INTO public.assistant_private_responses(attempt,reply_id,click_update,recorded_at)
 VALUES(item.attempt,p_reply,p_update,observed) ON CONFLICT(attempt) DO NOTHING;
 -- Text retries have always acknowledged a matching receipt. Button ACKs
 -- distinguish a newly recorded reaction from a prior response.
 RETURN FOUND OR p_reply IS NOT NULL;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.assistant_record_private_interaction(uuid,bigint,bigint,bigint,bigint,uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_private_response(
 p_club uuid,p_bot bigint,p_chat bigint,p_parent bigint,p_reply bigint
) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_record_private_interaction(p_club,p_bot,p_chat,p_parent,p_reply,NULL,NULL);
$$;
CREATE OR REPLACE FUNCTION public.assistant_private_react(
 p_club uuid,p_bot bigint,p_chat bigint,p_parent bigint,p_attempt uuid,p_update bigint
) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_record_private_interaction(p_club,p_bot,p_chat,p_parent,NULL,p_attempt,p_update);
$$;
REVOKE ALL ON FUNCTION public.assistant_private_response(uuid,bigint,bigint,bigint,bigint),
 public.assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_response(uuid,bigint,bigint,bigint,bigint),
 public.assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint) TO service_role;
COMMIT;
