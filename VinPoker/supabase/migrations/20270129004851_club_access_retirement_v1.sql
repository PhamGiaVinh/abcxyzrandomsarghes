-- Pending after 4833/4834. Review grants against verified ownership before first activation.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
LOCK TABLE public.clubs,public.staff,public.dealers IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE private.booking_agent_v1,private.task_lead_v1 IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004851')
 OR to_regprocedure('private.booking_access_v1(uuid,uuid)') IS NULL
 OR to_regprocedure('private.task_manager_v1(uuid,text,uuid)') IS NULL
 OR to_regprocedure('private.retire_club_access_v1()') IS NOT NULL
 OR to_regclass('private.club_access_retired_v1') IS NOT NULL
 OR EXISTS(SELECT FROM pg_class WHERE oid IN ('private.booking_agent_v1'::regclass,'private.task_lead_v1'::regclass)
           AND NOT relrowsecurity)
 OR EXISTS(SELECT FROM private.booking_agent_v1 g WHERE g.revoked_at IS NULL AND NOT EXISTS(
    SELECT FROM public.clubs c WHERE c.id=g.club_id AND c.owner_id=g.granted_by))
 OR EXISTS(SELECT FROM private.task_lead_v1 g WHERE NOT EXISTS(
    SELECT FROM public.clubs c WHERE c.id=g.club_id AND c.owner_id=g.owner_id))
 THEN RAISE EXCEPTION 'club_access_catalog_or_prior_grants_need_review'; END IF;
END $$;

CREATE TABLE private.club_access_retired_v1(
 club_id uuid NOT NULL, member uuid NOT NULL, actor uuid NOT NULL, owner_id uuid NOT NULL,
 capability text NOT NULL, department text, granted_at timestamptz NOT NULL,
 retired_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.club_access_retired_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.club_access_retired_v1 FROM PUBLIC,anon,authenticated,service_role;

-- The owner-only RPCs lock the same club row FOR SHARE before granting.
-- Archive the old bindings without changing messages, tasks, or support events.
CREATE FUNCTION private.retire_club_access_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid; m uuid;
BEGIN
 IF TG_TABLE_NAME='clubs' THEN
   IF TG_OP='UPDATE' AND (OLD.id,OLD.owner_id) IS NOT DISTINCT FROM (NEW.id,NEW.owner_id)
   THEN RETURN NULL; END IF;
   c:=OLD.id;
 ELSE
   IF OLD.id IS NOT DISTINCT FROM NEW.id THEN RETURN NULL; END IF;
   c:=OLD.club_id; m:=OLD.id;
 END IF;
 IF TG_TABLE_NAME<>'dealers' THEN
   WITH retired AS (
     UPDATE private.booking_agent_v1 SET revoked_at=clock_timestamp()
     WHERE club_id=c AND revoked_at IS NULL AND (m IS NULL OR staff_id=m) RETURNING *
   )
   INSERT INTO private.club_access_retired_v1(club_id,member,actor,owner_id,capability,granted_at)
   SELECT club_id,staff_id,actor,granted_by,'support',granted_at FROM retired;
 END IF;
 WITH retired AS (
   DELETE FROM private.task_lead_v1 WHERE club_id=c AND (m IS NULL OR member=m) RETURNING *
 )
 INSERT INTO private.club_access_retired_v1(club_id,member,actor,owner_id,capability,department,granted_at)
 SELECT club_id,member,actor,owner_id,'task_lead',dept,granted_at FROM retired;
 RETURN NULL;
END $$;

-- The UNION view used by the original lead RPC cannot itself lock an employment row.
-- Revalidate after waiting for any concurrent account change, including UPSERT.
CREATE FUNCTION private.check_lead_binding_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM FROM public.staff WHERE club_id=NEW.club_id AND id=NEW.member FOR SHARE;
 PERFORM FROM public.dealers WHERE club_id=NEW.club_id AND id=NEW.member FOR SHARE;
 IF (SELECT count(*) FROM private.task_people_v1 WHERE club_id=NEW.club_id AND id=NEW.member)<>1
 OR NOT EXISTS(SELECT FROM private.task_people_v1
   WHERE club_id=NEW.club_id AND id=NEW.member AND user_id=NEW.actor)
 THEN RAISE insufficient_privilege; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.retire_club_access_v1(),private.check_lead_binding_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER retire_club_access_v1 AFTER UPDATE OR DELETE ON public.clubs
 FOR EACH ROW EXECUTE FUNCTION private.retire_club_access_v1();
CREATE TRIGGER retire_staff_key_v1 AFTER UPDATE OF id ON public.staff
 FOR EACH ROW EXECUTE FUNCTION private.retire_club_access_v1();
CREATE TRIGGER retire_dealer_key_v1 AFTER UPDATE OF id ON public.dealers
 FOR EACH ROW EXECUTE FUNCTION private.retire_club_access_v1();
CREATE TRIGGER check_lead_binding_v1 BEFORE INSERT ON private.task_lead_v1
 FOR EACH ROW EXECUTE FUNCTION private.check_lead_binding_v1();
COMMIT;
