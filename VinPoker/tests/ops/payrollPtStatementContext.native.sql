\set ON_ERROR_STOP on
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_payroll_authority_%' OR current_setting('port')<>'5548'
  OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN RAISE EXCEPTION 'isolated_payroll_authority_database_required';END IF;
END;$local$;
-- FIXTURE
-- PT_FIXTURE
CREATE TEMP TABLE context_cases(label text PRIMARY KEY);
CREATE FUNCTION pg_temp.context_check(ok boolean,label text)RETURNS void LANGUAGE plpgsql AS $f$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'PT_CONTEXT: %',label;END IF;INSERT INTO context_cases VALUES(label);END;$f$;
CREATE FUNCTION pg_temp.context_read(actor uuid,club uuid,dealer uuid,request uuid)RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r jsonb;BEGIN
 PERFORM set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.get_part_time_payroll_statement_status_v1(club,dealer,request);
 PERFORM set_config('role','none',true);RETURN r;
END;$f$;
CREATE FUNCTION pg_temp.context_denied(actor uuid,club uuid,dealer uuid,request uuid,label text)RETURNS void LANGUAGE plpgsql AS $f$
DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM pg_temp.context_read(actor,club,dealer,request);EXCEPTION WHEN insufficient_privilege OR no_data_found THEN denied:=true;END;
 PERFORM set_config('role','none',true);PERFORM pg_temp.context_check(denied,label);
END;$f$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17440000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"17440000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT public.finalize_part_time_payroll_statement('17440000-0000-4000-8000-000000000071','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','native context TEST',NULL);
SELECT set_config('request.jwt.claim.sub','17440000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"17440000-0000-4000-8000-000000000002","role":"authenticated"}',true);
SELECT public.finalize_part_time_payroll_statement('17440000-0000-4000-8000-000000000072','17440000-0000-4000-8000-000000000012','17440000-0000-4000-8000-000000000024','native context TEST',NULL);
RESET ROLE;
CREATE TEMP TABLE context_before AS
 SELECT md5(jsonb_agg(row ORDER BY row::text)::text)digest FROM(
 SELECT to_jsonb(s)row FROM public.dealer_payroll_statements s WHERE club_id IN('17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000012')
 UNION ALL SELECT to_jsonb(s) FROM public.dealer_pt_wage_settlements s WHERE club_id IN('17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000012'))q;
CREATE TEMP TABLE context_a AS SELECT pg_temp.context_read('17440000-0000-4000-8000-000000000001','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000071')r;
SELECT pg_temp.context_check((SELECT (r->>'net_amount_vnd')::bigint=700000 AND (r->>'covered_from')::timestamptz=s.covered_from AND (r->>'covered_to')::timestamptz=s.covered_to FROM context_a CROSS JOIN public.dealer_pt_wage_settlements s WHERE s.statement_id=(r->>'statement_id')::uuid),'owner sees exact saved A interval and700000');
SELECT pg_temp.context_check((pg_temp.context_read('17440000-0000-4000-8000-000000000003','17440000-0000-4000-8000-000000000012','17440000-0000-4000-8000-000000000024','17440000-0000-4000-8000-000000000072')->>'net_amount_vnd')::bigint=300000,'cashier B reads B');
SELECT pg_temp.context_denied('17440000-0000-4000-8000-000000000003','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000071','cashier B cannot read A');
SELECT pg_temp.context_denied('17440000-0000-4000-8000-000000000003','17440000-0000-4000-8000-000000000012','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000071','club B cannot carry A dealer');
SELECT pg_temp.context_denied('17440000-0000-4000-8000-000000000006','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000071','ambient club_admin denied');
SELECT pg_temp.context_denied(NULL,'17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000071','missing actor denied');
SELECT pg_temp.context_check(pg_temp.context_read('17440000-0000-4000-8000-000000000001','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023','17440000-0000-4000-8000-000000000073')IS NULL,'uncommitted request remains null');
SELECT pg_temp.context_check((SELECT (pg_temp.context_read('17440000-0000-4000-8000-000000000001','17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000023',NULL)->>'statement_hash')=r->>'statement_hash' FROM context_a),'latest read retains immutable hash');
SELECT pg_temp.context_check((SELECT digest=(SELECT md5(jsonb_agg(row ORDER BY row::text)::text) FROM(SELECT to_jsonb(s)row FROM public.dealer_payroll_statements s WHERE club_id IN('17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000012') UNION ALL SELECT to_jsonb(s) FROM public.dealer_pt_wage_settlements s WHERE club_id IN('17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000012'))q) FROM context_before),'reads leave statements and settlements unchanged');
SELECT pg_temp.context_check((SELECT count(*)=0 FROM public.dealer_pt_wage_payments WHERE club_id IN('17440000-0000-4000-8000-000000000011','17440000-0000-4000-8000-000000000012')),'context reads do not pay');
SELECT jsonb_build_object('result','PASS','cases',(SELECT count(*) FROM context_cases),'fixtureRolledBack',true);
ROLLBACK;
