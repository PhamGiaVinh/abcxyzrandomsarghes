-- Run BEFORE promotion on an isolated copy of the reviewed catalog.
-- Capture the single text result with psql -XqAt -v ON_ERROR_STOP=1. Protect it as an admin artifact.
-- Reopening historical grants requires owner approval. Never replay old migrations.
-- Publish the artifact only on exit 0. Never overwrite a verified capture.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
DO $capture$
BEGIN
 IF to_regprocedure('public.payroll_club_scope_v1(uuid,boolean)') IS NOT NULL
 OR pg_get_functiondef('public.assert_payroll_actor(uuid)'::regprocedure) NOT ILIKE '%cashier%'
 OR pg_get_functiondef('public._assert_dealer_payroll_statement_actor(uuid)'::regprocedure) NOT ILIKE '%cashier%'
 OR EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND policyname IN
   ('payroll_period_scope_v1','payroll_row_scope_v1','payroll_adjustment_scope_v1','payroll_payment_scope_v1'))
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND cmd='SELECT' AND qual IS NOT NULL
     AND (tablename,policyname) IN (
       ('dealer_pt_wage_payments','pt_wage_select_operator'),
       ('staff_pt_wage_payments','staff_pt_wage_select_operator'),
       ('staff_salary_runs','staff_salary_runs_select_operator'),
       ('staff_salary_periods','staff_salary_periods_select_operator'))) <> 4
 THEN RAISE EXCEPTION 'payroll_capture_requires_pre_migration_catalog'; END IF;
END $capture$;

WITH originals AS (
 -- psql on Windows can translate embedded newlines on export. Keep each
 -- definition on one physical line and verify the exact restored catalog text.
 SELECT 10 AS position, format('DO %L;',format($body$
DECLARE original text := %L::json #>> '{}';
BEGIN
 EXECUTE original;
 IF pg_get_functiondef(%L::regprocedure) IS DISTINCT FROM original THEN
   RAISE EXCEPTION 'payroll_function_restore_mismatch';
 END IF;
END
$body$,to_json(pg_get_functiondef(signature::regprocedure))::text,signature)) AS ddl
 FROM unnest(ARRAY[
 'public.assert_payroll_actor(uuid)',
 'public._assert_dealer_payroll_statement_actor(uuid)',
 'public.get_club_pt_wages(uuid)',
 'public.get_club_staff_payroll(uuid,timestamptz,timestamptz)',
 'public.pay_staff_pt_balance(uuid,text,text,text,text)',
 'public.pay_part_time_balance(uuid,text,text,text,text)',
 'public.get_dealer_payroll(uuid,date,date)',
 'public.get_shift_payroll_summary(uuid,date)'
 ]) signature
 UNION ALL
 SELECT 20, format('ALTER POLICY %I ON public.%I USING (%s);',policyname,tablename,qual)
 FROM pg_policies WHERE schemaname='public' AND cmd='SELECT' AND qual IS NOT NULL AND
 (tablename,policyname) IN (('dealer_pt_wage_payments','pt_wage_select_operator'),
 ('staff_pt_wage_payments','staff_pt_wage_select_operator'),
 ('staff_salary_runs','staff_salary_runs_select_operator'),
 ('staff_salary_periods','staff_salary_periods_select_operator'))
)
-- Preserve the pre-apply access record for review, never replay these privileges.
, access_snapshot AS (
 SELECT string_agg(format('-- Before apply %s EXECUTE anon=%s authenticated=%s',
   signature,has_function_privilege('anon',signature::regprocedure,'EXECUTE'),
   has_function_privilege('authenticated',signature::regprocedure,'EXECUTE')), E'\n' ORDER BY signature) AS note
 FROM unnest(ARRAY['public.assert_payroll_actor(uuid)',
   'public._assert_dealer_payroll_statement_actor(uuid)']) signature
)
SELECT CASE WHEN count(*)=12 THEN
 E'BEGIN;\n' || (SELECT note FROM access_snapshot) || E'\n' || string_agg(ddl,E'\n' ORDER BY position,ddl) ||
 $rollback$
-- Replacing function bodies preserves current ACLs. Old helper grants must stay closed.
DO $check_access$
BEGIN
 IF EXISTS (
   SELECT FROM unnest(ARRAY['public.assert_payroll_actor(uuid)',
     'public._assert_dealer_payroll_statement_actor(uuid)']) signature
   WHERE has_function_privilege('anon',signature::regprocedure,'EXECUTE')
      OR has_function_privilege('authenticated',signature::regprocedure,'EXECUTE')
 ) THEN RAISE EXCEPTION 'unexpected_payroll_helper_access'; END IF;
END $check_access$;
DROP POLICY payroll_adjustment_scope_v1 ON public.payroll_adjustments;
DROP POLICY payroll_payment_scope_v1 ON public.payment_records;
DROP POLICY payroll_period_scope_v1 ON public.payroll_periods;
DROP POLICY payroll_row_scope_v1 ON public.dealer_payroll;
DROP FUNCTION public.payroll_club_scope_v1(uuid,boolean);
COMMIT;
$rollback$ ELSE 'ERROR: check payroll catalog drift' END AS rollback_sql FROM originals;
COMMIT;
