-- Deploy together with the dispatch gate. On rollback pause automated dispatch
-- and revoke preview/decision grants. Preserve decisions and scheduling guard.
BEGIN;
CREATE TABLE public.assistant_campaign_reviews(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL, club_id uuid NOT NULL,
 reviewer uuid NOT NULL, snapshot jsonb NOT NULL, revision timestamptz NOT NULL,
 send_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL, approved_at timestamptz, rejected_at timestamptz,
 CHECK(approved_at IS NULL OR rejected_at IS NULL)
);
CREATE INDEX assistant_campaign_review_by_post ON public.assistant_campaign_reviews(post_id,approved_at DESC);
ALTER TABLE public.assistant_campaign_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_campaign_reviews FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_campaign_snapshot(p public.marketing_posts)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('post',p.id,'club',p.club_id,'source',p.source_kind,'reference',p.source_ref,
 'creator',p.created_by,'title',p.title,'body',p.body,'media',p.media_urls,'hashtags',p.hashtags,
 'utm',p.utm,'channels',p.channels,'target_versions',(SELECT jsonb_object_agg(i.channel::text,extract(epoch FROM i.updated_at)) FROM public.club_channel_integrations i WHERE i.club_id=p.club_id AND p.channels ? i.channel::text),'targets',(
 SELECT jsonb_object_agg(c.channel::text,c.target_ref) FROM public.club_channel_integrations c
 WHERE c.club_id=p.club_id AND c.enabled AND nullif(btrim(c.target_ref),'') IS NOT NULL
 AND c.channel::text IN ('telegram','facebook') AND p.channels ? c.channel::text))
$$;
REVOKE ALL ON FUNCTION public.assistant_campaign_snapshot(public.marketing_posts) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_campaign_preview(p_club uuid,p_post uuid,p_when timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.marketing_posts; r public.assistant_campaign_reviews; v jsonb;
BEGIN
 SELECT m.* INTO p FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 WHERE m.id=p_post AND c.id=p_club AND c.owner_id=auth.uid() AND c.status='approved'
 AND m.source_kind<>'manual' AND m.status='draft' AND m.created_by IS DISTINCT FROM auth.uid()
 FOR SHARE OF m,c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 v:=public.assistant_campaign_snapshot(p);
 IF jsonb_array_length(p.channels)<1 OR jsonb_typeof(v->'targets') IS DISTINCT FROM 'object'
 OR (SELECT count(*) FROM jsonb_object_keys(v->'targets'))<>jsonb_array_length(p.channels)
 OR p_when<=clock_timestamp() OR NOT isfinite(p_when) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_campaign_reviews(post_id,club_id,reviewer,snapshot,revision,send_at,expires_at)
 VALUES(p.id,p.club_id,auth.uid(),v,p.updated_at,coalesce(p_when,clock_timestamp()),
 least(clock_timestamp()+interval '15 minutes',p_when)) RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;

CREATE FUNCTION public.assistant_campaign_decide(p_club uuid,p_review uuid,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.marketing_posts; r public.assistant_campaign_reviews; outcome jsonb;
BEGIN
 SELECT * INTO r FROM public.assistant_campaign_reviews WHERE id=p_review AND club_id=p_club
 AND reviewer=auth.uid() FOR UPDATE;
 IF NOT FOUND OR p_accept IS NULL THEN RAISE insufficient_privilege; END IF;
 SELECT m.* INTO p FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 WHERE m.id=r.post_id AND c.id=p_club AND c.owner_id=auth.uid() AND c.status='approved'
 AND m.created_by IS DISTINCT FROM auth.uid() FOR UPDATE OF m FOR SHARE OF c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF r.approved_at IS NOT NULL OR r.rejected_at IS NOT NULL THEN
   IF (r.approved_at IS NOT NULL)<>p_accept THEN RAISE invalid_parameter_value; END IF;
   RETURN jsonb_build_object('status','recorded','approved',p_accept);
 END IF;
 IF EXISTS(SELECT FROM public.assistant_campaign_reviews newer WHERE newer.post_id=r.post_id AND newer.created_at>r.created_at)
 OR p.status<>'draft' OR p.updated_at IS DISTINCT FROM r.revision OR clock_timestamp()>=r.expires_at
 OR public.assistant_campaign_snapshot(p) IS DISTINCT FROM r.snapshot THEN RAISE invalid_parameter_value; END IF;
 IF NOT p_accept THEN
   UPDATE public.assistant_campaign_reviews SET rejected_at=clock_timestamp() WHERE id=r.id;
   RETURN jsonb_build_object('status','rejected');
 END IF;
 UPDATE public.assistant_campaign_reviews SET approved_at=clock_timestamp() WHERE id=r.id;
 outcome:=public.marketing_schedule_post(p.id,r.send_at);
 IF outcome->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'campaign scheduling refused'; END IF;
 RETURN outcome;
END $$;

CREATE FUNCTION public.assistant_campaign_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.source_kind IS DISTINCT FROM NEW.source_kind THEN RAISE insufficient_privilege; END IF;
 IF NEW.source_kind='manual' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'draft' THEN RAISE insufficient_privilege; END IF;
   RETURN NEW;
 END IF;
 IF NEW.status='scheduled' THEN
   IF OLD.status<>'draft' OR NOT EXISTS(
    SELECT FROM public.assistant_campaign_reviews r JOIN public.clubs c ON c.id=r.club_id
    WHERE r.post_id=NEW.id AND r.club_id=NEW.club_id AND r.reviewer=auth.uid() AND c.owner_id=r.reviewer
    AND c.status='approved' AND r.revision=OLD.updated_at AND r.approved_at IS NOT NULL
    AND r.expires_at>clock_timestamp() AND r.send_at=NEW.scheduled_at
    AND r.snapshot=public.assistant_campaign_snapshot(NEW))
   THEN RAISE insufficient_privilege; END IF;
   NEW.approved_by:=auth.uid(); SELECT approved_at INTO STRICT NEW.approved_at FROM public.assistant_campaign_reviews
   WHERE post_id=NEW.id AND reviewer=auth.uid() AND send_at=NEW.scheduled_at AND approved_at IS NOT NULL
   ORDER BY approved_at DESC LIMIT 1;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_campaign_guard BEFORE INSERT OR UPDATE ON public.marketing_posts
FOR EACH ROW EXECUTE FUNCTION public.assistant_campaign_guard();

CREATE FUNCTION public.assistant_campaign_can_send(p_post uuid,p_claim timestamptz,p_channel text,p_target text,p_content jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 JOIN public.assistant_campaign_reviews r ON r.post_id=m.id AND r.club_id=m.club_id
 WHERE m.id=p_post AND m.status='processing' AND m.claimed_at=p_claim AND m.source_kind<>'manual'
 AND c.status='approved' AND c.owner_id=r.reviewer AND m.approved_by=r.reviewer
 AND r.approved_at=m.approved_at AND m.scheduled_at=r.send_at AND r.send_at<=statement_timestamp()
 AND r.snapshot=public.assistant_campaign_snapshot(m) AND r.snapshot->'targets'->>p_channel=p_target
 AND m.compliance_status='clean' AND p_content=jsonb_build_object('title',m.title,'body',m.body,
 'media_urls',m.media_urls,'hashtags',m.hashtags,'club_id',m.club_id,'channels',m.channels))
$$;
REVOKE ALL ON FUNCTION public.assistant_campaign_preview(uuid,uuid,timestamptz),
 public.assistant_campaign_decide(uuid,uuid,boolean),public.assistant_campaign_can_send(uuid,timestamptz,text,text,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_preview(uuid,uuid,timestamptz),
 public.assistant_campaign_decide(uuid,uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_can_send(uuid,timestamptz,text,text,jsonb) TO service_role;
COMMIT;
