-- Club publication images and gallery: additive, exact paths, no Tracker changes.
-- SOURCE ONLY. ROLLBACK: hold publication UI; retain content and narrow policies.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$ DECLARE policies text; membership text; BEGIN
 IF to_regclass('public.tournament_photos') IS NOT NULL OR EXISTS(SELECT 1 FROM storage.buckets WHERE id='club-media-posts')
 OR to_regprocedure('floor_private.club_media_storage_path_v1(text,text,boolean)') IS NOT NULL
 THEN RAISE EXCEPTION 'club_media_storage_target_present' USING ERRCODE='55000'; END IF;
 IF to_regprocedure('floor_private.club_media_can_publish_v1(uuid)') IS NULL
 OR to_regprocedure('public.get_my_club_media_scope_v1()') IS NULL THEN
 RAISE EXCEPTION 'club_media_membership_prerequisite_missing' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('floor_private.club_media_can_publish_v1(uuid)')
 AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))='7a7145b41299d928bc72dd3aa8641c17'
 AND pg_get_userbyid(p.proowner)='postgres' AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}')
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('floor_private.club_media_can_manage_v1(uuid)')
 AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))='13a6a47ced564fb510909f9194b76a92'
 AND pg_get_userbyid(p.proowner)='postgres' AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}') THEN
 RAISE EXCEPTION 'club_media_membership_helper_drift' USING ERRCODE='55000'; END IF;
 SELECT md5(jsonb_build_object('owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text,
 'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'permissive',p.polpermissive,'command',p.polcmd::text,
 'roles',ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END FROM unnest(p.polroles) r ORDER BY 1),
 'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polname)
 FROM pg_policy p WHERE p.polrelid=c.oid))::text) INTO membership FROM pg_class c WHERE c.oid=to_regclass('public.club_media');
 IF membership IS DISTINCT FROM 'd2dbb17ee28fc37696b2294ed257d601' THEN
 RAISE EXCEPTION 'club_media_membership_policy_drift' USING ERRCODE='55000'; END IF;
 SELECT md5(jsonb_agg(jsonb_build_object('name',p.polname,'permissive',p.polpermissive,'command',p.polcmd::text,
 'roles',ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END FROM unnest(p.polroles) r ORDER BY 1),
 'using',replace(pg_get_expr(p.polqual,p.polrelid),chr(13),''),'check',replace(pg_get_expr(p.polwithcheck,p.polrelid),chr(13),'')) ORDER BY p.polname)::text)
 INTO policies FROM pg_policy p WHERE p.polrelid='storage.objects'::regclass;
 -- 52-policy preserved TEST capture; 58-policy production adds the separate,
 -- scoped portrait feature. Neither baseline grants Media a global bucket write.
 IF policies IS NULL OR policies NOT IN ('6719ddd96bda030b00c4891313ca3198','c875ae3232bf2297ccb08c19ed835ae1') THEN
 RAISE EXCEPTION 'club_media_storage_policy_drift' USING ERRCODE='55000'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='tournament-photos' AND public
 AND file_size_limit=5242880 AND allowed_mime_types=ARRAY['image/*']::text[]) THEN
 RAISE EXCEPTION 'club_media_gallery_bucket_drift' USING ERRCODE='55000'; END IF;
END $guard$;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('club-media-posts','club-media-posts',true,5242880,ARRAY['image/jpeg','image/png','image/webp']);
CREATE TABLE IF NOT EXISTS public.tournament_photos(
 id uuid PRIMARY KEY, tournament_id uuid NOT NULL REFERENCES public.tournaments(id),
 storage_path text NOT NULL UNIQUE, uploaded_by uuid NOT NULL REFERENCES auth.users(id),
 photo_url text GENERATED ALWAYS AS ('/storage/v1/object/public/tournament-photos/'||storage_path) STORED,
 sort_order integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.tournament_photos OWNER TO postgres;
ALTER TABLE public.tournament_photos ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS tournament_photos_gallery_v1 ON public.tournament_photos(tournament_id,sort_order,created_at);
REVOKE ALL ON public.tournament_photos FROM PUBLIC,anon,authenticated;
GRANT SELECT(id,tournament_id,storage_path,photo_url,sort_order,created_at) ON public.tournament_photos TO anon,authenticated;
GRANT ALL ON public.tournament_photos TO service_role;
CREATE POLICY club_gallery_public_read_v1 ON public.tournament_photos FOR SELECT TO anon,authenticated USING(
 EXISTS(SELECT 1 FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id
 WHERE t.id=tournament_id AND c.status='approved'));

CREATE FUNCTION floor_private.club_media_storage_path_v1(p_bucket text,p_name text,p_remove boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE parts text[]:=string_to_array(p_name,'/'); club uuid; tour uuid;
BEGIN
 IF auth.uid() IS NULL OR p_name IS NULL OR p_remove IS NULL THEN RETURN false; END IF;
 IF p_bucket='club-media-posts' THEN
  IF p_name !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|jpeg|png|webp)$' THEN RETURN false; END IF;
  club:=parts[1]::uuid;
  RETURN floor_private.club_media_can_publish_v1(club)
   AND NOT EXISTS(SELECT 1 FROM public.club_media_posts p WHERE p.id=parts[2]::uuid);
 ELSIF p_bucket='tournament-photos' THEN
  IF p_name !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|jpeg|png|webp)$' THEN RETURN false; END IF;
  tour:=parts[1]::uuid;
  SELECT t.club_id INTO club FROM public.tournaments t JOIN public.clubs c ON c.id=t.club_id WHERE t.id=tour AND c.status='approved';
  RETURN club IS NOT NULL AND (floor_private.club_media_can_publish_v1(club)
   OR EXISTS(SELECT 1 FROM public.club_floors f WHERE f.club_id=club AND f.user_id=auth.uid()))
   AND (NOT p_remove OR NOT EXISTS(SELECT 1 FROM public.tournament_photos p WHERE p.storage_path=p_name));
 END IF;
 RETURN false;
END $fn$;
ALTER FUNCTION floor_private.club_media_storage_path_v1(text,text,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.club_media_storage_path_v1(text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION floor_private.club_media_storage_path_v1(text,text,boolean) TO authenticated;
CREATE POLICY club_media_image_insert_v1 ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id IN('club-media-posts','tournament-photos') AND floor_private.club_media_storage_path_v1(bucket_id,name,false));
CREATE POLICY club_media_image_select_v1 ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id IN('club-media-posts','tournament-photos') AND floor_private.club_media_storage_path_v1(bucket_id,name,false));
CREATE POLICY club_media_image_delete_v1 ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id IN('club-media-posts','tournament-photos') AND floor_private.club_media_storage_path_v1(bucket_id,name,true));

CREATE FUNCTION public.publish_club_gallery_photo_v1(p_tournament_id uuid,p_photo_id uuid,p_storage_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE saved public.tournament_photos%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR p_tournament_id IS NULL OR p_photo_id IS NULL
 OR left(p_storage_path,37) IS DISTINCT FROM p_tournament_id::text||'/'
 OR NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
 RAISE EXCEPTION 'forbidden gallery publication' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('club-gallery:'||p_tournament_id::text,0));
 IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
  RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
 SELECT * INTO saved FROM public.tournament_photos WHERE id=p_photo_id;
 IF NOT FOUND THEN
  IF (SELECT count(*) FROM public.tournament_photos WHERE tournament_id=p_tournament_id)>=100 THEN
   RAISE EXCEPTION 'gallery capacity reached' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM storage.objects o WHERE o.bucket_id='tournament-photos' AND o.name=p_storage_path
   AND o.metadata->>'mimetype' IN('image/jpeg','image/png','image/webp')
   AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,12}$' THEN (o.metadata->>'size')::bigint ELSE 0 END BETWEEN 1 AND 5242880 FOR SHARE;
  IF NOT FOUND THEN
   RAISE EXCEPTION 'gallery image unverified' USING ERRCODE='22023'; END IF;
  IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
   RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
  INSERT INTO public.tournament_photos(id,tournament_id,storage_path,uploaded_by)
   VALUES(p_photo_id,p_tournament_id,p_storage_path,auth.uid()) RETURNING * INTO saved;
 END IF;
 IF saved.tournament_id<>p_tournament_id OR saved.storage_path<>p_storage_path OR saved.uploaded_by<>auth.uid() THEN
  RAISE EXCEPTION 'gallery intent conflict' USING ERRCODE='22023'; END IF;
 IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
  RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',saved.id,'tournament_id',saved.tournament_id,'storage_path',saved.storage_path,'photo_url',saved.photo_url,'created_at',saved.created_at);
END $fn$;
CREATE FUNCTION public.remove_club_gallery_photo_v1(p_tournament_id uuid,p_photo_id uuid,p_storage_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE saved public.tournament_photos%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR p_tournament_id IS NULL OR p_photo_id IS NULL
 OR left(p_storage_path,37) IS DISTINCT FROM p_tournament_id::text||'/'
 OR NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
 RAISE EXCEPTION 'forbidden gallery removal' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('club-gallery:'||p_tournament_id::text,0));
 IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
  RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
 SELECT * INTO saved FROM public.tournament_photos WHERE id=p_photo_id FOR UPDATE;
 IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
  RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
 IF FOUND AND (saved.tournament_id<>p_tournament_id OR saved.storage_path<>p_storage_path) THEN
  RAISE EXCEPTION 'gallery removal conflict' USING ERRCODE='22023'; END IF;
 DELETE FROM public.tournament_photos WHERE id=p_photo_id;
 IF NOT floor_private.club_media_storage_path_v1('tournament-photos',p_storage_path,false) THEN
  RAISE EXCEPTION 'gallery authority withdrawn' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',p_photo_id,'tournament_id',p_tournament_id,'storage_path',p_storage_path,'removed',true);
END $fn$;
ALTER FUNCTION public.publish_club_gallery_photo_v1(uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.remove_club_gallery_photo_v1(uuid,uuid,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.publish_club_gallery_photo_v1(uuid,uuid,text),public.remove_club_gallery_photo_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_club_gallery_photo_v1(uuid,uuid,text),public.remove_club_gallery_photo_v1(uuid,uuid,text) TO authenticated;

-- Publication locks the object row FOR SHARE. A DELETE waiting on that row
-- must inspect committed references again, not retain its earlier RLS decision.
CREATE FUNCTION floor_private.club_media_storage_delete_guard_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF OLD.bucket_id='club-media-posts' AND EXISTS(
 SELECT 1 FROM public.club_media_posts p WHERE OLD.name=ANY(p.media_paths)) THEN
  RAISE EXCEPTION 'published club image is retained' USING ERRCODE='42501';
 ELSIF OLD.bucket_id='tournament-photos' AND EXISTS(
 SELECT 1 FROM public.tournament_photos p WHERE p.storage_path=OLD.name) THEN
  RAISE EXCEPTION 'published gallery image is retained' USING ERRCODE='42501';
 END IF;
 RETURN OLD;
END $fn$;
ALTER FUNCTION floor_private.club_media_storage_delete_guard_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.club_media_storage_delete_guard_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER club_media_storage_delete_guard_v1 BEFORE DELETE ON storage.objects
FOR EACH ROW EXECUTE FUNCTION floor_private.club_media_storage_delete_guard_v1();
COMMIT;
