-- Run BEFORE promotion on an isolated copy of the reviewed catalog.
-- Capture the single text result with psql -XAt. Protect it as an admin artifact.
-- Reopening historical grants requires owner approval. Never replay old migrations.
WITH originals AS (
 SELECT 10 AS position, pg_get_functiondef(signature::regprocedure) || ';' AS ddl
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
SELECT CASE WHEN count(*)=12 THEN
 E'BEGIN;\n' || string_agg(ddl,E'\n' ORDER BY position,ddl) ||
 $rollback$
DROP POLICY payroll_adjustment_scope_v1 ON public.payroll_adjustments;
DROP POLICY payroll_payment_scope_v1 ON public.payment_records;
DROP POLICY payroll_period_scope_v1 ON public.payroll_periods;
DROP POLICY payroll_row_scope_v1 ON public.dealer_payroll;
DROP FUNCTION public.payroll_club_scope_v1(uuid,boolean);
COMMIT;
$rollback$ ELSE 'ERROR: check payroll catalog drift' END FROM originals;
