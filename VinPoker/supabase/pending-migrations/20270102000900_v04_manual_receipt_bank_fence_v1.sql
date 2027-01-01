-- CRITICAL pending. Only for the 502 manual receipt parent after 20261208051000.
-- Mutually exclusive with 20261208052000 and 20261208053000. Drain writers first.
-- ROLLBACK before commit on any mismatch. After commit hold intake and repair
-- forward. Never restore a writer that could charge an allocated registration.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public;

DO $migration$
DECLARE
  f regprocedure := 'public.manual_confirm_bank_transaction(uuid,uuid,text)'::regprocedure;
  source text;
  previous_acl aclitem[];
  priced constant text := '  IF v_reg.price_snapshot IS NOT NULL THEN';
  tour_lock constant text := '    PERFORM 1 FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;';
  cohort_guard constant text := $cohort$
    IF v_reg.price_snapshot->>'funding_protocol'='v04_allocations_v1'
      OR EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=v_reg.id) THEN
      RETURN jsonb_build_object('ok',false,'error','v04_registration_requires_intent_workflow');
    END IF;
$cohort$;
  cashier_guard constant text := $cashier$
    IF coalesce(public.is_club_cashier(v_actor,v_club),false) IS NOT TRUE THEN
      RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
    END IF;
$cashier$;
BEGIN
  IF current_user <> 'postgres'
     OR to_regclass('private.v04_commits_v1') IS NULL
     OR to_regclass('floor_private.cashier_manual_bank_receipts_v1') IS NULL
     OR to_regprocedure('public.resolve_cashier_funding_bank_intent_v2(jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'v04_manual_bank_dependency_missing';
  END IF;

  SELECT replace(pg_get_functiondef(oid), chr(13), ''), proacl INTO source, previous_acl
  FROM pg_proc WHERE oid = f AND proowner = 'postgres'::regrole AND prosecdef;
  IF md5(source) IS DISTINCT FROM 'eddfac1036cd4b449480349725ed7a96'
     OR has_function_privilege('anon', f, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', f, 'EXECUTE') THEN
    RAISE EXCEPTION 'v04_manual_bank_parent_drift';
  END IF;
  IF length(source) - length(replace(source, priced, '')) <> length(priced)
     OR length(source) - length(replace(source, tour_lock, '')) <> length(tour_lock)
     OR strpos(source, priced) >= strpos(source, tour_lock) THEN
    RAISE EXCEPTION 'v04_manual_bank_anchor_drift';
  END IF;

  -- Keep 502 reconciliation ahead of both branches. Recheck cashier authority
  -- after waiting for the tournament lock, including for a partial payment.
  source := replace(source, priced, priced || cohort_guard);
  source := replace(source, tour_lock, tour_lock || cashier_guard);
  EXECUTE source;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid = f AND proowner = 'postgres'::regrole AND prosecdef
      AND proacl IS NOT DISTINCT FROM previous_acl AND pg_get_functiondef(oid) = source
  ) THEN
    RAISE EXCEPTION 'v04_manual_bank_result_drift';
  END IF;
END $migration$;
COMMIT;
