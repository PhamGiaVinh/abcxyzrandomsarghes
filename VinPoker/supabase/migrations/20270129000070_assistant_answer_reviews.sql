-- Revoke the RPC to roll back. Retain human decisions independently of daily reports.
BEGIN;
CREATE TABLE public.assistant_answer_reviews(
 event_key text PRIMARY KEY REFERENCES public.assistant_replies(event_key),
 reviewer uuid NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 verdict text NOT NULL CHECK(verdict IN ('incorrect','incomplete','correct'))
);
ALTER TABLE public.assistant_answer_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_answer_reviews FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_review_answer(p_club uuid,p_event text,p_verdict text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sources jsonb; articles jsonb; lang text; decision public.assistant_answer_reviews;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT r.sources,r.locale INTO sources,lang FROM public.assistant_replies r
 WHERE r.event_key=p_event AND r.club_id=p_club AND r.state='accepted' AND r.finished_at IS NOT NULL
 AND NOT r.needs_staff AND r.clarification IS NULL AND r.support_outcome IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT jsonb_agg(jsonb_build_object('id',v.article_id,'version',v.revision,'answer',v.answer) ORDER BY s.ord)
 INTO articles FROM jsonb_array_elements(sources) WITH ORDINALITY s(ref,ord)
 JOIN public.assistant_faq_versions v ON v.club_id=p_club AND v.locale=lang AND v.article_id=s.ref->>'id'
 AND to_jsonb(v.revision)=s.ref->'version' AND v.topic<>'withdraw';
 IF articles IS NULL OR jsonb_array_length(articles)<>jsonb_array_length(sources) THEN RAISE invalid_parameter_value; END IF;
 IF p_verdict IS NOT NULL THEN
   INSERT INTO public.assistant_answer_reviews(event_key,reviewer,verdict) VALUES(p_event,auth.uid(),p_verdict)
   ON CONFLICT DO NOTHING;
 END IF;
 SELECT * INTO decision FROM public.assistant_answer_reviews WHERE event_key=p_event;
 IF p_verdict IS NOT NULL AND (decision.reviewer IS DISTINCT FROM auth.uid() OR decision.verdict IS DISTINCT FROM p_verdict)
 THEN RAISE serialization_failure; END IF;
 RETURN jsonb_build_object('club',p_club,'event',p_event,'locale',lang,'articles',articles,
 'verdict',decision.verdict,'reviewedAt',decision.reviewed_at);
END $$;
REVOKE ALL ON FUNCTION public.assistant_review_answer(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_review_answer(uuid,text,text) TO authenticated;
COMMIT;
