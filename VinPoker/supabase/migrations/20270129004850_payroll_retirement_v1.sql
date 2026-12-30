-- Pending after 4836, before the first delegation. No payment or payroll edits.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
LOCK TABLE public.clubs, public.club_accountants IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE private.payroll_delegation_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004850')
 OR to_regprocedure('private.payroll_can_v1(uuid,uuid,text)') IS NULL
 OR to_regprocedure('public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean)') IS NULL
 OR to_regprocedure('private.retire_payroll_delegation_v1()') IS NOT NULL
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.payroll_delegation_v1'::regclass)
 OR EXISTS (SELECT FROM private.payroll_delegation_v1)
 THEN RAISE EXCEPTION 'payroll_retirement_catalog_or_existing_history_review_required'; END IF;
END $$;

-- Preserve prior grants. The owner_id identifies the original delegating owner,
-- NOT an assertion that the owner manually performed the retirement.
ALTER TABLE private.payroll_delegation_v1 ADD COLUMN retirement_reason text
 CHECK (retirement_reason IS NULL OR (NOT enabled AND retirement_reason IN ('membership','ownership')));

CREATE FUNCTION private.retire_payroll_delegation_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid; m uuid; reason text;
BEGIN
 IF TG_TABLE_NAME='club_accountants' THEN
   IF TG_OP='UPDATE' AND (OLD.id,OLD.club_id,OLD.user_id) IS NOT DISTINCT FROM
                         (NEW.id,NEW.club_id,NEW.user_id) THEN RETURN NULL; END IF;
   c:=OLD.club_id; m:=OLD.id; reason:='membership';
 ELSIF TG_TABLE_NAME='clubs' THEN
   IF TG_OP='UPDATE' AND (OLD.id,OLD.owner_id) IS NOT DISTINCT FROM (NEW.id,NEW.owner_id)
   THEN RETURN NULL; END IF;
   c:=OLD.id; reason:='ownership';
 ELSE RAISE EXCEPTION 'invalid_payroll_retirement_target';
 END IF;
 -- The grant RPC locks the same club and accountant records before appending.
 INSERT INTO private.payroll_delegation_v1(club_id,accountant_id,actor,owner_id,capability,enabled,retirement_reason)
 SELECT c,g.accountant_id,g.actor,g.owner_id,g.capability,false,reason
 FROM (
   SELECT DISTINCT ON (d.accountant_id,d.capability) d.*
   FROM private.payroll_delegation_v1 d
   WHERE d.club_id=c AND (m IS NULL OR d.accountant_id=m)
   ORDER BY d.accountant_id,d.capability,d.event_id DESC
 ) g WHERE g.enabled;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.retire_payroll_delegation_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER payroll_accountant_retire_v1 AFTER UPDATE OR DELETE ON public.club_accountants
 FOR EACH ROW EXECUTE FUNCTION private.retire_payroll_delegation_v1();
CREATE TRIGGER payroll_owner_retire_v1 AFTER UPDATE OR DELETE ON public.clubs
 FOR EACH ROW EXECUTE FUNCTION private.retire_payroll_delegation_v1();
COMMIT;
