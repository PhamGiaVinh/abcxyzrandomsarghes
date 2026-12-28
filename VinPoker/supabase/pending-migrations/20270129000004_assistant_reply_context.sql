-- Only a direct reply to a recent accepted single-source message can
-- disambiguate a follow-up. No message text or recipient id is returned.
BEGIN;
CREATE INDEX assistant_reply_context_idx ON public.assistant_replies
 (club_id,chat_id,message_id) WHERE state='accepted';
CREATE FUNCTION public.assistant_reply_context(
 p_club uuid,p_bot bigint,p_chat bigint,p_message bigint
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(r.sources)->0)->0 END
 FROM public.assistant_replies r
 WHERE r.club_id=p_club AND r.chat_id=p_chat AND r.message_id=p_message
 AND split_part(r.event_key,':',1)=p_bot::text AND r.state='accepted'
 AND r.finished_at>statement_timestamp()-interval '30 minutes'
 AND jsonb_array_length(r.sources)=1 AND NOT r.needs_staff
 AND EXISTS (SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='approved')
$$;
REVOKE ALL ON FUNCTION public.assistant_reply_context(uuid,bigint,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_reply_context(uuid,bigint,bigint,bigint)
 TO service_role;
-- To disable, revoke the grant above. No application data to roll back.
COMMIT;
