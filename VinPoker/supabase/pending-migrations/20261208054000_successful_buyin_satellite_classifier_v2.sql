-- CLI scaffold20261208022710; reserved after V04 legacy-bank authority053000.
-- WIP private versioned classifier. Public preview/cutoff/lock consumers still
-- require allocation-aware revision/source contracts before V04 can ship.
-- No ledger changes, public API, flag changes or legacy classifier replacement.
-- Rollback before consumer promotion: DROP FUNCTION
-- private.satellite_registration_pool_row_v2(uuid); preserve all money/history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE
 definition text;
 anchor text:=$anchor$  SELECT coalesce(sum(m.applied_amount), 0) INTO v_paid
  FROM public.cashier_buyin_movements AS m
  WHERE m.registration_id = v_reg.id
    AND m.purpose = 'buyin'
    AND m.direction = 'in';$anchor$;
 payment text:=$payment$  -- Commit conservation and immutable allocation rows are authoritative;
  -- gross deposits/surplus must never become pool or fee contributions.
  IF v_reg.price_snapshot->>'funding_protocol' IS DISTINCT FROM 'v04_allocations_v1'
     OR NOT EXISTS (
       SELECT 1 FROM private.v04_commits_v1 c
       JOIN private.v04_intents_v1 i ON i.id=c.intent_id
       WHERE c.registration_id=v_reg.id AND c.total_pay=v_reg.total_pay
         AND c.free_rake_awarded IS NOT DISTINCT FROM v_reg.used_free_rake
         AND i.club_id=v_reg.club_id AND i.tournament_id=v_reg.tournament_id
         AND i.player_id=v_reg.player_id AND i.status='committed'
     ) OR EXISTS (
       SELECT 1 FROM private.v04_commits_v1 c
       JOIN private.v04_allocations_v1 a ON a.intent_id=c.intent_id
       JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
       WHERE c.registration_id=v_reg.id AND (
         m.v04_intent_id IS DISTINCT FROM c.intent_id
         OR m.club_id IS DISTINCT FROM v_reg.club_id
         OR m.tournament_id IS DISTINCT FROM v_reg.tournament_id
         OR m.purpose IS DISTINCT FROM 'buyin_deposit_v2'
         OR m.direction IS DISTINCT FROM 'in' OR a.amount>m.amount)
     ) THEN
    RETURN jsonb_build_object('state','NOT_READY','reason','v04_allocation_scope_mismatch');
  END IF;
  BEGIN
    v_paid := private.v04_registration_paid_v1(v_reg.id);
  EXCEPTION WHEN check_violation THEN
    RETURN jsonb_build_object('state','NOT_READY','reason','payment_movement_mismatch');
  END;$payment$;
 dispatch text:=$dispatch$
  -- Keep all historical classifications byte-for-byte on the original path.
  IF NOT EXISTS (SELECT 1 FROM private.v04_commits_v1
                 WHERE registration_id=p_registration_id)
     AND NOT EXISTS (SELECT 1 FROM public.tournament_registrations
       WHERE id=p_registration_id
         AND price_snapshot->>'funding_protocol'='v04_allocations_v1') THEN
    RETURN private.satellite_registration_pool_row_v1(p_registration_id);
  END IF;
$dispatch$;
BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('private.satellite_registration_pool_row_v2(uuid)') IS NOT NULL
 OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))
      <>'39848a6c5466b391af322869bebeee05' THEN
   RAISE EXCEPTION 'v04_satellite_classifier_parent_drift';
 END IF;
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO definition FROM pg_proc
 WHERE oid=to_regprocedure('private.satellite_registration_pool_row_v1(uuid)');
 IF definition IS NULL OR md5(definition)<>'e117d779d3fadcd2216c6bc5e1bfa8ac' THEN
   RAISE EXCEPTION 'v04_satellite_classifier_legacy_drift';
 END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 OR (length(definition)-length(replace(definition,E'\nBEGIN\n','')))/length(E'\nBEGIN\n')<>1 THEN
   RAISE EXCEPTION 'v04_satellite_classifier_anchor_drift';
 END IF;
 -- Reuse the proven snapshot/refund/entry/seat reconciliation exactly.
 -- Only select the new cohort and its allocated paid amount differently.
 definition:=replace(definition,'CREATE OR REPLACE FUNCTION private.satellite_registration_pool_row_v1(',
   'CREATE FUNCTION private.satellite_registration_pool_row_v2(');
 definition:=replace(definition,E'\nBEGIN\n',E'\nBEGIN\n'||dispatch);
 EXECUTE replace(definition,anchor,payment);
END $migration$;
REVOKE ALL ON FUNCTION private.satellite_registration_pool_row_v2(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION private.satellite_registration_pool_row_v2(uuid) IS
 'Versioned private Satellite classifier: immutable V04 allocations, legacy v1 parity, unchanged full-refund/entry/seat reconciliation. Consumer promotion pending.';
COMMIT;
