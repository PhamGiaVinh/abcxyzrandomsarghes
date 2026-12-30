-- Destructive integration test. Fresh local, disposable PostgreSQL clone only.
-- Seed both cash sources and at least one match. Run monthly containment first
-- where required. Re-run only on a new clone, with psql -X -f.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() !~ '^vinpoker_ops_hold[0-9]+$'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR current_setting('is_superuser') <> 'on' THEN
    RAISE EXCEPTION 'requires local PT rollback test clone';
  END IF;
  IF NOT EXISTS (SELECT FROM private.pt_cash_source_v1 WHERE source = 'staff_fund')
     OR NOT EXISTS (SELECT FROM private.pt_cash_source_v1 WHERE source = 'club_vault')
     OR NOT EXISTS (SELECT FROM private.pt_cash_match_v1) THEN
    RAISE EXCEPTION 'missing cash fixtures';
  END IF;
END $$;

-- View dependencies follow the original table OIDs through renames.
CREATE TEMP VIEW pt_history AS
  SELECT 'staff' AS kind, to_jsonb(r) AS item FROM public.staff_pt_wage_payments r
  UNION ALL SELECT 'dealer', to_jsonb(r) FROM public.dealer_pt_wage_payments r
  UNION ALL SELECT 'source', to_jsonb(r) FROM private.pt_cash_source_v1 r
  UNION ALL SELECT 'match', to_jsonb(r) FROM private.pt_cash_match_v1 r
  UNION ALL SELECT 'audit', to_jsonb(r) FROM public.payroll_audit_log r;
CREATE TEMP TABLE before_pt AS TABLE pt_history;

\ir ../maintenance/rollback_pt_cash_v1.sql

DO $$ BEGIN
  IF EXISTS (TABLE before_pt EXCEPT ALL TABLE pt_history)
     OR EXISTS (TABLE pt_history EXCEPT ALL TABLE before_pt)
     OR to_regclass('private.pt_cash_source_retired_4837') IS NULL
     OR to_regclass('private.pt_cash_match_retired_4837') IS NULL
     OR to_regclass('private.pt_cash_source_v1') IS NOT NULL
     OR to_regclass('private.pt_cash_match_v1') IS NOT NULL THEN
    RAISE EXCEPTION 'PT history changed or retirement incomplete';
  END IF;
  IF EXISTS (
    SELECT FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname IN ('pay_part_time_balance','pay_staff_pt_balance',
          'pay_finalized_part_time_payroll_statement','confirm_staff_pt_cash_v1','pt_cash_match_v1')
      AND (has_function_privilege('authenticated', oid, 'EXECUTE')
           OR has_function_privilege('anon', oid, 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'PT execution still granted';
  END IF;
END $$;
