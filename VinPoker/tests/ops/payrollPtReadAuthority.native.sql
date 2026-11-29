\set ON_ERROR_STOP on
-- Existing full captured schema only. Runner injects unique synthetic fixtures.
-- Entire fixture, permission changes and reads roll back. No payroll writes.
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_payroll_authority_%'
  OR current_setting('port')<>'5548'
  OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN
  RAISE EXCEPTION 'isolated_payroll_authority_database_required'; END IF;
END; $local$;
-- FIXTURE
INSERT INTO public.dealers(id,club_id,full_name,employment_type,status,hourly_rate_vnd) VALUES
 ('17420000-0000-4000-8000-000000000023','17420000-0000-4000-8000-000000000011','E05 PT A TEST','part_time','active',65000),
 ('17420000-0000-4000-8000-000000000024','17420000-0000-4000-8000-000000000012','E05 PT B TEST','part_time','active',70000);
SET LOCAL ROLE service_role;
SELECT * FROM public.apply_club_operator_invite(
 '17420000-0000-4000-8000-000000000001','17420000-0000-4000-8000-000000000011',
 '17420000-0000-4000-8000-000000000003','r02-payroll-3@example.test','dealer_control',false,'not_required');
RESET ROLE;
CREATE TEMP TABLE pt_read_results(label text PRIMARY KEY);
CREATE TEMP TABLE pt_financial_before AS
 SELECT md5(jsonb_agg(row ORDER BY row::text)::text) AS digest FROM (
  SELECT to_jsonb(p) AS row FROM public.dealer_payroll p WHERE club_id IN ('17420000-0000-4000-8000-000000000011','17420000-0000-4000-8000-000000000012')
  UNION ALL SELECT to_jsonb(p) FROM public.payment_records p WHERE club_id IN ('17420000-0000-4000-8000-000000000011','17420000-0000-4000-8000-000000000012')
 )s;
CREATE FUNCTION pg_temp.check_pt_read(actor uuid,club uuid,allowed boolean,label text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE denied boolean:=false; result jsonb; expected_name text; expected_rate int;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 BEGIN result:=public.get_club_pt_wages(club);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 PERFORM set_config('role','none',true);
 IF allowed=denied THEN RAISE EXCEPTION 'PT_READ_AUTHORITY: % (denied=%)',label,denied; END IF;
 IF allowed THEN
  expected_name:=CASE WHEN club='17420000-0000-4000-8000-000000000011' THEN 'E05 PT A TEST' ELSE 'E05 PT B TEST' END;
  expected_rate:=CASE WHEN club='17420000-0000-4000-8000-000000000011' THEN 65000 ELSE 70000 END;
  IF result->>'club_id' IS DISTINCT FROM club::text
   OR jsonb_array_length(result->'dealers')<>1
   OR result->'dealers'->0->>'full_name' IS DISTINCT FROM expected_name
   OR (result->'dealers'->0->>'hourly_rate_vnd')::int IS DISTINCT FROM expected_rate THEN
   RAISE EXCEPTION 'PT_READ_WRONG_CLUB_DATA: %',label; END IF;
 END IF;
 INSERT INTO pt_read_results VALUES(label);
END; $fn$;
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000011',true,'accountant A reads A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000001','17420000-0000-4000-8000-000000000011',true,'owner A reads A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000003','17420000-0000-4000-8000-000000000012',true,'cashier B reads B without global role');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000007','17420000-0000-4000-8000-000000000011',true,'superadmin reads A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000007','17420000-0000-4000-8000-000000000012',true,'superadmin reads B');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000001','17420000-0000-4000-8000-000000000012',false,'owner A cannot read B');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000012',false,'accountant A cannot read B');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000003','17420000-0000-4000-8000-000000000011',false,'Dealer Control A and cashier B cannot read A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000006','17420000-0000-4000-8000-000000000011',false,'ambient club_admin cannot read A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000008','17420000-0000-4000-8000-000000000011',false,'stranger cannot read A');
SELECT pg_temp.check_pt_read(NULL,'17420000-0000-4000-8000-000000000011',false,'no actor cannot read A');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000001','17420000-0000-4000-8000-000000000099',false,'foreign nonexistent club denied');
INSERT INTO public.club_accountants(club_id,user_id,granted_by) VALUES
 ('17420000-0000-4000-8000-000000000012','17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000002');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000012',true,'new accountant B grant works');
DELETE FROM public.club_accountants WHERE club_id='17420000-0000-4000-8000-000000000011' AND user_id='17420000-0000-4000-8000-000000000004';
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000011',false,'revoked accountant A denied');
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000004','17420000-0000-4000-8000-000000000012',true,'revoked A retains B');
UPDATE public.clubs SET owner_id='17420000-0000-4000-8000-000000000008' WHERE id='17420000-0000-4000-8000-000000000011';
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000001','17420000-0000-4000-8000-000000000011',false,'former owner A denied');
DELETE FROM public.club_cashiers WHERE club_id='17420000-0000-4000-8000-000000000012' AND user_id='17420000-0000-4000-8000-000000000003';
SELECT pg_temp.check_pt_read('17420000-0000-4000-8000-000000000003','17420000-0000-4000-8000-000000000012',false,'former cashier B denied');
DO $integrity$ DECLARE after_digest text; BEGIN
 SELECT md5(jsonb_agg(row ORDER BY row::text)::text) INTO after_digest FROM (
  SELECT to_jsonb(p) AS row FROM public.dealer_payroll p WHERE club_id IN ('17420000-0000-4000-8000-000000000011','17420000-0000-4000-8000-000000000012')
  UNION ALL SELECT to_jsonb(p) FROM public.payment_records p WHERE club_id IN ('17420000-0000-4000-8000-000000000011','17420000-0000-4000-8000-000000000012')
 )s;
 IF after_digest IS DISTINCT FROM (SELECT digest FROM pt_financial_before) THEN RAISE EXCEPTION 'PT_READ_CHANGED_PAYROLL_HISTORY'; END IF;
 IF has_function_privilege('anon','public.get_club_pt_wages(uuid)','EXECUTE') THEN RAISE EXCEPTION 'PT_READER_ANON_EXECUTE'; END IF;
END; $integrity$;
SELECT jsonb_build_object('result','PASS','cases',(SELECT count(*) FROM pt_read_results),'payrollHistoryUnchanged',true,'fixtureRolledBack',true);
ROLLBACK;
