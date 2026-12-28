-- Rollback: disable support decisions, revoke the service RPC and retain
-- cases plus the offer/decision trail. Drain acks with a compatible worker.
BEGIN;
ALTER TABLE public.assistant_replies
 ADD COLUMN support_outcome text,
 ADD COLUMN offer_key text REFERENCES public.assistant_replies(event_key),
 DROP CONSTRAINT assistant_reply_kind,
 ADD CONSTRAINT assistant_reply_kind CHECK (
   (support_outcome IS NULL AND offer_key IS NULL AND (
      (clarification IS NULL AND (needs_staff OR jsonb_array_length(sources)>0))
      OR (clarification IS NOT NULL AND clarification IN ('event','flight')
          AND NOT needs_staff AND sources='[]'::jsonb)))
   OR (support_outcome IS NOT NULL AND support_outcome IN ('waiting','declined','unbound')
       AND (support_outcome='unbound')=(offer_key IS NULL)
       AND NOT needs_staff AND sources='[]'::jsonb AND clarification IS NULL)
 );
CREATE UNIQUE INDEX assistant_one_decision ON public.assistant_replies(offer_key)
 WHERE offer_key IS NOT NULL;
CREATE TABLE public.assistant_support_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 bot_id bigint NOT NULL, chat_id bigint NOT NULL,
 offer_key text NOT NULL UNIQUE REFERENCES public.assistant_replies(event_key),
 decision_key text NOT NULL UNIQUE REFERENCES public.assistant_replies(event_key),
 opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','assigned','closed'))
);
CREATE UNIQUE INDEX assistant_active_case ON public.assistant_support_cases(club_id,bot_id,chat_id)
 WHERE state<>'closed';
ALTER TABLE public.assistant_support_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_support_cases FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_support_decision(
 p_club uuid,p_key text,p_chat bigint,p_message bigint,p_parent bigint,p_locale text,p_accept boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE bot text:=split_part(p_key,':',1); last_reply public.assistant_replies;
 outcome text:='unbound'; reference text;
BEGIN
 IF p_accept IS NULL OR p_message IS NULL OR p_message<1 THEN RAISE EXCEPTION 'invalid decision'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_club::text||':'||bot||':'||p_chat::text,0));
 IF EXISTS (SELECT FROM public.assistant_replies WHERE event_key=p_key) THEN
   IF NOT EXISTS (SELECT FROM public.assistant_replies WHERE event_key=p_key AND club_id=p_club AND chat_id=p_chat)
   THEN RAISE EXCEPTION 'scope conflict' USING ERRCODE='42501'; END IF;
   RETURN;
 END IF;
 SELECT * INTO last_reply FROM public.assistant_replies
 WHERE club_id=p_club AND chat_id=p_chat AND split_part(event_key,':',1)=bot
 ORDER BY queued_at DESC,event_key DESC LIMIT 1 FOR UPDATE;
 IF last_reply.state='accepted' AND last_reply.needs_staff AND last_reply.locale=p_locale
 AND last_reply.finished_at>clock_timestamp()-interval '30 minutes'
 AND last_reply.message_id<p_message AND (p_parent IS NULL OR last_reply.message_id=p_parent)
 AND EXISTS (SELECT FROM public.clubs WHERE id=p_club AND status='approved') THEN
   reference:=last_reply.event_key;
   outcome:=CASE WHEN p_accept THEN 'waiting' ELSE 'declined' END;
 END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,support_outcome,offer_key)
 VALUES(p_key,p_club,p_chat,p_locale,'[]',false,outcome,reference);
 IF outcome='waiting' THEN
   INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key)
   VALUES(p_club,bot::bigint,p_chat,reference,p_key)
   ON CONFLICT (club_id,bot_id,chat_id) WHERE state<>'closed' DO NOTHING;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.assistant_support_decision(uuid,text,bigint,bigint,bigint,text,boolean)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_support_decision(uuid,text,bigint,bigint,bigint,text,boolean)
 TO service_role;

CREATE OR REPLACE FUNCTION public.assistant_claim_reply(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job public.assistant_replies; answers jsonb; token uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO job FROM public.assistant_replies
 WHERE club_id=p_club AND split_part(event_key,':',1)=p_bot::text AND state='queued'
 ORDER BY queued_at,event_key LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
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
