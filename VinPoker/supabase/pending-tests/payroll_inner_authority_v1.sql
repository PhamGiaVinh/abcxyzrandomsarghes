-- Run only on a new local PG17 copy of the reviewed CI schema with the
-- payroll dependencies and 4836, 4850, 4861, 4863, 4864 installed. No live data.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_ops_129%' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR to_regnamespace('net') IS NOT NULL OR EXISTS (SELECT FROM public.clubs) OR EXISTS (SELECT FROM auth.users)
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION public.u(i integer) RETURNS uuid LANGUAGE sql AS $$
 SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
$$;
INSERT INTO auth.users(id) VALUES(u(11)),(u(12));
INSERT INTO public.clubs(id,name,region,owner_id) VALUES(u(1),'Test A','HN',u(11)),(u(2),'Test B','HN',u(12));
INSERT INTO auth.users(id) SELECT u(i) FROM generate_series(201,205)i;
INSERT INTO club_cashiers(club_id,user_id) VALUES(u(1),u(201)),(u(2),u(201)),(u(1),u(203));
INSERT INTO club_dealer_controls(club_id,user_id) VALUES(u(1),u(202));
INSERT INTO club_accountants(id,club_id,user_id) VALUES(u(211),u(1),u(201)),(u(214),u(1),u(204));
INSERT INTO user_roles(user_id,role) VALUES(u(203),'cashier'),(u(202),'dealer_control');
INSERT INTO club_settings(club_id,standard_shifts_per_month) VALUES(u(1),26);
INSERT INTO dealers(id,club_id,full_name,status,employment_type,monthly_salary_vnd,standard_hours_per_shift,ot_multiplier) VALUES(u(230),u(1),'TEST FT','active','full_time',26000000,8,1.5);
INSERT INTO dealer_attendance(dealer_id,shift_date,check_in_time,check_out_time,status,total_worked_minutes_today) VALUES(u(230),'2026-11-12','2026-11-12 08:00+07','2026-11-12 16:00+07','checked_out',480);
SET LOCAL ROLE authenticated;
DO $$DECLARE i int;BEGIN
 FOREACH i IN ARRAY ARRAY[202,203,205] LOOP
  PERFORM set_config('request.jwt.claim.sub',u(i)::text,true);
  BEGIN PERFORM calculate_club_payroll(u(1),'2026-11-01','2026-11-30');RAISE EXCEPTION 'preview for operator %',i;EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',u(201)::text,true);
 BEGIN PERFORM calculate_club_payroll(u(2),'2026-11-01','2026-11-30');RAISE EXCEPTION 'other club';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('request.jwt.claim.sub',u(11)::text,true);
 IF calculate_club_payroll(u(1),'2026-11-01','2026-11-30')#>>ARRAY['dealers',u(230)::text,'net_pay_vnd'] IS DISTINCT FROM '895000' THEN RAISE EXCEPTION 'preview total'; END IF;
END$$;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000201';
SELECT save_payroll_period_v2(u(1),2026,11,'2026-11-01','2026-11-30',jsonb_build_array(calculate_club_payroll(u(1),'2026-11-01','2026-11-30')->'dealers'->u(230)::text),u(220)) IS NOT NULL;
SELECT id AS period_id FROM payroll_periods WHERE club_id=u(1) AND period_year=2026 AND period_month=11 \gset
SELECT transition_payroll_status_secure(:'period_id','draft','submitted');
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
SELECT transition_payroll_status_secure(:'period_id','submitted','approved');
SELECT transition_payroll_status_secure(:'period_id','approved','locked');
SELECT set_payroll_delegate_v1(u(1),u(214),u(204),'pay',true);
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000204';
SELECT prepare_payroll_payment_secure(:'period_id','bank_transfer') IS NOT NULL;
SELECT set_config('test.period',:'period_id',true) IS NOT NULL;
DO $$BEGIN
 BEGIN PERFORM prepare_payroll_payment_secure(current_setting('test.period')::uuid,'bank_transfer');RAISE EXCEPTION 'repeat prepare';EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'Expected status locked,%' THEN RAISE; END IF;
 END;
END$$;
SELECT mark_payroll_paid_secure(:'period_id','TEST-PAY',now(),'TEST') IS NOT NULL;
DO $$BEGIN
 BEGIN PERFORM mark_payroll_paid_secure(current_setting('test.period')::uuid,'TEST-OTHER');RAISE EXCEPTION 'repeat pay';EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'Expected status payment_prepared,%' THEN RAISE; END IF;
 END;
 BEGIN PERFORM reconcile_payroll_payment_secure(current_setting('test.period')::uuid,'TEST-MATCH');RAISE EXCEPTION 'pay role reconciled';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
SELECT reconcile_payroll_payment_secure(:'period_id','TEST-MATCH','TEST') IS NOT NULL;
RESET ROLE;
SELECT status,total_net_vnd,dealer_count FROM payment_records WHERE period_id=:'period_id';
DO $$ DECLARE p uuid:=current_setting('test.period')::uuid;BEGIN
 IF (SELECT count(*) FROM payment_records)<>1 OR NOT EXISTS(
  SELECT 1 FROM payment_records WHERE period_id=p AND club_id=u(1) AND status='reconciled'
  AND total_net_vnd=895000 AND dealer_count=1 AND payment_method='bank_transfer'
  AND payment_ref='TEST-PAY' AND reconciliation_ref='TEST-MATCH'
  AND prepared_by=u(204) AND paid_by=u(204) AND reconciled_by=u(11))
 OR (SELECT sum(net_pay_vnd) FROM dealer_payroll WHERE period_id=p) IS DISTINCT FROM 895000
 THEN RAISE EXCEPTION 'receipt mismatch'; END IF;
END$$;
ROLLBACK;
\echo PASS-period-payment-authority