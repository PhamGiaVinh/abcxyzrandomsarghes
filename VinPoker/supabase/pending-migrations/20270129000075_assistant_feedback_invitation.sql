-- Roll back worker first, then revoke this RPC. Never replay a sent message.
BEGIN;
ALTER TABLE public.assistant_replies ADD COLUMN feedback_invited boolean;
CREATE INDEX assistant_invitation_day ON public.assistant_replies(club_id,finished_at) WHERE feedback_invited;
CREATE FUNCTION public.assistant_finish_feedback_reply(p_club uuid,p_key text,p_attempt uuid,p_message bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.assistant_finish_reply(p_club,p_key,p_attempt,p_message);
 IF p_message IS NULL THEN RETURN; END IF;
 UPDATE public.assistant_replies SET feedback_invited=true
 WHERE club_id=p_club AND event_key=p_key AND state='accepted' AND NOT needs_staff
 AND support_outcome IS NULL AND clarification IS NULL AND jsonb_array_length(sources)>0;
 IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
END $$;
REVOKE ALL ON FUNCTION public.assistant_finish_feedback_reply(uuid,text,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_finish_feedback_reply(uuid,text,uuid,bigint) TO service_role;
COMMIT;
