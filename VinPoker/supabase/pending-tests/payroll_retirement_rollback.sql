-- Only after the local role and race tests. The active grant in club 2
-- must block rollback until the authorized owner revokes it.
SET test.actor='00000000-0000-4000-8000-000000000012';
SET ROLE authenticated;
SELECT public.set_payroll_delegate_v1(u(2),u(23),u(31),'pay',false);
RESET ROLE;
\i supabase/pending-migrations/ROLLBACK_20270129004850_payroll_retirement_v1.sql
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean)','execute')
 OR to_regprocedure('private.retire_payroll_delegation_v1()') IS NOT NULL THEN RAISE EXCEPTION 'rollback grants'; END IF;
END $$;
\i supabase/pending-migrations/ROLLBACK_20270129004836_payroll_actions_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.payroll_delegation_retired_4836 WHERE retirement_reason='membership')<>5
 OR (SELECT count(*) FROM private.payroll_delegation_retired_4836 WHERE retirement_reason='ownership')<>1
 THEN RAISE EXCEPTION 'lost revocation history'; END IF;
END $$;
\echo PASS-rollback-retains-audit
