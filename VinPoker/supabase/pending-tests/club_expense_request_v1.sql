-- TEST ONLY, rollback-only. Proposed V11 contract, not a production RPC claim.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '10s';
DO $$ BEGIN
  IF current_database() <> 'vinpoker_ops_scheduled_auth_v3' THEN
    RAISE EXCEPTION 'Explicit owned TEST fixture required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.clubs
    WHERE id = 'e1960000-0000-4000-8000-000000000010'
      AND name LIKE '%TEST%'
  ) THEN RAISE EXCEPTION 'Synthetic club fixture missing'; END IF;
END $$;

SELECT set_config('request.jwt.claim.sub', owner_id::text, true)
FROM public.clubs WHERE id = 'e1960000-0000-4000-8000-000000000010';
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims', jsonb_build_object(
  'sub', owner_id, 'role', 'authenticated'
)::text, true)
FROM public.clubs WHERE id = 'e1960000-0000-4000-8000-000000000010';

CREATE TEMP TABLE expense_request_probe_before AS
SELECT count(*) AS rows, COALESCE(sum(amount_vnd), 0) AS amount
FROM public.club_expenses WHERE club_id = 'e1960000-0000-4000-8000-000000000010';
GRANT SELECT ON expense_request_probe_before TO authenticated;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_key uuid := gen_random_uuid();
  v_receipt jsonb;
  v_replay jsonb;
BEGIN
  v_receipt := public.submit_club_expense_request_v1(
    p_club_id => 'e1960000-0000-4000-8000-000000000010'::uuid,
    p_request_id => v_key,
    p_category => 'supplies'::public.expense_category,
    p_amount_vnd => 50000::bigint,
    p_incurred_at => transaction_timestamp(),
    p_description => 'LOCAL TEST unexpected supplies request'
  );
  ASSERT v_receipt->>'status' = 'ok', v_receipt::text;
  ASSERT (v_receipt->>'request_id')::uuid = v_key, v_receipt::text;
  ASSERT v_receipt->>'state' = 'submitted', v_receipt::text;
  ASSERT (v_receipt->>'idempotent')::boolean = false, v_receipt::text;
  v_replay := public.submit_club_expense_request_v1(
    p_club_id => 'e1960000-0000-4000-8000-000000000010'::uuid,
    p_request_id => v_key,
    p_category => 'supplies'::public.expense_category,
    p_amount_vnd => 50000::bigint,
    p_incurred_at => transaction_timestamp(),
    p_description => 'LOCAL TEST unexpected supplies request'
  );
  ASSERT (v_replay->>'request_id')::uuid = v_key, v_replay::text;
  ASSERT (v_replay->>'idempotent')::boolean = true, v_replay::text;
  ASSERT (SELECT count(*) FROM public.club_expenses
    WHERE club_id = 'e1960000-0000-4000-8000-000000000010') =
    (SELECT rows FROM expense_request_probe_before), 'Request must not book an expense';
  ASSERT (SELECT COALESCE(sum(amount_vnd), 0) FROM public.club_expenses
    WHERE club_id = 'e1960000-0000-4000-8000-000000000010') =
    (SELECT amount FROM expense_request_probe_before), 'Request must not change cost totals';
END $$;
ROLLBACK;
