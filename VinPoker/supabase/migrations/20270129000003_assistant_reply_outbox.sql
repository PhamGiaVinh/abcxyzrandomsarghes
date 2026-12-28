-- Stop the worker and revoke the three RPC grants for rollback. Preserve
-- accepted, unknown and in-flight evidence. Never replay an ambiguous send.
BEGIN;
CREATE TABLE public.assistant_replies (
 event_key text PRIMARY KEY CHECK (event_key ~ '^[1-9][0-9]{0,15}:[0-9]{1,16}$'),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 chat_id bigint NOT NULL CHECK (chat_id BETWEEN 1 AND 9007199254740991),
 locale text NOT NULL CHECK (locale IN ('vi','en','zh-CN','ja','ko','th')),
 sources jsonb NOT NULL CHECK (jsonb_typeof(sources)='array' AND jsonb_array_length(sources)<=5),
 needs_staff boolean NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','suppressed','accepted','unknown')),
 queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 claimed_at timestamptz, attempt uuid, finished_at timestamptz, message_id bigint,
 CHECK (needs_staff OR jsonb_array_length(sources)>0),
 CHECK ((state='accepted')=(message_id IS NOT NULL))
);
CREATE INDEX assistant_reply_pending ON public.assistant_replies
 (club_id,split_part(event_key,':',1),queued_at,event_key) WHERE state='queued';
ALTER TABLE public.assistant_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_replies FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_queue_reply(p_club uuid,p_key text,p_chat bigint,p_locale text,p_sources jsonb,p_staff boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT FROM jsonb_array_elements(p_sources) s WHERE
   s IS DISTINCT FROM jsonb_build_object('id',s->>'id','version',s->'version')
   OR s->>'id' IS NULL OR jsonb_typeof(s->'version') IS DISTINCT FROM 'number')
 THEN RAISE EXCEPTION 'invalid source'; END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff)
 VALUES(p_key,p_club,p_chat,p_locale,p_sources,p_staff) ON CONFLICT DO NOTHING;
 IF NOT FOUND AND NOT EXISTS (SELECT FROM public.assistant_replies
 WHERE event_key=p_key AND club_id=p_club AND chat_id=p_chat)
 THEN RAISE EXCEPTION 'scope conflict' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION public.assistant_claim_reply(p_club uuid,p_bot bigint)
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
 ON a->>'locale'=job.locale AND a->'id'=s.ref->'id' AND a->'version'=s.ref->'version';
 IF NOT EXISTS (SELECT FROM public.clubs WHERE id=p_club AND status='approved')
 OR jsonb_array_length(answers)<>jsonb_array_length(job.sources) THEN
   UPDATE public.assistant_replies SET state='suppressed',finished_at=clock_timestamp()
   WHERE event_key=job.event_key;
   RETURN jsonb_build_object('state','suppressed');
 END IF;
 UPDATE public.assistant_replies SET state='sending',attempt=token,claimed_at=clock_timestamp()
 WHERE event_key=job.event_key;
 RETURN jsonb_build_object('key',job.event_key,'state','sending','attempt',token,
 'chatId',job.chat_id,'locale',job.locale,'answers',answers,'needsStaff',job.needs_staff);
END $$;

CREATE FUNCTION public.assistant_finish_reply(p_club uuid,p_key text,p_attempt uuid,p_message bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_message<=0 THEN RAISE EXCEPTION 'invalid receipt'; END IF;
 UPDATE public.assistant_replies SET finished_at=clock_timestamp(),message_id=p_message,
 state=CASE WHEN p_message IS NULL THEN 'unknown' ELSE 'accepted' END
 WHERE club_id=p_club AND event_key=p_key AND state='sending' AND attempt=p_attempt;
 IF NOT FOUND THEN RAISE EXCEPTION 'attempt mismatch'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean),
 public.assistant_claim_reply(uuid,bigint), public.assistant_finish_reply(uuid,text,uuid,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_queue_reply(uuid,text,bigint,text,jsonb,boolean),
 public.assistant_claim_reply(uuid,bigint), public.assistant_finish_reply(uuid,text,uuid,bigint)
 TO service_role;
COMMIT;
