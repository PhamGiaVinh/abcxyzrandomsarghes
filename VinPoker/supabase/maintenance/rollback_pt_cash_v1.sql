-- Manual psql entry for the approved PT rollback only. Run in a fresh session
-- with autocommit enabled, never with -1. Disable PT screens and pause/drain
-- all writers first, including trusted jobs, service_role and in-flight calls.
-- Apply any required monthly payroll containment (4864/4863) separately.
-- Keep the pause through review and forward recovery. Never restore legacy ACLs.
\set ON_ERROR_STOP on
\set AUTOCOMMIT on
SET search_path = pg_catalog;
SET statement_timeout = '30s';

-- Commit the hold independently. Later failures must leave client writes off.
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE TEMP TABLE pt_hold_targets (
  fn oid PRIMARY KEY,
  removed_at integer,
  trusted boolean
) ON COMMIT PRESERVE ROWS;

INSERT INTO pg_temp.pt_hold_targets (fn, removed_at) VALUES
  ('public.pay_part_time_balance(uuid,text,text,text,text)'::regprocedure, NULL),
  ('public.pay_staff_pt_balance(uuid,text,text,text,text)'::regprocedure, NULL),
  ('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'::regprocedure, NULL),
  ('public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer,boolean)'::regprocedure, 4839),
  ('public.pt_cash_match_v1(uuid,uuid,bigint,text)'::regprocedure, 4837);

UPDATE pg_temp.pt_hold_targets SET trusted = has_function_privilege('service_role', fn, 'EXECUTE');

CREATE FUNCTION pg_temp.check_pt_hold(stage integer) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_proc p
    LEFT JOIN pg_temp.pt_hold_targets t ON t.fn = p.oid
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('pay_part_time_balance','pay_staff_pt_balance',
        'pay_finalized_part_time_payroll_statement','confirm_staff_pt_cash_v1','pt_cash_match_v1')
      AND t.fn IS NULL
  ) THEN
    RAISE EXCEPTION 'unexpected PT signature at %', stage;
  END IF;
  IF EXISTS (
    SELECT FROM pg_temp.pt_hold_targets t
    LEFT JOIN pg_proc p ON p.oid = t.fn
    WHERE (p.oid IS NULL) IS DISTINCT FROM coalesce(stage <= t.removed_at, false)
       OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
       OR has_function_privilege('anon', p.oid, 'EXECUTE')
       OR (p.oid IS NOT NULL AND t.trusted IS DISTINCT FROM
           has_function_privilege('service_role', p.oid, 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'PT writer or permissions changed at %', stage;
  END IF;
END $$;

DO $$ BEGIN
  IF to_regclass('private.pt_cash_source_v1') IS NULL
     OR to_regclass('private.pt_cash_match_v1') IS NULL
     OR to_regclass('private.pt_cash_source_retired_4837') IS NOT NULL
     OR to_regclass('private.pt_cash_match_retired_4837') IS NOT NULL
     OR (SELECT count(*) FROM private.pt_guards_4859) <> 5
     OR (SELECT count(*) FROM private.pt_functions_4838) <> 2 THEN
    RAISE EXCEPTION 'unexpected PT rollback baseline';
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION
  public.pay_part_time_balance(uuid,text,text,text,text),
  public.pay_staff_pt_balance(uuid,text,text,text,text),
  public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text),
  public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer,boolean),
  public.pt_cash_match_v1(uuid,uuid,bigint,text)
FROM PUBLIC, anon, authenticated;
SELECT pg_temp.check_pt_hold(4860);
COMMIT;

-- Preserve original restore scripts and their individual drift guards.
\ir ../pending-migrations/ROLLBACK_20270129004859_pt_guards_v1.sql
SELECT pg_temp.check_pt_hold(4859);
\ir ../pending-migrations/ROLLBACK_20270129004839_staff_fund_confirmation_v1.sql
SELECT pg_temp.check_pt_hold(4839);
\ir ../pending-migrations/ROLLBACK_20270129004838_pt_statement_delegation_v1.sql
SELECT pg_temp.check_pt_hold(4838);
\ir ../pending-migrations/ROLLBACK_20270129004837_pt_cash_sources_v1.sql
SELECT pg_temp.check_pt_hold(4837);
RESET statement_timeout;
RESET search_path;
