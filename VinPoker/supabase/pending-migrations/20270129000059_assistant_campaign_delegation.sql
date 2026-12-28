-- Rollback: revoke delegation writes, revoke all live delegations and keep
-- the dispatch guard, decision history and existing manual posting path.
BEGIN;
CREATE TABLE public.assistant_campaign_delegations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), club_id uuid NOT NULL, reviewer uuid NOT NULL,
 granted_by uuid NOT NULL, granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_at timestamptz, reason text, CHECK(reviewer<>granted_by),
 CHECK((revoked_at IS NULL)=(reason IS NULL))
);
CREATE UNIQUE INDEX assistant_campaign_one_grant ON public.assistant_campaign_delegations(club_id,reviewer)
 WHERE revoked_at IS NULL;
ALTER TABLE public.assistant_campaign_delegations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_campaign_delegations FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.assistant_campaign_reviews ADD COLUMN delegation uuid REFERENCES public.assistant_campaign_delegations(id);

CREATE FUNCTION public.assistant_campaign_end_grant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='clubs' THEN
  UPDATE public.assistant_campaign_delegations SET revoked_at=clock_timestamp(),reason='owner_changed'
  WHERE club_id=OLD.id AND revoked_at IS NULL;
 ELSE
  UPDATE public.assistant_campaign_delegations SET revoked_at=clock_timestamp(),reason='membership_removed'
  WHERE club_id=OLD.club_id AND reviewer=OLD.user_id AND revoked_at IS NULL;
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_end_grant() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_campaign_owner_change AFTER UPDATE OF owner_id ON public.clubs
 FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id) EXECUTE FUNCTION public.assistant_campaign_end_grant();
CREATE TRIGGER assistant_campaign_member_removed AFTER DELETE OR UPDATE OF club_id,user_id ON public.club_marketers
 FOR EACH ROW EXECUTE FUNCTION public.assistant_campaign_end_grant();

CREATE FUNCTION public.assistant_campaign_delegates(p_club uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved')
 THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_object_agg(reviewer::text,id),'{}') FROM public.assistant_campaign_delegations
 WHERE club_id=p_club AND granted_by=auth.uid() AND revoked_at IS NULL);
END $$;

CREATE FUNCTION public.assistant_campaign_delegate(p_club uuid,p_user uuid,p_grant boolean,p_expected uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); prior uuid;
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=actor AND status='approved' FOR SHARE;
 IF NOT FOUND OR p_user=actor OR p_grant IS NULL THEN RAISE insufficient_privilege; END IF;
 PERFORM 1 FROM public.club_marketers WHERE club_id=p_club AND user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT id INTO prior FROM public.assistant_campaign_delegations WHERE club_id=p_club AND reviewer=p_user AND revoked_at IS NULL FOR UPDATE;
 IF p_expected IS DISTINCT FROM prior THEN RAISE invalid_parameter_value; END IF;
 IF p_grant AND prior IS NULL THEN
   INSERT INTO public.assistant_campaign_delegations(club_id,reviewer,granted_by) VALUES(p_club,p_user,actor);
 ELSIF NOT p_grant AND prior IS NOT NULL THEN
   UPDATE public.assistant_campaign_delegations SET revoked_at=clock_timestamp(),reason='owner_revoked' WHERE id=prior;
 END IF;
 RETURN public.assistant_campaign_delegates(p_club);
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_delegate(uuid,uuid,boolean,uuid),public.assistant_campaign_delegates(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_campaign_delegate(uuid,uuid,boolean,uuid),public.assistant_campaign_delegates(uuid) TO authenticated;

CREATE FUNCTION public.assistant_campaign_authority(p_club uuid,p_actor uuid,p_owner uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE grant_id uuid;
BEGIN
 IF p_actor=p_owner THEN RETURN NULL; END IF;
 SELECT d.id INTO grant_id FROM public.assistant_campaign_delegations d
 JOIN public.club_marketers m ON m.club_id=d.club_id AND m.user_id=d.reviewer
 WHERE d.club_id=p_club AND d.reviewer=p_actor AND d.granted_by=p_owner AND d.revoked_at IS NULL
 FOR SHARE OF m,d;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN grant_id;
END $$;
REVOKE ALL ON FUNCTION public.assistant_campaign_authority(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.assistant_campaign_preview(p_club uuid,p_post uuid,p_when timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.marketing_posts; access_id uuid; r public.assistant_campaign_reviews; v jsonb;
BEGIN
 SELECT m.* INTO p FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 WHERE m.id=p_post AND c.id=p_club AND c.status='approved'
 AND m.source_kind<>'manual' AND m.status='draft' AND m.created_by IS DISTINCT FROM auth.uid()
 FOR SHARE OF m,c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 access_id:=public.assistant_campaign_authority(p_club,auth.uid(),(SELECT owner_id FROM public.clubs WHERE id=p_club));
 v:=public.assistant_campaign_snapshot(p);
 IF jsonb_array_length(p.channels)<1 OR jsonb_typeof(v->'targets') IS DISTINCT FROM 'object'
 OR (SELECT count(*) FROM jsonb_object_keys(v->'targets'))<>jsonb_array_length(p.channels)
 OR p_when<=clock_timestamp() OR NOT isfinite(p_when) THEN RAISE invalid_parameter_value; END IF;
 INSERT INTO public.assistant_campaign_reviews(post_id,club_id,reviewer,snapshot,revision,send_at,expires_at,delegation)
 VALUES(p.id,p.club_id,auth.uid(),v,p.updated_at,coalesce(p_when,clock_timestamp()),
 least(clock_timestamp()+interval '15 minutes',p_when),access_id) RETURNING * INTO r;
 RETURN to_jsonb(r);
END $$;

CREATE OR REPLACE FUNCTION public.assistant_campaign_decide(p_club uuid,p_review uuid,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.marketing_posts; access_id uuid; r public.assistant_campaign_reviews; outcome jsonb;
BEGIN
 SELECT * INTO r FROM public.assistant_campaign_reviews WHERE id=p_review AND club_id=p_club
 AND reviewer=auth.uid() FOR UPDATE;
 IF NOT FOUND OR p_accept IS NULL THEN RAISE insufficient_privilege; END IF;
 SELECT m.* INTO p FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 WHERE m.id=r.post_id AND c.id=p_club AND c.status='approved'
 AND m.created_by IS DISTINCT FROM auth.uid() FOR UPDATE OF m FOR SHARE OF c;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 access_id:=public.assistant_campaign_authority(p_club,auth.uid(),(SELECT owner_id FROM public.clubs WHERE id=p_club));
 IF access_id IS DISTINCT FROM r.delegation THEN RAISE insufficient_privilege; END IF;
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

CREATE OR REPLACE FUNCTION public.assistant_campaign_guard() RETURNS trigger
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
    WHERE r.post_id=NEW.id AND r.club_id=NEW.club_id AND r.reviewer=auth.uid() AND ((r.delegation IS NULL AND c.owner_id=r.reviewer) OR EXISTS(
 SELECT FROM public.assistant_campaign_delegations d JOIN public.club_marketers cm ON cm.club_id=d.club_id AND cm.user_id=d.reviewer
 WHERE d.id=r.delegation AND d.club_id=c.id AND d.reviewer=r.reviewer AND d.granted_by=c.owner_id AND d.revoked_at IS NULL))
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

CREATE OR REPLACE FUNCTION public.assistant_campaign_can_send(p_post uuid,p_claim timestamptz,p_channel text,p_target text,p_content jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM public.marketing_posts m JOIN public.clubs c ON c.id=m.club_id
 JOIN public.assistant_campaign_reviews r ON r.post_id=m.id AND r.club_id=m.club_id
 WHERE m.id=p_post AND m.status='processing' AND m.claimed_at=p_claim AND m.source_kind<>'manual'
 AND c.status='approved' AND ((r.delegation IS NULL AND c.owner_id=r.reviewer) OR EXISTS(
 SELECT FROM public.assistant_campaign_delegations d JOIN public.club_marketers cm ON cm.club_id=d.club_id AND cm.user_id=d.reviewer
 WHERE d.id=r.delegation AND d.club_id=c.id AND d.reviewer=r.reviewer AND d.granted_by=c.owner_id AND d.revoked_at IS NULL)) AND m.approved_by=r.reviewer
 AND r.approved_at=m.approved_at AND m.scheduled_at=r.send_at AND r.send_at<=statement_timestamp()
 AND r.snapshot=public.assistant_campaign_snapshot(m) AND r.snapshot->'targets'->>p_channel=p_target
 AND m.compliance_status='clean' AND p_content=jsonb_build_object('title',m.title,'body',m.body,
 'media_urls',m.media_urls,'hashtags',m.hashtags,'club_id',m.club_id,'channels',m.channels))
$$;

COMMIT;
