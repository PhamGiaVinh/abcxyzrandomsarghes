-- Rollback: revoke RPCs. Keep closed case history and explicit customer decisions.
BEGIN;
CREATE TABLE public.assistant_case_followups(
 ticket uuid PRIMARY KEY REFERENCES public.assistant_support_cases(id),
 previous uuid NOT NULL UNIQUE REFERENCES public.assistant_support_cases(id),
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(previous<>ticket)
);
ALTER TABLE public.assistant_case_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_case_followups FROM PUBLIC,anon,authenticated,service_role;

-- Only the latest explicitly closed case in this uninterrupted link is eligible.
-- No new transcript access, CRM consent or outbound message is created.
CREATE FUNCTION public.assistant_case_followup(p_club uuid,p_binding uuid,p_ticket uuid,p_previous uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; current_case public.assistant_support_cases;
 prior public.assistant_support_cases; linked boolean;
BEGIN
 SELECT l.* INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE l.id=p_binding AND l.actor=auth.uid() AND c.id=p_club AND c.status='approved'
 AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_case FROM public.assistant_support_cases
 WHERE id=p_ticket AND club_id=p_club AND bot_id=link.bot AND chat_id=link.chat
 AND opened_at>=link.confirmed_at AND state<>'closed' FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO prior FROM public.assistant_support_cases
 WHERE club_id=p_club AND bot_id=link.bot AND chat_id=link.chat AND state='closed'
 AND opened_at>=link.confirmed_at AND closed_at<=current_case.opened_at
 ORDER BY closed_at DESC,id DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM public.assistant_case_events WHERE case_id=prior.id AND action='close')
 OR (p_previous IS NOT NULL AND prior.id<>p_previous) THEN RETURN NULL; END IF;
 IF p_previous IS NOT NULL THEN
   INSERT INTO public.assistant_case_followups(ticket,previous,binding)
   VALUES(p_ticket,prior.id,p_binding) ON CONFLICT DO NOTHING;
 END IF;
 SELECT EXISTS(SELECT FROM public.assistant_case_followups WHERE ticket=p_ticket AND previous=prior.id AND binding=p_binding)
 INTO linked;
 RETURN jsonb_build_object('ticket',p_ticket,'previous',prior.id,'closedAt',prior.closed_at,'linked',linked);
END $$;
REVOKE ALL ON FUNCTION public.assistant_case_followup(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_case_followup(uuid,uuid,uuid,uuid) TO authenticated;
COMMIT;
