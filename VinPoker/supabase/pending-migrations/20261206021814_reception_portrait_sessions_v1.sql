-- Pending source only. Requires portrait1736 and qualified reception050000.
-- CLI-generated timestamp precedes reception050000: qualify final apply order.
-- Never use a Storage service_role claim as the identity of a human uploader.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF current_user<>'postgres' OR to_regclass('public.club_reception_staff') IS NULL
  OR to_regclass('floor_private.club_member_portrait_versions') IS NULL
  OR to_regprocedure('floor_private.club_portrait_session_current_v1(uuid)') IS NOT NULL
  OR (SELECT count(*) FROM pg_proc p WHERE pg_get_userbyid(p.proowner)='postgres' AND (
   (p.oid=to_regprocedure('public._customer_session_actor_v1()') AND NOT p.prosecdef AND md5(p.prosrc)='a0722e6894b6dfd081dae26d2bb72635') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_staff(uuid,uuid)') AND NOT p.prosecdef AND md5(p.prosrc)='7a174af7d87153f3f8bda61744a6e4a4') OR
   (p.oid=to_regprocedure('floor_private.club_portrait_upload_allowed(text)') AND p.prosecdef AND md5(p.prosrc)='7d0054fbc09a1c7841dfe3d312f697d5') OR
   (p.oid=to_regprocedure('floor_private.club_player_portrait_intent(uuid,jsonb,text,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='35781158d98f24eb825e699f08ed1d9c') OR
   (p.oid=to_regprocedure('floor_private.commit_club_portrait_object()') AND p.prosecdef AND md5(p.prosrc)='897d25ec8de16d1feab82a4314adaa2d') OR
   (p.oid=to_regprocedure('public.club_player_portrait_v1(jsonb,text,uuid,uuid)') AND p.prosecdef AND md5(p.prosrc)='2dc0e51e462385532cd262373bdd4553')))<>6
  OR NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='club-player-portraits' AND public AND file_size_limit=131072 AND allowed_mime_types=ARRAY['image/jpeg'])
  OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='storage.objects'::regclass AND tgname IN ('publish_club_portrait_jpeg','commit_club_portrait_object') AND tgenabled='O' AND tgfoid='floor_private.commit_club_portrait_object()'::regprocedure)<>2
 THEN RAISE EXCEPTION 'reception_portrait_source_preflight_mismatch';END IF;
 -- Existing published thumbnails remain readable. Do not silently invalidate
 -- active legacy reservations which have not recorded a verified session.
 IF EXISTS(SELECT 1 FROM floor_private.club_member_portrait_versions WHERE published_at IS NULL AND created_at>clock_timestamp()-interval '30 minutes')
 THEN RAISE EXCEPTION 'reception_portrait_legacy_uploads_in_progress';END IF;
END $$;

CREATE OR REPLACE FUNCTION floor_private.club_portrait_staff(p_club uuid,p_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT p_actor IS NOT NULL AND
  (EXISTS(SELECT 1 FROM public.club_floors WHERE club_id=p_club AND user_id=p_actor)
   OR EXISTS(SELECT 1 FROM public.club_cashiers WHERE club_id=p_club AND user_id=p_actor)
   OR EXISTS(SELECT 1 FROM public.clubs WHERE id=p_club AND owner_id=p_actor)
   OR EXISTS(SELECT 1 FROM public.club_reception_staff WHERE club_id=p_club AND user_id=p_actor AND enabled))
$$;
REVOKE ALL ON FUNCTION floor_private.club_portrait_staff(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- The prepare RPC records this session server-side. Storage metadata runs as
-- service_role without the client JWT; verify the captured session in Auth.
-- No bearer token is stored. The scoped reservation expires after30 minutes.
CREATE FUNCTION floor_private.club_portrait_session_current_v1(p_upload uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v floor_private.club_member_portrait_versions%ROWTYPE;sid text;
BEGIN
 IF NOT has_function_privilege('authenticated','public.club_player_portrait_v1(jsonb,text,uuid,uuid)','EXECUTE') THEN RETURN false;END IF;
 SELECT * INTO v FROM floor_private.club_member_portrait_versions WHERE id=p_upload;
 IF NOT FOUND OR v.created_at<=clock_timestamp()-interval '30 minutes'
  OR jsonb_typeof(v.capture_context->'_portrait_session_v1') IS DISTINCT FROM 'object'
  OR v.capture_context#>'{_portrait_session_v1,v}' IS DISTINCT FROM '1'::jsonb
  OR v.capture_context#>'{_portrait_session_v1,consent}' IS DISTINCT FROM 'true'::jsonb
  OR v.capture_context#>>'{_portrait_session_v1,actor}' IS DISTINCT FROM v.actor_id::text
 THEN RETURN false;END IF;
 sid:=v.capture_context#>>'{_portrait_session_v1,id}';
 IF sid IS NULL OR sid!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false;END IF;
 RETURN EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
   WHERE s.id=sid::uuid AND s.user_id=v.actor_id AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
    AND u.deleted_at IS NULL AND u.is_anonymous IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()))
  AND EXISTS(SELECT 1 FROM public.club_members m WHERE m.id=v.member_id AND m.club_id=v.club_id)
  AND coalesce(floor_private.club_portrait_staff(v.club_id,v.actor_id),false);
END $$;
REVOKE ALL ON FUNCTION floor_private.club_portrait_session_current_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.club_player_portrait_v1(p_context jsonb,p_action text DEFAULT 'read',
 p_expected uuid DEFAULT NULL,p_upload uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=public._customer_session_actor_v1();ctx jsonb;r jsonb;v floor_private.club_member_portrait_versions%ROWTYPE;sid text:=auth.jwt()->>'session_id';
BEGIN
 IF jsonb_typeof(p_context) IS DISTINCT FROM 'object' OR p_action IS NULL OR p_action NOT IN ('read','prepare','publish')
 THEN RAISE EXCEPTION 'portrait_invalid_request' USING ERRCODE='22023';END IF;
 ctx:=p_context-'_portrait_session_v1';
 IF p_action='prepare' THEN
  IF ctx->'allow_table_display' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'portrait_display_consent_required' USING ERRCODE='22023';END IF;
  SELECT * INTO v FROM floor_private.club_member_portrait_versions WHERE id=p_upload;
  IF FOUND AND v.actor_id=actor AND v.published_at IS NULL
   AND v.capture_context#>>'{_portrait_session_v1,id}' IS DISTINCT FROM sid
  THEN RAISE EXCEPTION 'portrait_upload_session_changed' USING ERRCODE='42501';END IF;
  ctx:=ctx||jsonb_build_object('_portrait_session_v1',jsonb_build_object('v',1,'id',sid,'actor',actor,'consent',true));
 ELSIF p_action='publish' THEN
  SELECT * INTO v FROM floor_private.club_member_portrait_versions WHERE id=p_upload;
  IF FOUND THEN
   IF v.actor_id<>actor THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
   IF ctx IS DISTINCT FROM (v.capture_context-'_portrait_session_v1') THEN RAISE EXCEPTION 'portrait_upload_conflict';END IF;
   IF v.published_at IS NULL AND NOT floor_private.club_portrait_session_current_v1(v.id)
   THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
   ctx:=v.capture_context;
  END IF;
 END IF;
 r:=floor_private.club_player_portrait_intent(actor,ctx,p_action,p_expected,p_upload);
 IF actor IS DISTINCT FROM public._customer_session_actor_v1() OR NOT coalesce(floor_private.club_portrait_staff((r->>'club')::uuid,actor),false)
 THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.club_player_portrait_v1(jsonb,text,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION floor_private.club_portrait_upload_allowed(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM floor_private.club_member_portrait_versions v
  JOIN public.club_members m ON m.id=v.member_id AND m.club_id=v.club_id
  WHERE v.id=CASE WHEN p_name~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]jpg$' THEN left(p_name,36)::uuid END
   AND v.actor_id=auth.uid() AND v.published_at IS NULL
   AND v.replaces IS NOT DISTINCT FROM (SELECT live.id FROM floor_private.club_member_portrait_versions live WHERE live.club_id=v.club_id AND live.member_id=v.member_id AND live.is_current)
   AND auth.jwt()->>'role'='authenticated'
   AND auth.jwt()->>'session_id'=v.capture_context#>>'{_portrait_session_v1,id}'
   AND floor_private.club_portrait_session_current_v1(v.id))
$$;
REVOKE ALL ON FUNCTION floor_private.club_portrait_upload_allowed(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION floor_private.club_portrait_upload_allowed(text) TO authenticated;

CREATE OR REPLACE FUNCTION floor_private.commit_club_portrait_object()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v floor_private.club_member_portrait_versions%ROWTYPE;
BEGIN
 SELECT * INTO STRICT v FROM floor_private.club_member_portrait_versions WHERE id=left(NEW.name,36)::uuid AND actor_id::text=NEW.owner_id;
 IF NEW.name<>v.id::text||'.jpg' THEN RAISE EXCEPTION 'portrait_upload_conflict';END IF;
 -- A service may update last-access bookkeeping of an immutable published
 -- object. It is not a new publication if locator/owner/content metadata match.
 IF TG_OP='UPDATE' THEN
  IF v.published_at IS NOT NULL AND NEW.bucket_id=OLD.bucket_id AND NEW.name=OLD.name
   AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
  THEN RETURN NEW;END IF;
 END IF;
 IF NOT floor_private.club_portrait_session_current_v1(v.id) THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 PERFORM floor_private.club_player_portrait_intent(v.actor_id,v.capture_context,'publish',v.replaces,v.id);
 IF NOT floor_private.club_portrait_session_current_v1(v.id) THEN RAISE EXCEPTION 'portrait_forbidden' USING ERRCODE='42501';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION floor_private.commit_club_portrait_object() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
