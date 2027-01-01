-- Rollback: revoke all three RPC grants, retain consent and access records.
BEGIN;
CREATE TABLE public.assistant_customer_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 binding uuid NOT NULL REFERENCES public.assistant_links(id),
 ticket uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 actor uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('share','withdraw','read')),
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.assistant_customer_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_customer_events FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX assistant_customer_latest ON public.assistant_customer_events(ticket,binding,id DESC)
 WHERE action IN ('share','withdraw');

CREATE FUNCTION public.assistant_share_customer(p_club uuid,p_binding uuid,p_ticket uuid,p_share boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; ticket_id uuid;
BEGIN
 SELECT * INTO link FROM public.assistant_links WHERE id=p_binding AND club_id=p_club
 AND actor=auth.uid() AND confirmed_at IS NOT NULL AND revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND OR p_share IS NULL THEN RETURN false; END IF;
 SELECT id INTO ticket_id FROM public.assistant_support_cases
 WHERE id=p_ticket AND club_id=p_club AND bot_id=link.bot AND chat_id=link.chat
 AND opened_at>=link.confirmed_at AND state<>'closed' FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.assistant_customer_events(binding,ticket,actor,action)
 VALUES(link.id,ticket_id,link.actor,CASE WHEN p_share THEN 'share' ELSE 'withdraw' END);
 RETURN true;
END $$;

CREATE FUNCTION public.assistant_customer(p_club uuid,p_ticket uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.assistant_links; result jsonb;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 SELECT l.* INTO link FROM public.assistant_links l
 JOIN public.assistant_support_cases c ON c.club_id=l.club_id AND c.bot_id=l.bot AND c.chat_id=l.chat
 WHERE l.club_id=p_club AND c.id=p_ticket AND c.state='assigned' AND c.assigned_to=auth.uid()
 AND l.revoked_at IS NULL AND c.opened_at>=l.confirmed_at FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF (SELECT action FROM public.assistant_customer_events
 WHERE ticket=p_ticket AND binding=link.id AND action IN ('share','withdraw')
 ORDER BY id DESC LIMIT 1) IS DISTINCT FROM 'share' THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('registrations',count(*),'reentries',count(r.source_entry_id),
 'confirmed',count(*) FILTER(WHERE r.status='confirmed')) INTO result
 FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
 WHERE r.club_id=p_club AND t.club_id=p_club AND r.player_id=link.actor;
 SELECT result||jsonb_build_object('cases',count(*),'open',count(*) FILTER(WHERE state<>'closed'))
 INTO result FROM public.assistant_support_cases WHERE club_id=p_club AND bot_id=link.bot
 AND chat_id=link.chat AND opened_at>=link.confirmed_at;
 INSERT INTO public.assistant_customer_events(binding,ticket,actor,action)
 VALUES(link.id,p_ticket,auth.uid(),'read');
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_customer(uuid,uuid),public.assistant_share_customer(uuid,uuid,uuid,boolean)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_customer(uuid,uuid),public.assistant_share_customer(uuid,uuid,uuid,boolean)
 TO authenticated;

CREATE FUNCTION public.assistant_my_sharing(p_club uuid,p_binding uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('ticket',c.id,'openedAt',c.opened_at,'shared',coalesce((
 SELECT action='share' FROM public.assistant_customer_events WHERE binding=l.id AND ticket=c.id
 AND action IN ('share','withdraw') ORDER BY id DESC LIMIT 1),false))
 FROM public.assistant_links l JOIN public.assistant_support_cases c
 ON c.club_id=l.club_id AND c.bot_id=l.bot AND c.chat_id=l.chat
 WHERE l.id=p_binding AND l.actor=auth.uid() AND l.club_id=p_club AND l.revoked_at IS NULL
 AND c.opened_at>=l.confirmed_at AND c.state<>'closed'
$$;
REVOKE ALL ON FUNCTION public.assistant_my_sharing(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_my_sharing(uuid,uuid) TO authenticated;
COMMIT;
