-- CLI scaffold20261207200118; follows the explicit V04 cohort fence052000.
-- Native counterexample: a priced legacy partial payment waits on the tour,
-- loses cashier authority, then inserts money without touching the paid guard.
-- Rollback/hold: retain this authority check with both cohorts' history; disable
-- intake before investigating. Never replay receipts or restore stale authority.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE
 definition text;
 anchor text:='    PERFORM 1 FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;';
 guard text:=$guard$
    IF coalesce(public.is_club_cashier(v_actor,v_club),false) IS NOT TRUE THEN
      RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
    END IF;
$guard$;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'v04_legacy_bank_wait_requires_owner'; END IF;
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO definition FROM pg_proc
 WHERE oid=to_regprocedure('public.manual_confirm_bank_transaction(uuid,uuid,text)');
 IF definition IS NULL OR md5(definition)<>'f9733c568292f022d05fc10d8bcf9bb4' THEN
   RAISE EXCEPTION 'v04_legacy_bank_wait_parent_drift';
 END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'v04_legacy_bank_wait_anchor_drift';
 END IF;
 -- Preserve existing owner/ACL/search_path and every other legacy branch.
 EXECUTE replace(definition,anchor,anchor||guard);
END $migration$;
COMMIT;
