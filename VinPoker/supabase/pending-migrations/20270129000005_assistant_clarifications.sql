-- Stop intake and dispatch before rollback. Revoke assistant_clarify_reply,
-- retain clarification history, and drain queued clarification rows with a
-- compatible worker before reverting the application.
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS (
   SELECT FROM pg_constraint WHERE conrelid='public.assistant_replies'::regclass
   AND conname='assistant_replies_check'
   AND pg_get_constraintdef(oid)='CHECK ((needs_staff OR (jsonb_array_length(sources) > 0)))'
 ) THEN RAISE EXCEPTION 'assistant reply contract drift'; END IF;
END $$;
ALTER TABLE public.assistant_replies
 ADD COLUMN clarification text,
 DROP CONSTRAINT assistant_replies_check,
 ADD CONSTRAINT assistant_reply_kind CHECK (
   (clarification IS NULL AND (needs_staff OR jsonb_array_length(sources)>0))
   OR (clarification IS NOT NULL AND clarification IN ('event','flight')
       AND NOT needs_staff AND sources='[]'::jsonb)
 );

CREATE FUNCTION public.assistant_clarify_reply(p_club uuid,p_key text,p_chat bigint,p_locale text,p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,clarification)
 VALUES(p_key,p_club,p_chat,p_locale,'[]',false,p_kind) ON CONFLICT DO NOTHING;
 IF NOT FOUND AND NOT EXISTS (SELECT FROM public.assistant_replies
 WHERE event_key=p_key AND club_id=p_club AND chat_id=p_chat)
 THEN RAISE EXCEPTION 'scope conflict' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.assistant_clarify_reply(uuid,text,bigint,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_clarify_reply(uuid,text,bigint,text,text) TO service_role;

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
 'chatId',job.chat_id,'locale',job.locale,'answers',answers,'needsStaff',job.needs_staff,
 'clarification',job.clarification);
END $$;

COMMIT;
