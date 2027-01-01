-- Session 2, only on the disposable clone of the monthly fixture.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_129_month262_race' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR to_regnamespace('net') IS NOT NULL THEN RAISE EXCEPTION 'race fixture only'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM set_config('test.actor',u(11)::text,true);
 BEGIN PERFORM mark_staff_salary_paid(u(41),'cash','race'); RAISE EXCEPTION 'revocation ignored';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM staff_salary_runs WHERE id=u(41) AND status='locked' AND paid_by IS NULL AND net_vnd=200000)
 THEN RAISE EXCEPTION 'unexpected write'; END IF;
END $$;
COMMIT;
\echo waiter denied after grant retired
