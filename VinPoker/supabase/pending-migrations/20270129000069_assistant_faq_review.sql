-- Disable this trigger for rollback. Negative feedback suggests review, never automatic edits.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_faq_review() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NEW.report#>'{feedback,unresolved}' IS NULL THEN RETURN NEW; END IF;
 WITH cited AS (
 SELECT DISTINCT r.event_key,v.article_id,v.revision,v.locale,v.topic
 FROM jsonb_array_elements_text(NEW.report#>'{feedback,unresolved}') k(id)
 JOIN public.assistant_replies r ON r.event_key=k.id AND r.club_id=NEW.club_id
 CROSS JOIN LATERAL jsonb_array_elements(r.sources) s(ref)
 JOIN public.assistant_faq_versions v ON v.club_id=r.club_id AND v.locale=r.locale
 AND v.article_id=s.ref->>'id' AND to_jsonb(v.revision)=s.ref->'version'
 WHERE r.state='accepted' AND v.topic<>'withdraw'
 ), grouped AS (
 SELECT article_id,revision,locale,topic,jsonb_agg(event_key ORDER BY event_key) AS events
 FROM cited GROUP BY article_id,revision,locale,topic
 )
 SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY jsonb_array_length(events) DESC,article_id,locale,revision),'[]')
 INTO result FROM grouped g;
 NEW.report:=NEW.report||jsonb_build_object('faqReview',result);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_faq_review() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_review_candidates BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_faq_review();
COMMIT;
