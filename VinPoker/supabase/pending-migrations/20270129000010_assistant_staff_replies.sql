-- To disable, stop staff intake and workers, reconcile outstanding sends,
-- then revoke the send/claim/finish grants. Keep case receipts and guards.
BEGIN;
CREATE TABLE public.assistant_staff_outbox(
 request_id uuid PRIMARY KEY,
 case_id uuid NOT NULL REFERENCES public.assistant_support_cases(id),
 actor uuid NOT NULL, queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','unknown','suppressed')),
 attempt uuid, claimed_at timestamptz, finished_at timestamptz, message_id bigint,
 CHECK ((state='accepted')=(message_id IS NOT NULL))
);
CREATE INDEX assistant_staff_timeline ON public.assistant_staff_outbox(case_id,queued_at,request_id);
CREATE UNIQUE INDEX assistant_staff_one_sender ON public.assistant_staff_outbox(case_id) WHERE state='sending';
CREATE TABLE public.assistant_staff_content(
 request_id uuid PRIMARY KEY REFERENCES public.assistant_staff_outbox(request_id),
 body text NOT NULL
);
ALTER TABLE public.assistant_staff_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_staff_content ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_staff_outbox,public.assistant_staff_content FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_staff_send(p_club uuid,p_case uuid,p_request uuid,p_text text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior text;
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 PERFORM 1 FROM public.assistant_support_cases WHERE id=p_case AND club_id=p_club
   AND state='assigned' AND assigned_to=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'assigned agent required' USING ERRCODE='42501'; END IF;
 -- Bound UTF-16 size even for supplementary characters.
 IF p_text IS NULL OR p_text !~ '[^[:space:]]' OR length(p_text)>4096 OR
    length(p_text)+regexp_count(p_text,U&'[\+010000-\+10FFFF]')>4096
 THEN RAISE EXCEPTION 'invalid message' USING ERRCODE='22023'; END IF;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor)
 VALUES(p_request,p_case,auth.uid()) ON CONFLICT DO NOTHING;
 IF FOUND THEN
   INSERT INTO public.assistant_staff_content VALUES(p_request,p_text);
   RETURN 'queued';
 END IF;
 SELECT o.state INTO prior FROM public.assistant_staff_outbox o JOIN public.assistant_staff_content m USING(request_id)
 WHERE o.request_id=p_request AND o.case_id=p_case AND o.actor=auth.uid() AND m.body=p_text;
 IF NOT FOUND THEN RAISE EXCEPTION 'request conflict' USING ERRCODE='23505'; END IF;
 RETURN prior;
END $$;

CREATE FUNCTION public.assistant_staff_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.state='assigned' AND (NEW.state<>'assigned' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to) THEN
   IF EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=OLD.id AND state='sending')
   THEN RAISE EXCEPTION 'delivery in progress' USING ERRCODE='55P03'; END IF;
   UPDATE public.assistant_staff_outbox SET state='suppressed',finished_at=clock_timestamp()
   WHERE case_id=OLD.id AND state='queued';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assistant_staff_transition BEFORE UPDATE OF state,assigned_to ON public.assistant_support_cases
 FOR EACH ROW EXECUTE FUNCTION public.assistant_staff_transition();
REVOKE ALL ON FUNCTION public.assistant_staff_transition() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_claim_staff_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ticket public.assistant_support_cases; job public.assistant_staff_outbox;
 message text; token uuid:=gen_random_uuid();
BEGIN
 SELECT c.* INTO ticket FROM public.assistant_support_cases c
 JOIN public.assistant_staff_outbox o ON o.case_id=c.id
 WHERE c.club_id=p_club AND c.bot_id=p_bot AND c.state='assigned' AND o.state='queued'
 AND NOT EXISTS(SELECT FROM public.assistant_staff_outbox x WHERE x.case_id=c.id AND x.state='sending')
 ORDER BY o.queued_at,o.request_id LIMIT 1 FOR UPDATE OF c SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO job FROM public.assistant_staff_outbox WHERE case_id=ticket.id AND state='queued'
 ORDER BY queued_at,request_id LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=ticket.id AND state='sending')
 THEN RETURN NULL; END IF;
 SELECT body INTO message FROM public.assistant_staff_content WHERE request_id=job.request_id;
 IF message IS NULL OR ticket.assigned_to IS DISTINCT FROM job.actor OR NOT EXISTS(
    SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='approved' AND
    (c.owner_id=job.actor OR EXISTS(SELECT FROM public.assistant_agents a
      JOIN public.club_cashiers cc USING(club_id,user_id)
      WHERE a.club_id=c.id AND a.user_id=job.actor AND a.granted_by=c.owner_id AND a.granted_at<=job.queued_at)))
 THEN
   UPDATE public.assistant_staff_outbox SET state='suppressed',finished_at=clock_timestamp()
   WHERE request_id=job.request_id;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 UPDATE public.assistant_staff_outbox SET state='sending',claimed_at=clock_timestamp(),attempt=token
 WHERE request_id=job.request_id;
 RETURN jsonb_build_object('state','sending','key',job.request_id,'chatId',ticket.chat_id,
   'text',message,'attempt',token,'botId',p_bot);
END $$;

CREATE FUNCTION public.assistant_finish_staff_reply(p_club uuid,p_key uuid,p_attempt uuid,p_message bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_message<=0 THEN RAISE EXCEPTION 'invalid receipt'; END IF;
 UPDATE public.assistant_staff_outbox o SET state=CASE WHEN p_message IS NULL THEN 'unknown' ELSE 'accepted' END,
 message_id=p_message,finished_at=clock_timestamp()
 FROM public.assistant_support_cases c WHERE c.id=o.case_id AND c.club_id=p_club
 AND o.request_id=p_key AND o.attempt=p_attempt AND o.state='sending';
 IF NOT FOUND THEN RAISE EXCEPTION 'attempt mismatch'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assistant_case_messages(p_club uuid,p_case uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.assistant_check_agent(p_club);
 PERFORM 1 FROM public.assistant_support_cases WHERE club_id=p_club AND id=p_case AND state='assigned'
 AND assigned_to=auth.uid() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'take case first' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('at',ts,'text',body,'direction',direction,'state',state)
 ORDER BY ts,k),'[]'::jsonb) FROM (
   SELECT i.received_at ts,i.event_key k,p.body,'customer' direction,'received' state
   FROM public.assistant_case_inbound i JOIN public.assistant_case_content p USING(event_key) WHERE i.case_id=p_case
   UNION ALL
   SELECT o.queued_at,o.request_id::text,m.body,'staff',o.state
   FROM public.assistant_staff_outbox o JOIN public.assistant_staff_content m USING(request_id) WHERE o.case_id=p_case
 ) history);
END $$;
REVOKE ALL ON FUNCTION public.assistant_staff_send(uuid,uuid,uuid,text),
 public.assistant_claim_staff_reply(uuid,bigint),public.assistant_finish_staff_reply(uuid,uuid,uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_staff_send(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_claim_staff_reply(uuid,bigint),
 public.assistant_finish_staff_reply(uuid,uuid,uuid,bigint) TO service_role;
COMMIT;
