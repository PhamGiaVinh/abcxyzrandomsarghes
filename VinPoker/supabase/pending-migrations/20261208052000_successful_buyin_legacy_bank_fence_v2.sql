-- CLI scaffold20261207195418; reserved052000 after current20 dependencies.
-- Keep canonical226's legacy pricing and authorization. A V04 admission is
-- already funded by allocations; the old bank writer must not add legacy buyin.
-- Rollback: disable new intake/consumer first; retain this fence while any V04
-- commitments exist. Do not restore the old writer over live V04 history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE
 definition text;
 anchor text:='  IF v_reg.price_snapshot IS NOT NULL THEN';
 guard text:=$guard$
    IF v_reg.price_snapshot->>'funding_protocol'='v04_allocations_v1'
      OR EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=v_reg.id) THEN
      RETURN jsonb_build_object('ok',false,'error','v04_registration_requires_intent_workflow');
    END IF;
$guard$;
BEGIN
 IF current_user<>'postgres'
   OR to_regclass('private.v04_commits_v1') IS NULL
   OR to_regprocedure('public.resolve_cashier_funding_bank_intent_v2(jsonb,text)') IS NULL THEN
   RAISE EXCEPTION 'v04_legacy_bank_fence_dependency_missing';
 END IF;
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO definition FROM pg_proc
 WHERE oid=to_regprocedure('public.manual_confirm_bank_transaction(uuid,uuid,text)');
 IF definition IS NULL OR md5(definition)<>'0187bcdda0a73efbf630d82b744671aa' THEN
   RAISE EXCEPTION 'v04_legacy_bank_fence_parent_drift';
 END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'v04_legacy_bank_fence_anchor_drift';
 END IF;
 -- Original actor/club and bank/registration locks precede this branch.
 -- CREATE OR REPLACE keeps existing owner and EXECUTE ACL; no new public API.
 EXECUTE replace(definition,anchor,anchor||guard);
END $migration$;
COMMIT;
