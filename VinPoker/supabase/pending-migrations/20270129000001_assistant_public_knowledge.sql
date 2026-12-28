-- Additive, server-only FAQ projection. Roll back access by revoking both
-- RPC grants below, retaining approved history and its attribution.
BEGIN;
CREATE TABLE public.assistant_faq_versions (
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 article_id text NOT NULL CHECK (length(btrim(article_id)) BETWEEN 1 AND 128),
 locale text NOT NULL CHECK (locale IN ('vi','en','zh-CN','ja','ko','th')),
 revision integer NOT NULL CHECK (revision > 0),
 approved_by uuid NOT NULL,
 approved_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 topic text NOT NULL CHECK (topic IN ('schedule','policy','menu','transport','room','withdraw')),
 questions text[], answer text, expires_at timestamptz,
 tournament_id uuid, starts_at timestamptz,
 PRIMARY KEY (club_id,article_id,locale,revision),
 CHECK (topic='withdraw' OR (questions IS NOT NULL AND cardinality(questions) BETWEEN 1 AND 30
   AND array_ndims(questions)=1 AND array_position(questions,NULL) IS NULL
   AND answer IS NOT NULL AND length(btrim(answer)) BETWEEN 1 AND 3500
   AND expires_at IS NOT NULL AND isfinite(expires_at) AND expires_at>approved_at)),
 CHECK (topic<>'schedule' OR (tournament_id IS NOT NULL AND starts_at IS NOT NULL AND isfinite(starts_at)))
);
ALTER TABLE public.assistant_faq_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_faq_versions FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.assistant_publish_faq(
 p_club uuid,p_article text,p_locale text,p_expected integer,p_topic text,
 p_questions text[],p_answer text,p_expires timestamptz,
 p_tournament uuid DEFAULT NULL,p_start timestamptz DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); current_revision integer;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(max(revision),0) INTO current_revision FROM public.assistant_faq_versions
 WHERE club_id=p_club AND article_id=p_article AND locale=p_locale;
 IF p_expected IS DISTINCT FROM current_revision THEN
   RAISE EXCEPTION 'refresh FAQ revision' USING ERRCODE='40001';
 END IF;
 IF p_topic='schedule' AND NOT EXISTS (
   SELECT FROM public.tournaments WHERE club_id=p_club AND id=p_tournament
   AND start_time=p_start AND start_time>statement_timestamp()
   AND status::text='scheduled' AND deleted_at IS NULL
 ) THEN RAISE EXCEPTION 'schedule unavailable'; END IF;
 IF EXISTS (SELECT FROM unnest(p_questions) q WHERE length(btrim(q)) NOT BETWEEN 1 AND 512)
 THEN RAISE EXCEPTION 'invalid question'; END IF;
 INSERT INTO public.assistant_faq_versions
 (club_id,article_id,locale,revision,approved_by,topic,questions,answer,expires_at,tournament_id,starts_at)
 VALUES(p_club,p_article,p_locale,current_revision+1,actor,p_topic,p_questions,p_answer,p_expires,p_tournament,p_start);
 RETURN current_revision+1;
END $$;
REVOKE ALL ON FUNCTION public.assistant_publish_faq(uuid,text,text,integer,text,text[],text,timestamptz,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_publish_faq(uuid,text,text,integer,text,text[],text,timestamptz,uuid,timestamptz) TO authenticated;

CREATE FUNCTION public.assistant_read_faq(p_club uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH latest AS (
 SELECT DISTINCT ON (article_id,locale) * FROM public.assistant_faq_versions
 WHERE club_id=p_club ORDER BY article_id,locale,revision DESC
 )
 SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'clubId',club_id,'id',article_id,'locale',locale,'version',revision,
 'topic',topic,'questions',questions,'answer',answer,'visibility','public',
 'approvedAt',floor(extract(epoch FROM approved_at)*1000),
 'validFrom',floor(extract(epoch FROM approved_at)*1000),
 'validUntil',floor(extract(epoch FROM expires_at)*1000),
 'schedule',CASE WHEN topic='schedule' THEN jsonb_build_object('id',tournament_id,'startTime',starts_at) END
 )) ORDER BY article_id,locale),'[]'::jsonb)
 FROM latest WHERE topic<>'withdraw' AND expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION public.assistant_read_faq(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_read_faq(uuid) TO service_role;
COMMIT;
