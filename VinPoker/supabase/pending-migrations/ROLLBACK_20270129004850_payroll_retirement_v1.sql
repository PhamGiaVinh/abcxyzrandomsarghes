-- With all payroll writers paused, retire the 4836 feature immediately after
-- this step in the same reviewed maintenance window. Never discard the audit.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE public.clubs, public.club_accountants IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE private.payroll_delegation_v1 IN ACCESS EXCLUSIVE MODE;
-- Stop new grants and keep the old permissions inert during the rollback.
REVOKE EXECUTE ON FUNCTION public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
 IF EXISTS (SELECT FROM (
   SELECT DISTINCT ON (club_id,accountant_id,capability) enabled
   FROM private.payroll_delegation_v1 ORDER BY club_id,accountant_id,capability,event_id DESC
 ) latest WHERE enabled) THEN RAISE EXCEPTION 'revoke_outstanding_payroll_grants_first'; END IF;
END $$;
DROP TRIGGER payroll_accountant_retire_v1 ON public.club_accountants;
DROP TRIGGER payroll_owner_retire_v1 ON public.clubs;
DROP FUNCTION private.retire_payroll_delegation_v1();
-- Keep retirement_reason with the ledger archived by rollback 4836.
COMMIT;
