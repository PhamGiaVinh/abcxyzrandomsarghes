-- CLI scaffold 20261207150243. WIP / NO production approval.
-- Trusted receipt Edge only, AFTER its real caller/registration authorization.
-- No table/private-function grants to clients; never duplicate deposit movements.
-- Recovery: hold receipt responses unavailable and forward repair; do not restore
-- the old direct-movement-only reader while allocated registrations exist.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public.cashier_registration_payment_summary_v2(uuid)') IS NOT NULL
 OR to_regprocedure('public.resolve_cashier_funding_cash_intent_v2(jsonb,text)') IS NULL
 OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))<>'39848a6c5466b391af322869bebeee05' THEN
 RAISE EXCEPTION 'v04_receipt_payment_parent_or_namespace_drift';END IF;
END $parent$;
CREATE FUNCTION public.cashier_registration_payment_summary_v2(p_registration_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.tournament_registrations%ROWTYPE;f public.cashier_refund_requests%ROWTYPE;
 club uuid;paid bigint:=NULL;remaining bigint:=NULL;funding jsonb:=NULL;source jsonb;key uuid;
BEGIN
 SELECT * INTO r FROM public.tournament_registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','registration_not_found');END IF;
 SELECT t.club_id INTO club FROM public.tournaments t WHERE t.id=r.tournament_id;
 IF club IS NULL OR(r.club_id IS NOT NULL AND r.club_id IS DISTINCT FROM club) THEN
  RAISE EXCEPTION 'registration_club_mismatch' USING ERRCODE='23514';END IF;
 IF EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
 OR EXISTS(SELECT 1 FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id AND m.purpose='buyin' AND m.direction='in') THEN
  paid:=private.v04_registration_paid_v1(r.id);
 END IF;
 IF paid<0 OR paid>9007199254740991 OR r.total_pay<0 OR r.total_pay>9007199254740991 THEN
  RAISE EXCEPTION 'invalid_receipt_payment_amount' USING ERRCODE='23514';END IF;
 IF paid IS NOT NULL AND r.total_pay IS NOT NULL THEN remaining:=greatest(r.total_pay-paid,0);END IF;
 SELECT c.intent_id INTO key FROM private.v04_commits_v1 c WHERE c.registration_id=r.id;
 IF FOUND THEN
  source:=private.v04_intent_receipt_v1(key);
  IF source IS NULL OR(source->>'registration_id')::uuid IS DISTINCT FROM r.id
   OR(source->>'club_id')::uuid IS DISTINCT FROM club OR(source->>'tournament_id')::uuid IS DISTINCT FROM r.tournament_id
   OR(source->>'player_id')::uuid IS DISTINCT FROM r.player_id OR(source->>'applied')::bigint IS DISTINCT FROM paid THEN
   RAISE EXCEPTION 'funding_registration_scope_mismatch' USING ERRCODE='23514';END IF;
  SELECT jsonb_object_agg(k,source->k) INTO funding FROM unnest(ARRAY['intent_id','received','applied','unallocated',
   'returned_unallocated_amount','refunded_amount','net_received','net_applied']) k;
 END IF;
 SELECT * INTO f FROM public.cashier_refund_requests WHERE registration_id=r.id;
 IF FOUND AND(f.club_id IS DISTINCT FROM club OR f.tournament_id IS DISTINCT FROM r.tournament_id) THEN
  RAISE EXCEPTION 'refund_registration_scope_mismatch' USING ERRCODE='23514';END IF;
 RETURN jsonb_build_object('ok',true,'source','cashier_registration_payment_v2','registration_id',r.id,
  'club_id',club,'tournament_id',r.tournament_id,'player_id',r.player_id,'total_pay',r.total_pay,
  'received_amount',paid,'remaining_amount',remaining,'funding',funding,'refund_status',f.status,
  'refunded_at',CASE WHEN f.status='paid' THEN f.paid_at ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.cashier_registration_payment_summary_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_registration_payment_summary_v2(uuid) TO service_role;
COMMENT ON FUNCTION public.cashier_registration_payment_summary_v2(uuid) IS 'Service-only read after Edge receipt authorization; received_amount means applied buy-in funds, not gross deposits or revenue. Historical unknown remains NULL.';
COMMIT;
