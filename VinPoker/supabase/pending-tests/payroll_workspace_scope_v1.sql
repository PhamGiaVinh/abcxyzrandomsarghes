-- psql -X -v ON_ERROR_STOP=1 in a NEW, DISPOSABLE database only.
-- Synthetic function signatures exercise predicate replacement, not live calculations.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE TYPE public.app_role AS ENUM ('super_admin','club_admin','cashier','dealer_control');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
CREATE FUNCTION public.has_role(uuid,app_role) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE TABLE clubs(id uuid,owner_id uuid);
CREATE TABLE club_accountants(club_id uuid,user_id uuid);
CREATE TABLE club_cashiers(club_id uuid,user_id uuid);
CREATE TABLE dealer_payroll(id uuid, club_id uuid);
CREATE TABLE payroll_adjustments(payroll_id uuid);
CREATE TABLE payroll_periods(club_id uuid);
CREATE TABLE payment_records(club_id uuid,period_id uuid);
CREATE TABLE dealer_pt_wage_payments(club_id uuid);
CREATE TABLE staff_pt_wage_payments(club_id uuid);
CREATE TABLE staff_salary_runs(club_id uuid);
CREATE TABLE staff_salary_periods(club_id uuid);
CREATE POLICY pt_wage_select_operator ON dealer_pt_wage_payments FOR SELECT TO authenticated USING (true);
CREATE POLICY staff_pt_wage_select_operator ON staff_pt_wage_payments FOR SELECT TO authenticated USING (true);
CREATE POLICY staff_salary_runs_select_operator ON staff_salary_runs FOR SELECT TO authenticated USING (true);
CREATE POLICY staff_salary_periods_select_operator ON staff_salary_periods FOR SELECT TO authenticated USING (true);
ALTER TABLE dealer_pt_wage_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_periods ENABLE ROW LEVEL SECURITY;
CREATE POLICY existing_read ON payroll_periods FOR SELECT TO authenticated USING(true);
GRANT SELECT ON payroll_periods,dealer_pt_wage_payments TO authenticated;
CREATE FUNCTION public.assert_payroll_actor(p_club_id uuid) RETURNS uuid LANGUAGE sql AS $$SELECT user_id FROM club_cashiers LIMIT 1$$;
CREATE FUNCTION public._assert_dealer_payroll_statement_actor(p_club_id uuid) RETURNS uuid LANGUAGE sql AS $$SELECT user_id FROM club_cashiers LIMIT 1$$;
CREATE FUNCTION public.get_club_pt_wages(p_club_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_uid uuid:=auth.uid(); v_staff record; v_dealer record;
BEGIN

IF NOT (false or public.has_role(v_uid, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = p_club_id and cc.user_id = v_uid)) THEN RETURN false;END IF;

RETURN true; END;$$;
CREATE FUNCTION public.get_club_staff_payroll(p_club_id uuid,f timestamptz,t timestamptz) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_uid uuid:=auth.uid(); v_staff record; v_dealer record;
BEGIN

IF NOT (false or public.has_role(v_uid, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = p_club_id and cc.user_id = v_uid)) THEN RETURN false;END IF;

RETURN true; END;$$;
CREATE FUNCTION public.pay_staff_pt_balance(p uuid,b text,c text,d text,e text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_actor uuid:=auth.uid(); v_staff record; v_dealer record;
BEGIN
select p as club_id into v_staff;
IF NOT (false or public.has_role(v_actor, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = v_staff.club_id and cc.user_id = v_actor)) THEN RETURN false;END IF;
IF NOT (false or public.has_role(v_actor, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = v_staff.club_id and cc.user_id = v_actor)) THEN RETURN false;END IF;

RETURN true; END;$$;
CREATE FUNCTION public.pay_part_time_balance(p uuid,b text,c text,d text,e text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_actor uuid:=auth.uid(); v_staff record; v_dealer record;
BEGIN
select p as club_id into v_dealer;
IF NOT (false or public.has_role(v_actor, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = v_dealer.club_id and cc.user_id = v_actor)) THEN RETURN false;END IF;
IF NOT (false or public.has_role(v_actor, 'club_admin'::app_role)
or exists (select 1 from public.club_cashiers cc where cc.club_id = v_dealer.club_id and cc.user_id = v_actor)) THEN RETURN false;END IF;

RETURN true; END;$$;
CREATE FUNCTION public.get_dealer_payroll(p_club_id uuid,f date,t date) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN
RETURN false OR public.is_club_admin(auth.uid(), p_club_id) OR public.is_club_cashier(auth.uid(), p_club_id);END;$$;
CREATE FUNCTION public.get_shift_payroll_summary(p_club_id uuid,f date) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN
RETURN false OR public.is_club_admin(auth.uid(), p_club_id) OR public.is_club_cashier(auth.uid(), p_club_id);END;$$;
-- Optional round trip in this disposable fixture only. Use psql -XqAt
-- -v ON_ERROR_STOP=1 -v rollback_file=/absolute/new/fixture-only.sql.
\if :{?rollback_file}
CREATE TEMP TABLE prior_functions AS
 SELECT oid, pg_get_functiondef(oid) AS ddl FROM pg_proc WHERE pronamespace='public'::regnamespace;
CREATE TEMP TABLE prior_policies AS
 SELECT * FROM pg_policies WHERE schemaname='public';
\o :rollback_file
\ir payroll_workspace_capture_rollback_v1.sql
\o
\endif
\ir ../migrations/20270129000001_payroll_workspace_scope_v1.sql
-- Disposable fixture only, no production data.
INSERT INTO clubs VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011'),
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012');
INSERT INTO club_accountants SELECT id,'00000000-0000-0000-0000-000000000013' FROM clubs WHERE id::text LIKE '%1';
INSERT INTO club_cashiers SELECT id,'00000000-0000-0000-0000-000000000014' FROM clubs;
INSERT INTO payroll_periods SELECT id FROM clubs;
INSERT INTO dealer_pt_wage_payments SELECT id FROM clubs;
INSERT INTO club_cashiers SELECT id,'00000000-0000-0000-0000-000000000011' FROM clubs WHERE id::text LIKE '%2';
SET ROLE authenticated;
DO $test$
DECLARE a uuid:='00000000-0000-0000-0000-000000000001'; b uuid:='00000000-0000-0000-0000-000000000002'; n integer;
BEGIN
FOR n IN 11..15 LOOP
  PERFORM set_config('test.actor','00000000-0000-0000-0000-0000000000'||n,true);
  ASSERT public.get_club_pt_wages(a) IS NOT DISTINCT FROM (n IN (11,13));
  ASSERT public.get_club_staff_payroll(a,now(),now()) IS NOT DISTINCT FROM (n IN (11,13));
  ASSERT public.get_club_pt_wages(b) IS NOT DISTINCT FROM (n=12);
  ASSERT public.get_dealer_payroll(a,current_date,current_date) IS NOT DISTINCT FROM (n IN (11,13));
  ASSERT public.pay_staff_pt_balance(a,'','','','') IS NOT DISTINCT FROM (n=11);
  ASSERT public.pay_part_time_balance(a,'','','','') IS NOT DISTINCT FROM (n=11);
  ASSERT (SELECT count(*) FROM payroll_periods) = CASE WHEN n<14 THEN 1 ELSE 0 END;
  ASSERT (SELECT count(*) FROM dealer_pt_wage_payments) = CASE WHEN n<14 THEN 1 ELSE 0 END;
END LOOP;
END;
$test$;
RESET ROLE;
DO $actors$
DECLARE a uuid:='00000000-0000-0000-0000-000000000001'; n int;
BEGIN
FOR n IN 11..15 LOOP
  PERFORM set_config('test.actor','00000000-0000-0000-0000-0000000000'||n,true);
  BEGIN
    PERFORM public.assert_payroll_actor(a);
    ASSERT n=11;
  EXCEPTION WHEN insufficient_privilege THEN ASSERT n<>11; END;
  BEGIN
    PERFORM public._assert_dealer_payroll_statement_actor(a);
    ASSERT n=11;
  EXCEPTION WHEN insufficient_privilege THEN ASSERT n<>11; END;
END LOOP;
PERFORM set_config('test.actor','00000000-0000-0000-0000-000000000013',true);
DELETE FROM club_accountants;
ASSERT NOT public.get_club_pt_wages(a);
ASSERT NOT public.get_club_pt_wages(a);
PERFORM set_config('test.actor','',true);
ASSERT NOT public.payroll_club_scope_v1(a,true);
END;
$actors$;
SELECT 'fixture passed';
\if :{?rollback_file}
\i :rollback_file
DO $roundtrip$
BEGIN
 IF to_regprocedure('public.payroll_club_scope_v1(uuid,boolean)') IS NOT NULL
 OR EXISTS (SELECT FROM prior_functions WHERE pg_get_functiondef(oid) IS DISTINCT FROM ddl)
 OR EXISTS ((SELECT * FROM prior_policies EXCEPT SELECT * FROM pg_policies WHERE schemaname='public')
   UNION ALL (SELECT * FROM pg_policies WHERE schemaname='public' EXCEPT SELECT * FROM prior_policies))
 OR EXISTS (SELECT FROM unnest(ARRAY['public.assert_payroll_actor(uuid)',
   'public._assert_dealer_payroll_statement_actor(uuid)']) signature
   WHERE has_function_privilege('anon',signature::regprocedure,'EXECUTE')
      OR has_function_privilege('authenticated',signature::regprocedure,'EXECUTE'))
 THEN RAISE EXCEPTION 'payroll_rollback_fixture_failed'; END IF;
END $roundtrip$;
SELECT 'rollback fixture passed';
\endif
