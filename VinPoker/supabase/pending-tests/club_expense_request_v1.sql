-- TEST ONLY, rollback-only. Proposed V11 contract, not a production RPC claim.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '10s';
DO $$ BEGIN
  IF position('vinpoker_ops_expense_' IN current_database())<>1
  OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'vinpoker-expense-requests-disposable-v1' THEN
    RAISE EXCEPTION 'Explicit owned TEST fixture required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.clubs
    WHERE id = 'e1960000-0000-4000-8000-000000000010'
      AND name LIKE '%TEST%'
  ) THEN RAISE EXCEPTION 'Synthetic club fixture missing'; END IF;
END $$;
\ir club_expense_request_auth_fixture_v1.sql

SELECT set_config('request.jwt.claim.sub', owner_id::text, true)
FROM public.clubs WHERE id = 'e1960000-0000-4000-8000-000000000010';
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims', pg_temp.expense_test_claims(owner_id)::text, true)
FROM public.clubs WHERE id = 'e1960000-0000-4000-8000-000000000010';

CREATE TEMP TABLE expense_request_probe_before AS
SELECT count(*) AS rows, COALESCE(sum(amount_vnd), 0) AS amount,
  (SELECT count(*) FROM public.club_expense_requests) AS request_rows,
  (SELECT count(*) FROM public.club_expense_request_events) AS event_rows
FROM public.club_expenses WHERE club_id = 'e1960000-0000-4000-8000-000000000010';
GRANT SELECT ON expense_request_probe_before TO authenticated;
CREATE TEMP TABLE expense_request_probe_context AS SELECT gen_random_uuid() AS id,
  (SELECT owner_id FROM public.clubs WHERE id='e1960000-0000-4000-8000-000000000010') AS actor,
  (SELECT owner_id FROM public.clubs WHERE id='e1960000-0000-4000-8000-000000000090') AS foreign_actor;
GRANT SELECT ON expense_request_probe_context TO authenticated;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_key uuid := (SELECT id FROM expense_request_probe_context);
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

DO $$
DECLARE
  v_key uuid := (SELECT id FROM expense_request_probe_context);
  v_actor uuid := (SELECT actor FROM expense_request_probe_context);
  v_foreign uuid := (SELECT foreign_actor FROM expense_request_probe_context);
  v_amount bigint;
  v_rejected boolean;
BEGIN
  FOREACH v_amount IN ARRAY ARRAY[0::bigint,-1::bigint,9007199254740992::bigint,NULL::bigint] LOOP
    v_rejected:=false;
    BEGIN
      PERFORM public.submit_club_expense_request_v1(
        'e1960000-0000-4000-8000-000000000010',gen_random_uuid(),'supplies',v_amount,
        transaction_timestamp(),'LOCAL TEST invalid amount');
    EXCEPTION WHEN SQLSTATE '22023' THEN v_rejected:=true;
    END;
    ASSERT v_rejected, 'Invalid amount accepted';
  END LOOP;
  v_rejected:=false;
  BEGIN
    PERFORM public.submit_club_expense_request_v1(
      'e1960000-0000-4000-8000-000000000010',v_key,'supplies',50001,
      transaction_timestamp(),'LOCAL TEST unexpected supplies request');
  EXCEPTION WHEN unique_violation THEN v_rejected:=true;
  END;
  ASSERT v_rejected, 'Conflicting payload reused an old receipt';
  -- Even a known receipt is unavailable to another club's owner.
  PERFORM set_config('request.jwt.claim.sub',v_foreign::text,true);
  PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(v_foreign)::text,true);
  v_rejected:=false;
  BEGIN
    PERFORM public.submit_club_expense_request_v1(
      'e1960000-0000-4000-8000-000000000010',v_key,'supplies',50000,
      transaction_timestamp(),'LOCAL TEST unexpected supplies request');
  EXCEPTION WHEN insufficient_privilege THEN v_rejected:=true;
  END;
  ASSERT v_rejected, 'Foreign owner received an existing request';
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
  v_rejected:=false;
  BEGIN
    PERFORM public.submit_club_expense_request_v1(
      'e1960000-0000-4000-8000-000000000010',v_key,'supplies',50000,
      transaction_timestamp(),'LOCAL TEST unexpected supplies request');
  EXCEPTION WHEN insufficient_privilege THEN v_rejected:=true;
  END;
  ASSERT v_rejected, 'Missing actor received an existing request';
  -- Table privileges cannot be used to self-approve or rewrite an audit.
  v_rejected:=false;
  BEGIN
    UPDATE public.club_expense_requests SET state='approved' WHERE id=v_key;
  EXCEPTION WHEN insufficient_privilege THEN v_rejected:=true;
  END;
  ASSERT v_rejected, 'Direct self-approval allowed';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.club_expense_requests)=
    (SELECT request_rows+1 FROM expense_request_probe_before), 'Unexpected request writes';
  ASSERT (SELECT count(*) FROM public.club_expense_request_events)=
    (SELECT event_rows+1 FROM expense_request_probe_before), 'Replay duplicated audit';
END $$;
ROLLBACK;
