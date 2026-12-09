-- CLI scaffold20261208025939; reserved after Satellite source contract055000.
-- Actual REST counterexample: cashier loses membership while a refund request
-- waits on the tournament, but the old function still inserts the request.
-- Retain this current-authority check during remediation. Do not delete refund
-- history or restore the vulnerable writer as a rollback.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $migration$
DECLARE definition text;
 anchor text:='  SELECT * INTO v_tour FROM public.tournaments WHERE id=v_reg.tournament_id FOR UPDATE;';
 guard text:=$guard$
  IF coalesce(public.is_club_cashier(v_actor,v_reg.club_id),false) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed');
  END IF;
$guard$;
BEGIN
 IF current_user<>'postgres' THEN
  RAISE EXCEPTION 'v04_refund_request_wait_requires_owner'; END IF;
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO definition FROM pg_proc
 WHERE oid=to_regprocedure('public.cashier_request_refund_v1(uuid,text)');
 IF definition IS NULL OR md5(definition)<>'651165590cef5ba3ac3b9cae0e4b1e6e' THEN
  RAISE EXCEPTION 'v04_refund_request_wait_parent_drift'; END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'v04_refund_request_wait_anchor_drift'; END IF;
 -- Preserve the API, first registration lock, existing-request recovery,
 -- owner/ACL/search_path, refund amount and immutable paid history.
 EXECUTE replace(definition,anchor,anchor||guard);
END $migration$;
COMMIT;
