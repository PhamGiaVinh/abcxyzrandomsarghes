-- Rollback: revoke both RPCs. Erased text cannot be restored. Preserve audit and receipt keys.
BEGIN;
CREATE TABLE public.assistant_transcript_erased(
 ticket uuid PRIMARY KEY REFERENCES public.assistant_support_cases(id),
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 erased_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 inbound_count integer NOT NULL, outbound_count integer NOT NULL
);
ALTER TABLE public.assistant_transcript_erased ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_transcript_erased FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_closed_transcripts(p_club uuid,p_binding uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.closed_at DESC,t.ticket),'[]') FROM (
 SELECT c.id AS ticket,c.closed_at FROM public.assistant_links l
 JOIN public.assistant_support_cases c ON c.club_id=l.club_id AND c.bot_id=l.bot AND c.chat_id=l.chat
 WHERE l.id=p_binding AND l.club_id=p_club AND l.actor=auth.uid() AND l.revoked_at IS NULL
 AND c.opened_at>=l.confirmed_at AND c.state='closed'
 AND NOT EXISTS(SELECT FROM public.assistant_transcript_erased WHERE ticket=c.id)
 AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=c.id AND state IN ('queued','sending'))
 AND (EXISTS(SELECT FROM public.assistant_case_inbound i JOIN public.assistant_case_content USING(event_key) WHERE i.case_id=c.id)
 OR EXISTS(SELECT FROM public.assistant_staff_outbox o JOIN public.assistant_staff_content USING(request_id) WHERE o.case_id=c.id))
 ORDER BY c.closed_at DESC,c.id LIMIT 20
 ) t
$$;

CREATE FUNCTION public.assistant_erase_transcript(p_club uuid,p_binding uuid,p_ticket uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer; m integer;
BEGIN
 PERFORM 1 FROM public.assistant_links l JOIN public.assistant_support_cases c
 ON c.club_id=l.club_id AND c.bot_id=l.bot AND c.chat_id=l.chat
 WHERE l.id=p_binding AND l.club_id=p_club AND l.actor=auth.uid() AND l.revoked_at IS NULL
 AND c.id=p_ticket AND c.opened_at>=l.confirmed_at AND c.state='closed'
 FOR SHARE OF l FOR UPDATE OF c;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT FROM public.assistant_transcript_erased WHERE ticket=p_ticket AND binding=p_binding)
 THEN RETURN true; END IF;
 IF EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=p_ticket AND state IN ('queued','sending'))
 THEN RETURN false; END IF;
 DELETE FROM public.assistant_case_content d USING public.assistant_case_inbound i
 WHERE d.event_key=i.event_key AND i.case_id=p_ticket;
 GET DIAGNOSTICS n=ROW_COUNT;
 DELETE FROM public.assistant_staff_content d USING public.assistant_staff_outbox o
 WHERE d.request_id=o.request_id AND o.case_id=p_ticket;
 GET DIAGNOSTICS m=ROW_COUNT;
 IF n+m=0 THEN RETURN false; END IF;
 INSERT INTO public.assistant_transcript_erased(ticket,binding,inbound_count,outbound_count)
 VALUES(p_ticket,p_binding,n,m);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_closed_transcripts(uuid,uuid),public.assistant_erase_transcript(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_closed_transcripts(uuid,uuid),public.assistant_erase_transcript(uuid,uuid,uuid) TO authenticated;
COMMIT;
