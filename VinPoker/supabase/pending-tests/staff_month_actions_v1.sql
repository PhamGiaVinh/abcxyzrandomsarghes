-- Disposable monthly fixture only. Every business row rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_129_month262' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR to_regnamespace('net') IS NOT NULL OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
INSERT INTO clubs VALUES(u(1),u(10)),(u(2),u(11));
INSERT INTO club_accountants VALUES(u(31),u(1),u(11)),(u(32),u(1),u(12));
INSERT INTO staff_salary_runs(id,club_id,period_year,period_month,status,employment_type,locked_by,net_vnd)
 VALUES(u(41),u(1),2027,1,'locked','full_time',u(11),200000),
 (u(42),u(1),2027,1,'locked','part_time',u(11),50000);
SET LOCAL ROLE authenticated;
DO $$
DECLARE result jsonb;
BEGIN
 PERFORM set_config('test.actor',u(20)::text,true);
 BEGIN PERFORM submit_staff_salary_month(u(1),2027,1); RAISE EXCEPTION 'non-member submitted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(11)::text,true);
 PERFORM submit_staff_salary_month(u(1),2027,1);
 BEGIN PERFORM approve_staff_salary_month(u(1),2027,1); RAISE EXCEPTION 'other club owner approved';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(10)::text,true);
 PERFORM set_payroll_delegate_v1(u(1),u(31),u(11),'approve',true);
 PERFORM set_payroll_delegate_v1(u(1),u(32),u(12),'approve',true);
 PERFORM set_config('test.actor',u(11)::text,true);
 BEGIN PERFORM approve_staff_salary_month(u(1),2027,1); RAISE EXCEPTION 'maker approved';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(12)::text,true);
 result:=approve_staff_salary_month(u(1),2027,1);
 IF result->>'status' IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'delegated approval failed'; END IF;
 BEGIN PERFORM mark_staff_salary_paid(u(41)); RAISE EXCEPTION 'reviewer paid without pay grant';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(10)::text,true);
 PERFORM set_payroll_delegate_v1(u(1),u(32),u(12),'pay',true);
 PERFORM set_config('test.actor',u(12)::text,true);
 result:=mark_staff_salary_paid(u(42));
 IF result->>'error' IS DISTINCT FROM 'PT_MONTHLY_PAYMENT_SUMMARY_ONLY' THEN RAISE EXCEPTION 'PT changed'; END IF;
 PERFORM mark_staff_salary_paid(u(41),'cash','first');
 result:=mark_staff_salary_paid(u(41),'cash','retry');
 IF result->>'idempotent' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'retry changed'; END IF;
 PERFORM set_config('test.actor',u(10)::text,true);
 PERFORM set_payroll_delegate_v1(u(1),u(32),u(12),'pay',false);
 PERFORM set_config('test.actor',u(12)::text,true);
 BEGIN PERFORM mark_staff_salary_paid(u(41)); RAISE EXCEPTION 'retired payment grant';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM staff_salary_runs WHERE id=u(41) AND payment_reference='first' AND paid_by=u(12) AND net_vnd=200000)
 OR NOT EXISTS(SELECT FROM staff_salary_runs WHERE id=u(42) AND status='locked' AND paid_by IS NULL AND net_vnd=50000)
 THEN RAISE EXCEPTION 'history mismatch'; END IF;
END $$;
-- Verify the same identity cannot approve a period they calculated even if
-- another accountant prepared and submitted the header.
UPDATE staff_salary_periods SET prepared_by=u(11), submitted_by=u(11), status='submitted';
UPDATE staff_salary_runs SET locked_by=u(10) WHERE id=u(41);
SET LOCAL ROLE authenticated;
DO $$
DECLARE rights jsonb;
BEGIN
 PERFORM set_config('test.actor',u(10)::text,true);
 rights:=public.staff_month_actions_v1(u(1),2027,1);
 IF rights->>'approve' IS DISTINCT FROM 'false' OR rights->>'pay' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'mixed ownership and maker'; END IF;
 BEGIN PERFORM approve_staff_salary_month(u(1),2027,1); RAISE EXCEPTION 'owner approved own run';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor',u(12)::text,true);
 rights:=public.staff_month_actions_v1(u(1),2027,1);
 IF rights->>'approve' IS DISTINCT FROM 'true' OR rights->>'pay' IS DISTINCT FROM 'false'
 OR (rights->>'actor')::uuid<>u(12) OR (rights->>'club_id')::uuid<>u(1)
 THEN RAISE EXCEPTION 'review grant scope'; END IF;
 BEGIN PERFORM public.staff_month_actions_v1(u(2),2027,1); RAISE EXCEPTION 'other club actions';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF reject_staff_salary_month(u(1),2027,1,'fixture')->>'status' IS DISTINCT FROM 'rejected'
 THEN RAISE EXCEPTION 'independent rejection'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo monthly action checks passed
