-- Native public RPC + RLS regression. Entire fixture is rolled back, including RED writes.
BEGIN;
DO $$ BEGIN
 ASSERT current_database() IN ('vinpoker_ops_l02','vinpoker_payroll_authority_20261127');
 ASSERT NOT EXISTS(SELECT 1 FROM auth.users WHERE id::text LIKE '17610000-%');
END $$;
INSERT INTO auth.users(id) SELECT ('17610000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(1,7)n;
INSERT INTO public.profiles(user_id,display_name)
 SELECT id,'Staff salary scope TEST '||right(id::text,1) FROM auth.users WHERE id::text LIKE '17610000-%';
INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 ('17610000-0000-4000-8000-000000000011','17610000-0000-4000-8000-000000000001','Salary A TEST','TEST','approved'),
 ('17610000-0000-4000-8000-000000000012','17610000-0000-4000-8000-000000000002','Salary B TEST','TEST','approved');
INSERT INTO public.user_roles(user_id,role) VALUES
 ('17610000-0000-4000-8000-000000000004','club_admin'),
 ('17610000-0000-4000-8000-000000000006','super_admin') ON CONFLICT DO NOTHING;
INSERT INTO public.club_accountants(club_id,user_id,granted_by) VALUES
 ('17610000-0000-4000-8000-000000000011','17610000-0000-4000-8000-000000000003','17610000-0000-4000-8000-000000000001'),
 ('17610000-0000-4000-8000-000000000012','17610000-0000-4000-8000-000000000004','17610000-0000-4000-8000-000000000002'),
 ('17610000-0000-4000-8000-000000000012','17610000-0000-4000-8000-000000000001','17610000-0000-4000-8000-000000000002');
INSERT INTO public.staff(id,club_id,user_id,full_name,department,employment_type,monthly_salary_vnd) VALUES
 ('17610000-0000-4000-8000-000000000021','17610000-0000-4000-8000-000000000011','17610000-0000-4000-8000-000000000005','Staff A TEST','service','full_time',5000000),
 ('17610000-0000-4000-8000-000000000022','17610000-0000-4000-8000-000000000012',NULL,'Staff B TEST','service','full_time',2000000);
INSERT INTO public.staff_salary_runs(id,club_id,staff_id,period_year,period_month,employment_type,worked_days,gross_vnd,manual_bhxh_vnd,manual_tax_vnd,net_vnd,status,locked_by) VALUES
 ('17610000-0000-4000-8000-000000000031','17610000-0000-4000-8000-000000000011','17610000-0000-4000-8000-000000000021',2026,11,'full_time',25,5000000,0,0,5000000,'locked','17610000-0000-4000-8000-000000000001'),
 ('17610000-0000-4000-8000-000000000032','17610000-0000-4000-8000-000000000012','17610000-0000-4000-8000-000000000022',2026,11,'full_time',10,2000000,0,0,2000000,'locked','17610000-0000-4000-8000-000000000002');
INSERT INTO public.staff_salary_periods(club_id,period_year,period_month,status,prepared_by,prepared_at,approved_by,approved_at)
 SELECT club_id,2026,11,'approved',locked_by,now(),locked_by,now() FROM public.staff_salary_runs WHERE id::text LIKE '17610000-%';
CREATE TEMP TABLE results(label text,passed boolean);
CREATE FUNCTION pg_temp.check_scope(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO results VALUES(label,coalesce(ok,false));RAISE NOTICE '%: %',CASE WHEN coalesce(ok,false) THEN 'PASS' ELSE 'FAIL' END,label;
END $$;
CREATE FUNCTION pg_temp.as_actor(n integer,statement text) RETURNS jsonb LANGUAGE plpgsql AS $$ DECLARE result jsonb;actor text;BEGIN
 actor:=CASE WHEN n IS NULL THEN NULL ELSE '17610000-0000-4000-8000-'||lpad(n::text,12,'0') END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(actor,''),true);
 SET LOCAL ROLE authenticated;EXECUTE statement INTO result;RESET ROLE;RETURN result;
 EXCEPTION WHEN insufficient_privilege THEN RESET ROLE;RETURN jsonb_build_object('denied',true);END $$;
SELECT pg_temp.check_scope(public.has_role('17610000-0000-4000-8000-000000000004','club_admin'),'foreign accountant retains ambient marker');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'denied')::boolean,'B accountant/global marker cannot read report A');
SELECT pg_temp.check_scope((pg_temp.as_actor(2,$s$SELECT public.get_staff_salary_month('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'denied')::boolean,'owner B cannot preview A');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT to_jsonb(count(*)) FROM public.staff_salary_runs WHERE club_id='17610000-0000-4000-8000-000000000011'$s$))='0'::jsonb,'RLS hides A salary runs from B marker');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT to_jsonb(count(*)) FROM public.staff_salary_periods WHERE club_id='17610000-0000-4000-8000-000000000011'$s$))='0'::jsonb,'RLS hides A salary periods from B marker');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT to_jsonb(count(*)) FROM public.staff WHERE club_id='17610000-0000-4000-8000-000000000011'$s$))='0'::jsonb,'RLS hides A staff salary rate from B marker');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT to_jsonb(count(*)) FROM public.staff WHERE club_id='17610000-0000-4000-8000-000000000012'$s$))='1'::jsonb,'same B accountant retains directory rate access');
SELECT pg_temp.check_scope((pg_temp.as_actor(5,$s$SELECT to_jsonb(count(*)) FROM public.staff WHERE id='17610000-0000-4000-8000-000000000021'$s$))='1'::jsonb,'employee retains own staff row');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000012',2026,11)$s$)->>'total_net_vnd')::bigint=2000000,'same B accountant reads B');
SELECT pg_temp.check_scope((pg_temp.as_actor(1,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'total_net_vnd')::bigint=5000000,'owner A reads A');
SELECT pg_temp.check_scope((pg_temp.as_actor(1,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000012',2026,11)$s$)->>'total_net_vnd')::bigint=2000000,'owner A also accountant B reads B');
SELECT pg_temp.check_scope((pg_temp.as_actor(6,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'total_net_vnd')::bigint=5000000,'explicit super admin reads A');
SELECT pg_temp.check_scope((pg_temp.as_actor(5,$s$SELECT to_jsonb(count(*)) FROM public.staff_salary_runs WHERE id='17610000-0000-4000-8000-000000000031'$s$))='1'::jsonb,'employee retains own base row');
SELECT pg_temp.check_scope((pg_temp.as_actor(5,$s$SELECT to_jsonb(count(*)) FROM public.staff_salary_runs WHERE club_id='17610000-0000-4000-8000-000000000012'$s$))='0'::jsonb,'employee cannot read B rows');
SELECT pg_temp.check_scope((pg_temp.as_actor(NULL,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'denied')::boolean,'missing actor denied');
SELECT pg_temp.check_scope((pg_temp.as_actor(7,$s$SELECT public.get_staff_salary_report('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'denied')::boolean,'stranger denied');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.mark_staff_salary_paid('17610000-0000-4000-8000-000000000031','bank_transfer','TEST-FOREIGN')$s$)->>'denied')::boolean,'foreign marker cannot pay approved base A');
SELECT pg_temp.check_scope((SELECT status='locked' AND paid_at IS NULL FROM public.staff_salary_runs WHERE id='17610000-0000-4000-8000-000000000031'),'denied payment leaves original obligation unpaid');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.chot_staff_salary_month('17610000-0000-4000-8000-000000000011',2026,10)$s$)->>'denied')::boolean,'foreign marker cannot freeze A');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.submit_staff_salary_month('17610000-0000-4000-8000-000000000011',2026,11,NULL)$s$)->>'denied')::boolean,'foreign marker cannot submit A');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.approve_staff_salary_month('17610000-0000-4000-8000-000000000011',2026,11)$s$)->>'denied')::boolean,'foreign marker cannot approve A');
SELECT pg_temp.check_scope((pg_temp.as_actor(4,$s$SELECT public.reject_staff_salary_month('17610000-0000-4000-8000-000000000011',2026,11,'TEST')$s$)->>'denied')::boolean,'foreign marker cannot reject A');
-- Existing same-club accountant writer and immutable intent semantics remain intact.
SELECT pg_temp.check_scope((pg_temp.as_actor(3,$s$SELECT public.mark_staff_salary_paid('17610000-0000-4000-8000-000000000031','bank_transfer','TEST-VALID')$s$)->>'status')='paid','accountant A records exactly original 5M');
SELECT pg_temp.check_scope((pg_temp.as_actor(3,$s$SELECT public.mark_staff_salary_paid('17610000-0000-4000-8000-000000000031','bank_transfer','TEST-VALID')$s$)->>'idempotent')::boolean,'same intent returns saved receipt');
SELECT pg_temp.check_scope((pg_temp.as_actor(3,$s$SELECT public.mark_staff_salary_paid('17610000-0000-4000-8000-000000000031','cash',NULL)$s$)->>'error')='PAYMENT_INTENT_CONFLICT','different method reports conflict');
DO $$ BEGIN ASSERT NOT EXISTS(SELECT 1 FROM results WHERE NOT passed),'staff payroll club authority failures';END $$;
SELECT count(*) AS passed FROM results WHERE passed;
ROLLBACK;
