-- After 4855. Stop legacy grant writers before rollout.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004856')
 OR NOT has_function_privilege('authenticated','public.set_chat_moderator_v1(uuid,uuid,boolean)','EXECUTE')
 OR NOT EXISTS(SELECT FROM pg_class WHERE oid='private.chat_moderators_v1'::regclass AND relrowsecurity)
 THEN RAISE EXCEPTION 'moderator_access_catalog'; END IF;
END $$;
LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE private.moderator_revisions_v2(
 role_id uuid PRIMARY KEY, revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE private.moderator_revisions_v2 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.moderator_revisions_v2 FROM PUBLIC,anon,authenticated;
INSERT INTO private.moderator_revisions_v2(role_id) SELECT id FROM public.user_roles WHERE role='club_admin';

CREATE FUNCTION private.sync_moderator_revision_v2() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.id,OLD.user_id,OLD.role) IS NOT DISTINCT FROM (NEW.id,NEW.user_id,NEW.role)
 THEN RETURN NULL; END IF;
 IF TG_OP<>'INSERT' AND OLD.role='club_admin' THEN
   DELETE FROM private.moderator_revisions_v2 WHERE role_id=OLD.id;
 END IF;
 IF TG_OP<>'DELETE' AND NEW.role='club_admin' THEN
   INSERT INTO private.moderator_revisions_v2(role_id) VALUES(NEW.id);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.sync_moderator_revision_v2() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sync_moderator_revision_v2 AFTER INSERT OR DELETE OR UPDATE ON public.user_roles
 FOR EACH ROW EXECUTE FUNCTION private.sync_moderator_revision_v2();

CREATE FUNCTION public.moderator_access_v2(p_actor uuid,p_admin uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor OR p_admin=p_actor
 OR NOT EXISTS(SELECT FROM public.user_roles WHERE user_id=p_actor AND role='super_admin')
 THEN RAISE insufficient_privilege; END IF;
 SELECT jsonb_build_object('revision',v.revision,'enabled',EXISTS(
   SELECT FROM private.chat_moderators_v1 g WHERE g.actor=p_admin AND g.role_id=r.id AND g.retired_at IS NULL))
 INTO result FROM public.user_roles r JOIN private.moderator_revisions_v2 v ON v.role_id=r.id
 WHERE r.user_id=p_admin AND r.role='club_admin';
 IF result IS NULL THEN RAISE insufficient_privilege; END IF;
 RETURN result;
END $$;

CREATE FUNCTION public.set_chat_moderator_v2(p_actor uuid,p_admin uuid,p_enabled boolean,p_revision uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE binding uuid; latest uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor OR p_admin=p_actor OR p_enabled IS NULL
 THEN RAISE insufficient_privilege; END IF;
 PERFORM FROM public.user_roles WHERE user_id=p_actor AND role='super_admin' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT id INTO binding FROM public.user_roles WHERE user_id=p_admin AND role='club_admin' FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 UPDATE private.moderator_revisions_v2 SET revision=gen_random_uuid()
 WHERE role_id=binding AND revision=p_revision RETURNING revision INTO latest;
 IF NOT FOUND THEN RAISE SQLSTATE 'PT409' USING MESSAGE='moderator_revision_changed'; END IF;
 PERFORM public.set_chat_moderator_v1(p_actor,p_admin,p_enabled);
 RETURN jsonb_build_object('revision',latest,'enabled',p_enabled);
END $$;
REVOKE ALL ON FUNCTION public.set_chat_moderator_v1(uuid,uuid,boolean),
 public.moderator_access_v2(uuid,uuid),public.set_chat_moderator_v2(uuid,uuid,boolean,uuid)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.moderator_access_v2(uuid,uuid),
 public.set_chat_moderator_v2(uuid,uuid,boolean,uuid) TO authenticated;
COMMIT;
