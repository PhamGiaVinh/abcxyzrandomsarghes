\set ON_ERROR_STOP on
-- Full native schema. All fixtures, payments, audit and role changes roll back.
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_payroll_authority_%' OR current_setting('port')<>'5548'
  OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN
  RAISE EXCEPTION 'isolated_payroll_authority_database_required'; END IF;
END; $local$;
-- FIXTURE
INSERT INTO public.dealers(id,club_id,user_id,full_name,employment_type,status,hourly_rate_vnd) VALUES
 ('17430000-0000-4000-8000-000000000023','17430000-0000-4000-8000-000000000011','17430000-0000-4000-8000-000000000005','PT A 700K TEST','part_time','active',70000),
 ('17430000-0000-4000-8000-000000000024','17430000-0000-4000-8000-000000000012',NULL,'PT B 300K TEST','part_time','active',60000),
 ('17430000-0000-4000-8000-000000000025','17430000-0000-4000-8000-000000000011',NULL,'PT C 700K TEST','part_time','active',70000);
INSERT INTO public.dealer_pt_wage_rate_history(dealer_id,hourly_rate_vnd,pt_eligible,effective_from)VALUES
 ('17430000-0000-4000-8000-000000000023',70000,true,now()-interval '12 hours'),
 ('17430000-0000-4000-8000-000000000024',60000,true,now()-interval '12 hours'),
 ('17430000-0000-4000-8000-000000000025',70000,true,now()-interval '12 hours');
INSERT INTO public.dealer_attendance(id,dealer_id,shift_date,status,current_state,check_in_time,check_out_time)VALUES
 ('17430000-0000-4000-8000-000000000061','17430000-0000-4000-8000-000000000023',current_date,'checked_out','available',now()-interval '11 hours',now()-interval '1 hour'),
 ('17430000-0000-4000-8000-000000000062','17430000-0000-4000-8000-000000000024',current_date,'checked_out','available',now()-interval '6 hours',now()-interval '1 hour'),
 ('17430000-0000-4000-8000-000000000063','17430000-0000-4000-8000-000000000025',current_date,'checked_out','available',now()-interval '11 hours',now()-interval '1 hour');
SET LOCAL ROLE service_role;
SELECT * FROM public.apply_club_operator_invite('17430000-0000-4000-8000-000000000001','17430000-0000-4000-8000-000000000011','17430000-0000-4000-8000-000000000003','r02-payroll-3@example.test','dealer_control',false,'not_required');
RESET ROLE;
CREATE TEMP TABLE pt_cases(label text PRIMARY KEY);
CREATE FUNCTION pg_temp.pt_check(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'PT_DIRECT: %',label;END IF;INSERT INTO pt_cases VALUES(label);END;$f$;
CREATE FUNCTION pg_temp.pt_pay(actor uuid,dealer uuid,key text)RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r jsonb;BEGIN
 PERFORM set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.pay_part_time_balance(dealer,'LOCAL_TEST','ROLLBACK_ONLY',key,'native authority proof');
 PERFORM set_config('role','none',true);RETURN r;
END;$f$;
CREATE FUNCTION pg_temp.pt_deny(actor uuid,dealer uuid,key text,label text)RETURNS void LANGUAGE plpgsql AS $f$
DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM pg_temp.pt_pay(actor,dealer,key);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 PERFORM set_config('role','none',true);PERFORM pg_temp.pt_check(denied,label);
END;$f$;
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000006','17430000-0000-4000-8000-000000000023','global-key','ambient global club_admin cannot pay foreign A');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000004','17430000-0000-4000-8000-000000000023','accountant-key','accountant cannot pay A');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000003','17430000-0000-4000-8000-000000000023','dc-key','DC A and cashier B cannot pay A');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000002','17430000-0000-4000-8000-000000000023','foreign-owner-key','owner B cannot pay A');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000005','17430000-0000-4000-8000-000000000023','employee-key','employee cannot pay own wage');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000008','17430000-0000-4000-8000-000000000023','stranger-key','stranger cannot pay A');
SELECT pg_temp.pt_deny(NULL,'17430000-0000-4000-8000-000000000023','null-key','missing actor cannot pay');
SELECT pg_temp.pt_check((SELECT count(*)=0 FROM public.dealer_pt_wage_payments WHERE dealer_id IN('17430000-0000-4000-8000-000000000023','17430000-0000-4000-8000-000000000024','17430000-0000-4000-8000-000000000025')),'denied actors created no payments');
CREATE TEMP TABLE first_pt AS SELECT pg_temp.pt_pay('17430000-0000-4000-8000-000000000001','17430000-0000-4000-8000-000000000023','owner-key')r;
SELECT pg_temp.pt_check((SELECT (r->>'amount_vnd')::bigint=700000 AND (r->>'idempotent')::boolean=false FROM first_pt),'owner pays server 700000');
SELECT pg_temp.pt_check((public._pt_wage_balance('17430000-0000-4000-8000-000000000023')->>'balance_vnd')::bigint=0,'owner payment consumes exact balance');
SELECT pg_temp.pt_check((pg_temp.pt_pay('17430000-0000-4000-8000-000000000001','17430000-0000-4000-8000-000000000023','owner-key')->>'payment_id')=(SELECT r->>'payment_id' FROM first_pt),'same key returns same receipt');
SELECT pg_temp.pt_deny('17430000-0000-4000-8000-000000000006','17430000-0000-4000-8000-000000000023','owner-key','ambient marker cannot replay owner receipt');
DO $zero$ DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM pg_temp.pt_pay('17430000-0000-4000-8000-000000000001','17430000-0000-4000-8000-000000000023','new-key');
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='Balance is zero' THEN denied:=true;ELSE RAISE;END IF;END;
 PERFORM set_config('role','none',true);PERFORM pg_temp.pt_check(denied,'new key cannot pay consumed balance');END;$zero$;
SELECT pg_temp.pt_check((pg_temp.pt_pay('17430000-0000-4000-8000-000000000003','17430000-0000-4000-8000-000000000024','cashier-key')->>'amount_vnd')::bigint=300000,'cashier B pays server 300000');
SELECT pg_temp.pt_check((pg_temp.pt_pay('17430000-0000-4000-8000-000000000007','17430000-0000-4000-8000-000000000025','sa-key')->>'amount_vnd')::bigint=700000,'superadmin pays server 700000');
SELECT set_config('request.jwt.claim.sub','17430000-0000-4000-8000-000000000005',true);
SELECT set_config('request.jwt.claims','{"sub":"17430000-0000-4000-8000-000000000005","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE employee_pt AS SELECT public.get_my_pt_wage('17430000-0000-4000-8000-000000000023')r;
RESET ROLE;
SELECT pg_temp.pt_check((SELECT (r->>'balance_vnd')::bigint=0 AND jsonb_array_length(r->'recent_payments')=1 AND r->'recent_payments'->0->>'id'=(SELECT r->>'payment_id' FROM first_pt) AND (r->'recent_payments'->0->>'amount_vnd')::bigint=700000 FROM employee_pt),'employee reads same 700000 receipt and zero balance');
SELECT pg_temp.pt_check((SELECT count(*)=1 AND sum(amount_vnd)=700000 FROM public.dealer_pt_wage_payments WHERE dealer_id='17430000-0000-4000-8000-000000000023'),'one effective A payment conserves 700000');
SELECT jsonb_build_object('result','PASS','cases',(SELECT count(*) FROM pt_cases),'fixtureRolledBack',true);
ROLLBACK;
