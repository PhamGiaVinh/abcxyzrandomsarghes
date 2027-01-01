-- Dedicated disposable clone of the local monthly fixture. Session 1 starts here.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_129_month262_race' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR to_regnamespace('net') IS NOT NULL OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'fresh race fixture only'; END IF;
END $$;
INSERT INTO clubs VALUES(u(1),u(10));
INSERT INTO club_accountants VALUES(u(31),u(1),u(11));
INSERT INTO staff_salary_runs(id,club_id,period_year,period_month,status,employment_type,locked_by,net_vnd)
 VALUES(u(41),u(1),2027,1,'locked','full_time',u(11),200000);
INSERT INTO staff_salary_periods(club_id,period_year,period_month,status) VALUES(u(1),2027,1,'approved');
SELECT set_config('test.actor',u(10)::text,false);
SELECT set_payroll_delegate_v1(u(1),u(31),u(11),'pay',true);
BEGIN;
SELECT floor_private.staff_salary_period_lock_v1(u(1),2027,1);
\echo locked
-- Start the waiter at this point. Verify that it is blocked before revoking.
DO $$ BEGIN
 FOR i IN 1..200 LOOP
  EXIT WHEN EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database()));
  IF i=200 THEN RAISE EXCEPTION 'waiter not observed'; END IF;
  PERFORM pg_sleep(0.05);
 END LOOP;
END $$;
SELECT set_payroll_delegate_v1(u(1),u(31),u(11),'pay',false);
COMMIT;
