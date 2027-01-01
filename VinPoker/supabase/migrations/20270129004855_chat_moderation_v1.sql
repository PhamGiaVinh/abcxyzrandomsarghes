-- Pending after 4854. No access to message bodies, files or reporter identities.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004855')
 OR NOT EXISTS(SELECT FROM pg_class WHERE oid='public.chat_reports_v1'::regclass AND relrowsecurity)
 OR has_any_column_privilege('authenticated','public.chat_reports_v1','SELECT')
 OR EXISTS(SELECT FROM pg_publication WHERE puballtables)
 THEN RAISE EXCEPTION 'moderation_catalog'; END IF;
END $$;
ALTER TABLE public.chat_reports_v1 ADD COLUMN receipt uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE INDEX chat_reports_page_v1 ON public.chat_reports_v1(reported_at DESC,receipt DESC);

CREATE TABLE private.chat_moderators_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor uuid NOT NULL, role_id uuid NOT NULL,
 grantor uuid NOT NULL, granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 retired_at timestamptz, retired_by uuid, CHECK(actor<>grantor)
);
ALTER TABLE private.chat_moderators_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.chat_moderators_v1 FROM PUBLIC,anon,authenticated;
CREATE UNIQUE INDEX current_chat_moderator_v1 ON private.chat_moderators_v1(actor) WHERE retired_at IS NULL;

-- A later reappointment must never reactivate the old delegation.
CREATE FUNCTION private.retire_chat_moderator_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.id,OLD.user_id,OLD.role) IS NOT DISTINCT FROM (NEW.id,NEW.user_id,NEW.role)
 THEN RETURN NULL; END IF;
 UPDATE private.chat_moderators_v1 SET retired_at=clock_timestamp(),retired_by=auth.uid()
 WHERE role_id=OLD.id AND retired_at IS NULL;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.retire_chat_moderator_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER retire_chat_moderator_v1 AFTER DELETE OR UPDATE OF id,user_id,role ON public.user_roles
 FOR EACH ROW WHEN (OLD.role='club_admin') EXECUTE FUNCTION private.retire_chat_moderator_v1();

CREATE FUNCTION public.set_chat_moderator_v1(p_actor uuid,p_admin uuid,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); binding uuid;
BEGIN
 IF a IS NULL OR a IS DISTINCT FROM p_actor OR p_admin IS NULL OR p_admin=a OR p_enabled IS NULL
 THEN RAISE insufficient_privilege; END IF;
 PERFORM FROM public.user_roles WHERE user_id=a AND role='super_admin' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 SELECT id INTO binding FROM public.user_roles WHERE user_id=p_admin AND role='club_admin' FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF p_enabled THEN
   INSERT INTO private.chat_moderators_v1(actor,role_id,grantor) VALUES(p_admin,binding,a)
    ON CONFLICT(actor) WHERE retired_at IS NULL DO NOTHING;
 ELSE
   UPDATE private.chat_moderators_v1 SET retired_at=clock_timestamp(),retired_by=a
   WHERE actor=p_admin AND retired_at IS NULL;
 END IF;
 RETURN p_enabled;
END $$;

CREATE FUNCTION public.chat_report_page_v1(p_actor uuid,p_before timestamptz DEFAULT NULL,p_receipt uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 IF a IS NULL OR a IS DISTINCT FROM p_actor OR NOT EXISTS(
  SELECT FROM public.user_roles r WHERE r.user_id=a AND
   (r.role='super_admin' OR (r.role='club_admin' AND EXISTS(
    SELECT FROM private.chat_moderators_v1 g WHERE g.actor=a AND g.role_id=r.id AND g.retired_at IS NULL))))
 THEN RAISE insufficient_privilege; END IF;
 IF (p_before IS NULL)<>(p_receipt IS NULL) THEN RAISE invalid_parameter_value; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY reported_at DESC,receipt DESC),'[]'::jsonb)
   FROM (SELECT receipt,reported_at,space,message,reported_user,reason FROM public.chat_reports_v1
    WHERE p_before IS NULL OR (reported_at,receipt)<(p_before,p_receipt)
    ORDER BY reported_at DESC,receipt DESC LIMIT 30) page);
END $$;
REVOKE ALL ON FUNCTION public.chat_report_page_v1(uuid,timestamptz,uuid),
 public.set_chat_moderator_v1(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chat_report_page_v1(uuid,timestamptz,uuid),
 public.set_chat_moderator_v1(uuid,uuid,boolean) TO authenticated;
COMMIT;
