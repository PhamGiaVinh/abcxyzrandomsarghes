-- Owner2026-11-30: assigned Media may publish directly within their club.
-- SOURCE ONLY: no production apply authorization. Global CMS/roles unchanged.
-- ROLLBACK: HOLD new club publication and keep published rows/memberships.
-- Do not drop published content or restore broader global-role authority.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$ DECLARE actual record; BEGIN
 IF to_regclass('public.club_media') IS NOT NULL
 OR to_regclass('public.club_media_posts') IS NOT NULL
 OR to_regprocedure('public.get_my_club_media_scope_v1()') IS NOT NULL
 OR to_regprocedure('public.media_club_ids(uuid)') IS NOT NULL
 OR to_regprocedure('public.publish_club_media_post_v1(uuid,uuid,text,text,text[])') IS NOT NULL
 OR to_regprocedure('public.get_club_media_posts_v1(uuid,integer)') IS NOT NULL
 OR to_regprocedure('floor_private.club_media_can_manage_v1(uuid)') IS NOT NULL
 OR to_regprocedure('floor_private.club_media_can_publish_v1(uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'club_media_target_already_present' USING ERRCODE='55000';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='floor_private'
 AND pg_get_userbyid(nspowner)='postgres'
 AND NOT has_schema_privilege('authenticated',oid,'CREATE')
 AND NOT has_schema_privilege('anon',oid,'CREATE')) THEN
  RAISE EXCEPTION 'club_media_private_namespace_drift' USING ERRCODE='55000'; END IF;
 -- Without368, the legacy global Media policy can reassign club ownership.
 -- Admit the exact enabled server guard, not merely a migration filename.
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_trigger t ON t.tgfoid=p.oid
 WHERE p.oid=to_regprocedure('floor_private.guard_club_registry_authority_v1()')
 AND pg_get_userbyid(p.proowner)='postgres' AND NOT p.prosecdef
 AND p.proacl::text='{postgres=X/postgres}'
 AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))='b90b7fdf9a38167a4fb7101ea2f49083'
 AND t.tgrelid='public.clubs'::regclass AND t.tgname='club_registry_owner_status_guard_v1'
 AND t.tgenabled='O' AND NOT t.tgisinternal AND t.tgtype=19
 AND pg_get_triggerdef(t.oid,true)='CREATE TRIGGER club_registry_owner_status_guard_v1 BEFORE UPDATE OF owner_id, status ON clubs FOR EACH ROW EXECUTE FUNCTION floor_private.guard_club_registry_authority_v1()') THEN
  RAISE EXCEPTION 'club_media_club_registry_prerequisite_drift' USING ERRCODE='55000'; END IF;
 SELECT md5(pg_get_functiondef(p.oid)) hash,pg_get_userbyid(p.proowner) owner,p.proacl::text acl INTO actual
 FROM pg_proc p WHERE p.oid=to_regprocedure('public.has_role(uuid,public.app_role)');
 IF NOT FOUND OR actual.hash<>'187a79a40c4f51499677e49b6aa4e456' OR actual.owner<>'postgres'
 OR actual.acl IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres,anon=X/postgres}' THEN
  RAISE EXCEPTION 'club_media_role_helper_drift' USING ERRCODE='55000'; END IF;
 IF to_regclass('public.club_floors') IS NULL OR to_regclass('public.clubs') IS NULL THEN
  RAISE EXCEPTION 'club_media_parent_schema_missing' USING ERRCODE='55000'; END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS public.club_media (
 club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 granted_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(club_id,user_id)
);
ALTER TABLE public.club_media OWNER TO postgres;
CREATE INDEX IF NOT EXISTS club_media_user_club_v1 ON public.club_media(user_id,club_id);
ALTER TABLE public.club_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_media FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,DELETE ON public.club_media TO authenticated;
GRANT ALL ON public.club_media TO service_role;

CREATE FUNCTION floor_private.club_media_can_manage_v1(p_club_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT (SELECT auth.uid()) IS NOT NULL AND (
 public.has_role((SELECT auth.uid()),'super_admin'::public.app_role)
 OR EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=(SELECT auth.uid())))
$fn$;
ALTER FUNCTION floor_private.club_media_can_manage_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.club_media_can_manage_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION floor_private.club_media_can_manage_v1(uuid) TO authenticated;

CREATE FUNCTION floor_private.club_media_can_publish_v1(p_club_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT (SELECT auth.uid()) IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.status='approved') AND (
 floor_private.club_media_can_manage_v1(p_club_id)
 OR EXISTS(SELECT 1 FROM public.club_media m WHERE m.club_id=p_club_id AND m.user_id=(SELECT auth.uid())))
$fn$;
ALTER FUNCTION floor_private.club_media_can_publish_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.club_media_can_publish_v1(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION floor_private.club_media_can_publish_v1(uuid) TO authenticated;

CREATE POLICY club_media_scoped_read_v1 ON public.club_media FOR SELECT TO authenticated
 USING(user_id=(SELECT auth.uid()) OR floor_private.club_media_can_manage_v1(club_id));
CREATE POLICY club_media_scoped_grant_v1 ON public.club_media FOR INSERT TO authenticated
 WITH CHECK(granted_by=(SELECT auth.uid()) AND floor_private.club_media_can_manage_v1(club_id));
CREATE POLICY club_media_scoped_revoke_v1 ON public.club_media FOR DELETE TO authenticated
 USING(floor_private.club_media_can_manage_v1(club_id));

CREATE TABLE IF NOT EXISTS public.club_media_posts (
 id uuid PRIMARY KEY,
 club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
 author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200 AND title=btrim(title)),
 body text NOT NULL CHECK(length(body)<=20000 AND body=btrim(body)),
 media_paths text[] NOT NULL DEFAULT '{}' CHECK(cardinality(media_paths)<=8),
 published_at timestamptz NOT NULL DEFAULT now(),
 CHECK(length(body)>0 OR cardinality(media_paths)>0)
);
ALTER TABLE public.club_media_posts OWNER TO postgres;
CREATE INDEX IF NOT EXISTS club_media_posts_latest_v1 ON public.club_media_posts(club_id,published_at DESC,id DESC);
ALTER TABLE public.club_media_posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_media_posts FROM PUBLIC,anon,authenticated;
GRANT SELECT(id,club_id,title,body,media_paths,published_at) ON public.club_media_posts TO anon,authenticated;
GRANT ALL ON public.club_media_posts TO service_role;
CREATE POLICY club_media_posts_public_read_v1 ON public.club_media_posts FOR SELECT TO anon,authenticated
 USING(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=club_id AND c.status='approved'));

CREATE FUNCTION public.get_my_club_media_scope_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid(); result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('club_id',c.id,'name',c.name,
 'can_publish',floor_private.club_media_can_publish_v1(c.id),
 'can_photos',true,'can_manage_members',floor_private.club_media_can_manage_v1(c.id)) ORDER BY c.name,c.id),'[]'::jsonb)
 INTO result FROM public.clubs c WHERE c.status='approved' AND (floor_private.club_media_can_publish_v1(c.id)
 OR EXISTS(SELECT 1 FROM public.club_floors f WHERE f.club_id=c.id AND f.user_id=actor));
 RETURN jsonb_build_object('version',1,'clubs',result);
END $fn$;
ALTER FUNCTION public.get_my_club_media_scope_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_club_media_scope_v1() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_club_media_scope_v1() TO authenticated;

CREATE FUNCTION public.media_club_ids(_user_id uuid) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF auth.uid() IS NULL OR _user_id IS DISTINCT FROM auth.uid() THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT c.id FROM public.clubs c WHERE floor_private.club_media_can_publish_v1(c.id);
END $fn$;
ALTER FUNCTION public.media_club_ids(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.media_club_ids(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.media_club_ids(uuid) TO authenticated;

CREATE FUNCTION public.publish_club_media_post_v1(p_club_id uuid,p_post_id uuid,p_title text,p_body text,p_media_paths text[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid(); saved public.club_media_posts%ROWTYPE;
 clean_title text:=btrim(p_title); clean_body text:=btrim(p_body); media_path text; prefix text;
BEGIN
 IF actor IS NULL OR NOT floor_private.club_media_can_publish_v1(p_club_id) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_post_id IS NULL OR p_title IS NULL OR p_body IS NULL OR p_media_paths IS NULL
 OR length(clean_title) NOT BETWEEN 1 AND 200 OR length(clean_body)>20000
 OR cardinality(p_media_paths)>8 OR (length(clean_body)=0 AND cardinality(p_media_paths)=0)
 OR cardinality(p_media_paths)<>(SELECT count(DISTINCT x) FROM unnest(p_media_paths) x) THEN
  RAISE EXCEPTION 'invalid publication' USING ERRCODE='22023'; END IF;
 SELECT * INTO saved FROM public.club_media_posts WHERE id=p_post_id FOR UPDATE;
 IF NOT FOUND THEN
  prefix:=p_club_id::text||'/'||p_post_id::text||'/';
  FOREACH media_path IN ARRAY p_media_paths LOOP
   IF media_path IS NULL OR left(media_path,length(prefix))<>prefix
   OR substring(media_path FROM length(prefix)+1) !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|jpeg|png|webp)$'
   THEN RAISE EXCEPTION 'invalid club publication image path' USING ERRCODE='22023'; END IF;
   PERFORM 1 FROM storage.objects o WHERE o.bucket_id='club-media-posts' AND o.name=media_path
    AND o.metadata->>'mimetype' IN ('image/jpeg','image/png','image/webp')
    AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,12}$' THEN (o.metadata->>'size')::bigint ELSE 0 END BETWEEN 1 AND 5242880 FOR SHARE;
   IF NOT FOUND THEN
    RAISE EXCEPTION 'unverified club publication image' USING ERRCODE='22023'; END IF;
  END LOOP;
  INSERT INTO public.club_media_posts(id,club_id,author_id,title,body,media_paths)
   VALUES(p_post_id,p_club_id,actor,clean_title,clean_body,p_media_paths)
   ON CONFLICT(id) DO NOTHING RETURNING * INTO saved;
  IF NOT FOUND THEN SELECT * INTO STRICT saved FROM public.club_media_posts WHERE id=p_post_id FOR UPDATE; END IF;
 END IF;
 IF saved.club_id<>p_club_id OR saved.author_id IS DISTINCT FROM actor THEN
  RAISE EXCEPTION 'publication scope conflict' USING ERRCODE='42501'; END IF;
 IF saved.title<>clean_title OR saved.body<>clean_body OR saved.media_paths IS DISTINCT FROM p_media_paths THEN
  RAISE EXCEPTION 'publication intent conflict' USING ERRCODE='22023'; END IF;
 -- Lock waits must not retain authority that was withdrawn while waiting.
 IF NOT floor_private.club_media_can_publish_v1(p_club_id) THEN
  RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',saved.id,'club_id',saved.club_id,'title',saved.title,'body',saved.body,
 'media_paths',saved.media_paths,'published_at',saved.published_at);
END $fn$;
ALTER FUNCTION public.publish_club_media_post_v1(uuid,uuid,text,text,text[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.publish_club_media_post_v1(uuid,uuid,text,text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_club_media_post_v1(uuid,uuid,text,text,text[]) TO authenticated;

CREATE FUNCTION public.get_club_media_posts_v1(p_club_id uuid,p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE posts jsonb;
BEGIN
 IF p_club_id IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
  RAISE EXCEPTION 'invalid club publication read' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'club_id',p.club_id,'title',p.title,'body',p.body,
 'media_paths',p.media_paths,'published_at',p.published_at) ORDER BY p.published_at DESC,p.id DESC),'[]'::jsonb)
 INTO posts FROM (SELECT id,club_id,title,body,media_paths,published_at FROM public.club_media_posts
 WHERE club_id=p_club_id ORDER BY published_at DESC,id DESC LIMIT p_limit) p;
 RETURN jsonb_build_object('version',1,'club_id',p_club_id,'posts',posts);
END $fn$;
ALTER FUNCTION public.get_club_media_posts_v1(uuid,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_club_media_posts_v1(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_club_media_posts_v1(uuid,integer) TO anon,authenticated,service_role;
COMMIT;
