-- Rollback: revoke the recorder and summary RPCs. Retain response evidence.
BEGIN;
CREATE TABLE public.assistant_private_responses(
 attempt uuid PRIMARY KEY REFERENCES public.assistant_private_recipients(attempt),
 reply_id bigint NOT NULL CHECK(reply_id>0),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_private_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_private_responses FROM PUBLIC,anon,authenticated,service_role;

-- Attribute only a direct response to a known provider receipt in the same
-- private conversation. Never store the message text or infer from time alone.
CREATE FUNCTION public.assistant_private_response(p_club uuid,p_bot bigint,p_chat bigint,p_parent bigint,p_reply bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate uuid;
BEGIN
 IF p_reply IS NULL OR p_reply<=p_parent OR p_parent IS NULL THEN RETURN false; END IF;
 SELECT t.attempt INTO STRICT candidate FROM public.assistant_private_recipients t
 JOIN public.assistant_private_batches b ON b.id=t.batch
 JOIN public.assistant_links l ON l.id=t.binding AND l.club_id=b.club_id AND l.bot=b.bot
 JOIN public.clubs c ON c.id=b.club_id
 WHERE b.club_id=p_club AND b.bot=p_bot AND l.chat=p_chat AND l.revoked_at IS NULL
 AND l.confirmed_at IS NOT NULL AND c.status='approved' AND t.state='accepted' AND t.message_id=p_parent
 FOR SHARE OF c,l;
 INSERT INTO public.assistant_private_responses(attempt,reply_id) VALUES(candidate,p_reply)
 ON CONFLICT(attempt) DO NOTHING;
 RETURN true;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_response(uuid,bigint,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_response(uuid,bigint,bigint,bigint,bigint) TO service_role;

CREATE FUNCTION public.assistant_private_summary(p_club uuid,p_batch uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT jsonb_build_object('batch',b.id,'total',count(*),
 'accepted',count(*) FILTER(WHERE t.state='accepted'),'responded',count(r.attempt),
 'evidence',coalesce(jsonb_agg(r.attempt ORDER BY r.attempt) FILTER(WHERE r.attempt IS NOT NULL),'[]'))
 FROM public.assistant_private_batches b JOIN public.assistant_private_recipients t ON t.batch=b.id
 LEFT JOIN public.assistant_private_responses r ON r.attempt=t.attempt
 WHERE b.id=p_batch AND b.club_id=p_club AND b.approved_at IS NOT NULL GROUP BY b.id);
END $$;
REVOKE ALL ON FUNCTION public.assistant_private_summary(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_private_summary(uuid,uuid) TO authenticated;
COMMIT;
