-- Keep only approved source references while waiting for a tournament name.
-- Revoke both RPCs after disabling the consumer to roll back. Preserve history.
BEGIN;
ALTER TABLE public.assistant_replies ADD COLUMN candidate_refs jsonb
 CHECK (candidate_refs IS NULL OR (clarification IS NOT DISTINCT FROM 'event'
   AND jsonb_typeof(candidate_refs)='array' AND jsonb_array_length(candidate_refs) BETWEEN 2 AND 20));
CREATE INDEX assistant_recent_by_chat ON public.assistant_replies
 (club_id,chat_id,split_part(event_key,':',1),queued_at DESC,event_key DESC);

CREATE FUNCTION public.assistant_options_reply(
 p_club uuid,p_key text,p_chat bigint,p_locale text,p_kind text,p_options jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_kind IS DISTINCT FROM 'event' OR p_options IS NULL OR EXISTS (
   SELECT FROM jsonb_array_elements(p_options) s WHERE
     s IS DISTINCT FROM jsonb_build_object('id',s->>'id','version',s->'version')
     OR s->>'id' IS NULL OR jsonb_typeof(s->'version') IS DISTINCT FROM 'number'
 ) THEN RAISE EXCEPTION 'invalid clarification options'; END IF;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,clarification,candidate_refs)
 VALUES(p_key,p_club,p_chat,p_locale,'[]',false,p_kind,p_options) ON CONFLICT DO NOTHING;
 IF NOT FOUND AND NOT EXISTS (SELECT FROM public.assistant_replies
 WHERE event_key=p_key AND club_id=p_club AND chat_id=p_chat)
 THEN RAISE EXCEPTION 'scope conflict' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION public.assistant_pending_question(
 p_club uuid,p_bot bigint,p_chat bigint,p_message bigint,p_parent bigint
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH latest AS MATERIALIZED (
  SELECT * FROM public.assistant_replies
  WHERE club_id=p_club AND chat_id=p_chat AND split_part(event_key,':',1)=p_bot::text
  ORDER BY queued_at DESC,event_key DESC LIMIT 1
 ), pending AS (
  SELECT * FROM latest
  WHERE state='accepted' AND clarification='event' AND candidate_refs IS NOT NULL
  AND finished_at>statement_timestamp()-interval '30 minutes'
  AND message_id<p_message AND (p_parent IS NULL OR p_parent=message_id)
 )
 SELECT jsonb_build_object('clubId',p_club,'locale',p.locale,'options',jsonb_agg(
    ref || jsonb_build_object('name',t.name)))
 FROM pending p
 CROSS JOIN LATERAL jsonb_array_elements(p.candidate_refs) ref
 JOIN jsonb_array_elements(public.assistant_read_faq(p_club)) article
 ON article->'id'=ref->'id' AND article->'version'=ref->'version' AND article->>'locale'=p.locale
 JOIN public.tournaments t ON t.club_id=p_club AND t.id=(article->'schedule'->>'id')::uuid
 GROUP BY p.locale,p.candidate_refs
 HAVING count(*)=jsonb_array_length(p.candidate_refs)
 AND count(DISTINCT ref->>'id')=count(*)
$$;
REVOKE ALL ON FUNCTION public.assistant_options_reply(uuid,text,bigint,text,text,jsonb),
 public.assistant_pending_question(uuid,bigint,bigint,bigint,bigint)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_options_reply(uuid,text,bigint,text,text,jsonb),
 public.assistant_pending_question(uuid,bigint,bigint,bigint,bigint) TO service_role;
COMMIT;
