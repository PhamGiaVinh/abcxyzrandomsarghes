-- Rollback: stop workers and intake, resolve open cases and revoke the RPC
-- grants. Retain assignment and audit history. Never requeue uncertain sends.
BEGIN;
ALTER TABLE public.assistant_support_cases
 ADD COLUMN assigned_to uuid,
 ADD COLUMN closed_at timestamptz,
 ADD CONSTRAINT assistant_case_owner CHECK (
   (state='assigned')=(assigned_to IS NOT NULL) AND (state='closed')=(closed_at IS NOT NULL)
 );
CREATE TABLE public.assistant_agents(
 club_id uuid NOT NULL REFERENCES public.clubs(id), user_id uuid NOT NULL,
 granted_by uuid NOT NULL, granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(club_id,user_id),
 FOREIGN KEY(club_id,user_id) REFERENCES public.club_cashiers(club_id,user_id) ON DELETE CASCADE
);
CREATE TABLE public.assistant_case_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 case_id uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 actor uuid NOT NULL, action text NOT NULL CHECK(action IN ('take','return','close')),
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.assistant_case_inbound(
 event_key text PRIMARY KEY CHECK(event_key ~ '^[1-9][0-9]{0,15}:[0-9]{1,16}$'),
 case_id uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Keep deletable payloads separate from deduplication keys and audit data.
CREATE TABLE public.assistant_case_content(
 event_key text PRIMARY KEY REFERENCES public.assistant_case_inbound(event_key),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4096)
);
CREATE INDEX assistant_inbound_case ON public.assistant_case_inbound(case_id,received_at);
ALTER TABLE public.assistant_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_case_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_case_inbound ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_case_content ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_agents,public.assistant_case_events,public.assistant_case_inbound,
 public.assistant_case_content FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_check_agent(p_club uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner uuid;
BEGIN
 SELECT owner_id INTO owner FROM public.clubs WHERE id=p_club AND status='approved';
 IF owner=auth.uid() THEN RETURN true; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_agents a INNER JOIN public.club_cashiers c
   USING(club_id,user_id) WHERE a.club_id=p_club AND a.granted_by=owner AND a.user_id=auth.uid())
 THEN RAISE EXCEPTION 'support access required' USING ERRCODE='42501'; END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.assistant_check_agent(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_set_agent(p_club uuid,p_agent uuid,p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.assistant_check_agent(p_club) THEN RAISE EXCEPTION 'owner only' USING ERRCODE='42501'; END IF;
 IF p_enabled THEN
   INSERT INTO public.assistant_agents(club_id,user_id,granted_by)
   VALUES(p_club,p_agent,auth.uid()) ON CONFLICT(club_id,user_id) DO UPDATE
   SET granted_by=excluded.granted_by,granted_at=excluded.granted_at;
 ELSIF NOT p_enabled THEN
   DELETE FROM public.assistant_agents WHERE club_id=p_club AND user_id=p_agent;
 ELSE RAISE EXCEPTION 'missing grant decision'; END IF;
END $$;

CREATE FUNCTION public.assistant_inbox(p_club uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner boolean:=public.assistant_check_agent(p_club);
BEGIN
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'state',c.state,
   'mine',c.assigned_to IS NOT DISTINCT FROM auth.uid(),'openedAt',c.opened_at,
   'locale',r.locale,'sources',r.sources) ORDER BY c.opened_at,c.id),'[]'::jsonb)
 FROM public.assistant_support_cases c JOIN public.assistant_replies r
 ON r.event_key=c.offer_key AND r.club_id=c.club_id
 WHERE c.club_id=p_club AND c.state<>'closed' AND (owner OR c.state='waiting' OR c.assigned_to=auth.uid()));
END $$;

CREATE FUNCTION public.assistant_case_action(p_club uuid,p_case uuid,p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner boolean:=public.assistant_check_agent(p_club); ticket public.assistant_support_cases;
BEGIN
 SELECT * INTO ticket FROM public.assistant_support_cases WHERE id=p_case AND club_id=p_club FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'case unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||ticket.bot_id||':'||ticket.chat_id,0));
 IF p_action='take' THEN
   IF ticket.assigned_to=auth.uid() THEN RETURN; END IF;
   IF ticket.state<>'waiting' OR EXISTS(SELECT FROM public.assistant_replies
     WHERE club_id=p_club AND chat_id=ticket.chat_id AND split_part(event_key,':',1)=ticket.bot_id::text
     AND state='sending') THEN RAISE EXCEPTION 'conversation busy' USING ERRCODE='55P03'; END IF;
   UPDATE public.assistant_support_cases SET state='assigned',assigned_to=auth.uid() WHERE id=p_case;
 ELSIF p_action IN ('return','close') AND ticket.state='assigned'
   AND (owner OR ticket.assigned_to=auth.uid()) THEN
   UPDATE public.assistant_support_cases SET assigned_to=NULL,
   state=CASE WHEN p_action='close' THEN 'closed' ELSE 'waiting' END,
   closed_at=CASE WHEN p_action='close' THEN clock_timestamp() END WHERE id=p_case;
 ELSE RAISE EXCEPTION 'action denied' USING ERRCODE='42501'; END IF;
 INSERT INTO public.assistant_case_events(case_id,actor,action) VALUES(p_case,auth.uid(),p_action);
END $$;

CREATE FUNCTION public.assistant_case_messages(p_club uuid,p_case uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE club_id=p_club AND id=p_case
 AND state='assigned' AND assigned_to=auth.uid()) THEN RAISE EXCEPTION 'take case first' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('at',i.received_at,'text',p.body)
 ORDER BY i.received_at,i.event_key),'[]'::jsonb) FROM public.assistant_case_inbound i
 JOIN public.assistant_case_content p USING(event_key) WHERE i.case_id=p_case);
END $$;

CREATE FUNCTION public.assistant_route_inbound(p_club uuid,p_key text,p_chat bigint,p_text text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bot bigint:=split_part(p_key,':',1)::bigint; ticket uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||bot||':'||p_chat,0));
 IF EXISTS(SELECT FROM public.assistant_case_inbound WHERE event_key=p_key) THEN RETURN true; END IF;
 SELECT id INTO ticket FROM public.assistant_support_cases WHERE club_id=p_club AND bot_id=bot
 AND chat_id=p_chat AND state='assigned';
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT FROM public.assistant_replies WHERE event_key=p_key) THEN RETURN true; END IF;
 INSERT INTO public.assistant_case_inbound(event_key,case_id) VALUES(p_key,ticket);
 INSERT INTO public.assistant_case_content(event_key,body) VALUES(p_key,p_text);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.assistant_route_inbound(uuid,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_route_inbound(uuid,text,bigint,text) TO service_role;
REVOKE ALL ON FUNCTION public.assistant_set_agent(uuid,uuid,boolean),public.assistant_inbox(uuid),
 public.assistant_case_action(uuid,uuid,text),public.assistant_case_messages(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_set_agent(uuid,uuid,boolean),public.assistant_inbox(uuid),
 public.assistant_case_action(uuid,uuid,text),public.assistant_case_messages(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.assistant_claim_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.assistant_replies; answers jsonb; token uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO job FROM public.assistant_replies
 WHERE club_id=p_club AND split_part(event_key,':',1)=p_bot::text AND state='queued'
 ORDER BY queued_at,event_key LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 -- Never wait on the chat lock while holding a reply lock.
 IF NOT pg_try_advisory_xact_lock(hashtextextended(p_club::text||':'||p_bot||':'||job.chat_id,0))
 THEN RETURN NULL; END IF;
 IF EXISTS (SELECT FROM public.assistant_support_cases c WHERE c.club_id=p_club
   AND c.bot_id=p_bot AND c.chat_id=job.chat_id AND
   (c.state='assigned' OR c.closed_at>=job.queued_at OR EXISTS (
     SELECT FROM public.assistant_case_events e WHERE e.case_id=c.id AND e.action='take'
     AND e.happened_at>=job.queued_at))) THEN
   UPDATE public.assistant_replies SET state='suppressed',finished_at=clock_timestamp()
   WHERE event_key=job.event_key;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 SELECT coalesce(jsonb_agg(a->>'answer' ORDER BY s.ord),'[]'::jsonb) INTO answers
 FROM jsonb_array_elements(job.sources) WITH ORDINALITY AS s(ref,ord)
 JOIN jsonb_array_elements(public.assistant_read_faq(p_club)) a
 ON a->>'locale'=job.locale AND a->'id'=s.ref->'id' AND a->'version'=s.ref->'version'
 AND (CASE WHEN a->'schedule'->>'calendar'='true'
      THEN a->'schedule'->'dayOffset'=s.ref->'dayOffset'
      ELSE NOT (s.ref ? 'dayOffset') END);
 IF NOT EXISTS (SELECT FROM public.clubs WHERE id=p_club AND status='approved')
 OR jsonb_array_length(answers)<>jsonb_array_length(job.sources) THEN
   UPDATE public.assistant_replies SET state='suppressed',finished_at=clock_timestamp()
   WHERE event_key=job.event_key;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 UPDATE public.assistant_replies SET state='sending',attempt=token,claimed_at=clock_timestamp()
 WHERE event_key=job.event_key;
 RETURN jsonb_build_object('key',job.event_key,'state','sending','attempt',token,
 'chatId',job.chat_id,'locale',job.locale,'answers',answers,'needsStaff',job.needs_staff,
 'clarification',job.clarification,'supportOutcome',job.support_outcome);
END $$;

COMMIT;
