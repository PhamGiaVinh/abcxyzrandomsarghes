-- Rollback by revoking the reader. Retain historical reviews and their protection.
BEGIN;
CREATE INDEX assistant_campaign_decisions_by_club ON public.assistant_campaign_reviews
 (club_id, (coalesce(approved_at,rejected_at)) DESC, id DESC)
 WHERE approved_at IS NOT NULL OR rejected_at IS NOT NULL;

CREATE FUNCTION public.assistant_preserve_campaign_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.approved_at IS NOT NULL OR OLD.rejected_at IS NOT NULL
 OR (to_jsonb(NEW)-'approved_at'-'rejected_at') IS DISTINCT FROM (to_jsonb(OLD)-'approved_at'-'rejected_at')
 OR num_nonnulls(NEW.approved_at,NEW.rejected_at)<>1
 THEN RAISE insufficient_privilege; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_preserve_campaign_decision() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_preserve_campaign_decision BEFORE UPDATE OR DELETE ON public.assistant_campaign_reviews
FOR EACH ROW EXECUTE FUNCTION public.assistant_preserve_campaign_decision();

CREATE FUNCTION public.assistant_campaign_history(p_club uuid,p_before uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz;
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 IF p_before IS NOT NULL THEN
   SELECT coalesce(approved_at,rejected_at) INTO cutoff FROM public.assistant_campaign_reviews
   WHERE id=p_before AND club_id=p_club;
   IF cutoff IS NULL THEN RAISE invalid_parameter_value; END IF;
 END IF;
 RETURN (WITH page AS (
   SELECT r.*,coalesce(approved_at,rejected_at) AS decided
   FROM public.assistant_campaign_reviews r
   WHERE club_id=p_club AND (approved_at IS NOT NULL OR rejected_at IS NOT NULL)
   AND (p_before IS NULL OR (coalesce(approved_at,rejected_at),id)<(cutoff,p_before))
   ORDER BY decided DESC,id DESC LIMIT 11
 ), visible AS (SELECT * FROM page ORDER BY decided DESC,id DESC LIMIT 10)
 SELECT jsonb_build_object('club',p_club,'more',(SELECT count(*) FROM page)>10,
 'items',coalesce(jsonb_agg(jsonb_build_object(
   'id',id,'club_id',club_id,'post_id',post_id,'revision',revision,'reviewer',reviewer,
   'send_at',send_at,'expires_at',expires_at,'decided',decided,'approved',approved_at IS NOT NULL,
   'snapshot',snapshot-'target_versions'-'reference'-'utm'
 ) ORDER BY decided DESC,id DESC),'[]'::jsonb)) FROM visible);
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_history(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_history(uuid,uuid) TO authenticated;
COMMIT;
