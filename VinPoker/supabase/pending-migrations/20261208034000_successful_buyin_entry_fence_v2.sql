-- WIP prospective admission fence and customer cancellation BEFORE any receipt.
-- Existing legacy price promises remain immutable and readable across the switch.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regclass('private.v04_unfunded_cancellations_v1') IS NOT NULL
 OR to_regprocedure('public.cashier_cancel_unfunded_intent_v2(uuid,uuid)') IS NOT NULL
 OR to_regclass('private.v04_bank_return_completions_v1') IS NULL
 OR md5(replace(pg_get_functiondef('public.cashier_create_app_registration_v1(uuid,uuid)'::regprocedure),chr(13),''))<>'39980168a154cbbb2f4e603bbb47c8a3' THEN
 RAISE EXCEPTION 'v04_entry_fence_parent_or_namespace_drift';END IF;
END $parent$;
CREATE TABLE private.v04_unfunded_cancellations_v1(
 intent_id uuid PRIMARY KEY REFERENCES private.v04_intents_v1(id),
 actor_id uuid NOT NULL,request_id uuid NOT NULL,cancelled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(actor_id,request_id)
);
ALTER TABLE private.v04_unfunded_cancellations_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.v04_unfunded_cancellations_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v04_unfunded_cancellation_immutable_v1 BEFORE UPDATE OR DELETE ON private.v04_unfunded_cancellations_v1
 FOR EACH ROW EXECUTE FUNCTION private.v04_immutable_v1();
CREATE FUNCTION public.cashier_cancel_unfunded_intent_v2(p_intent_id uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();i private.v04_intents_v1%ROWTYPE;prior private.v04_unfunded_cancellations_v1%ROWTYPE;
BEGIN
 IF actor IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('v04-unfunded-cancel:'||actor::text||':'||p_request_id::text,0));
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.tournaments WHERE id=i.tournament_id FOR UPDATE;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=p_intent_id FOR UPDATE;
 IF i.player_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO prior FROM private.v04_unfunded_cancellations_v1 WHERE actor_id=actor AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.intent_id IS DISTINCT FROM i.id THEN RETURN jsonb_build_object('ok',false,'error','request_conflict');END IF;
  RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',true);
 END IF;
 IF i.status='cancelled' THEN RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('already_cancelled',true);END IF;
 IF EXISTS(SELECT 1 FROM public.cashier_buyin_movements WHERE v04_intent_id=i.id)
 OR EXISTS(SELECT 1 FROM private.v04_commits_v1 WHERE intent_id=i.id) THEN
 RETURN jsonb_build_object('ok',false,'error','funded_intent_requires_cashier');END IF;
 IF i.status NOT IN('open','needs_review') THEN RETURN jsonb_build_object('ok',false,'error','intent_requires_review');END IF;
 INSERT INTO private.v04_unfunded_cancellations_v1(intent_id,actor_id,request_id) VALUES(i.id,actor,p_request_id);
 UPDATE private.v04_intents_v1 SET status='cancelled' WHERE id=i.id;
 RETURN private.v04_intent_receipt_v1(i.id)||jsonb_build_object('replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.cashier_cancel_unfunded_intent_v2(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_cancel_unfunded_intent_v2(uuid,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.cashier_create_app_registration_v1(p_tournament_id uuid, p_player_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_tour public.tournaments%ROWTYPE; v_reg public.tournament_registrations%ROWTYPE;
  v_rake bigint; v_service bigint; v_total bigint; v_free boolean; v_ref text;
  v_snapshot jsonb; v_attempt integer; v_prospective boolean;
BEGIN
  IF p_tournament_id IS NULL OR p_player_id IS NULL THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  IF NOT FOUND OR v_tour.club_id IS NULL THEN
    RETURN jsonb_build_object('ok',false,'error','tournament_not_found'); END IF;
  IF NOT public.cashier_tour_active_v1(v_tour.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','cashier_tour_disabled'); END IF;
  SELECT * INTO v_reg FROM public.tournament_registrations
    WHERE tournament_id=p_tournament_id AND player_id=p_player_id
      AND status IN ('pending','confirmed') ORDER BY committed_at DESC,id DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok',true,'already_registered',true,'registration_id',v_reg.id,
      'status',v_reg.status,'reference_code',v_reg.reference_code,'total_pay',v_reg.total_pay,
      'buy_in',v_reg.buy_in,'platform_fixed_fee',v_reg.platform_fixed_fee,
      'used_free_rake',v_reg.used_free_rake,'committed_at',v_reg.committed_at,
      'price_snapshot',v_reg.price_snapshot,
      'transfer_proof_image_url',v_reg.transfer_proof_image_url,
      'transfer_proof_submitted',v_reg.transfer_proof_submitted);
  END IF;
  SELECT s.enabled INTO v_prospective FROM private.v04_settings_v1 s WHERE s.club_id=v_tour.club_id FOR SHARE;
  IF coalesce(v_prospective,false) OR EXISTS(SELECT 1 FROM private.v04_intents_v1 i
    WHERE i.tournament_id=v_tour.id AND i.player_id=p_player_id AND i.status IN('open','funding','needs_review')) THEN
    RETURN jsonb_build_object('ok',false,'error','intent_workflow_required');END IF;
  IF v_tour.status IN ('completed','cancelled') OR public.is_tournament_registration_closed(v_tour.id)
    OR (v_tour.start_time IS NOT NULL AND v_tour.start_time<now()-interval '1 hour') THEN
    RETURN jsonb_build_object('ok',false,'error','registration_closed'); END IF;
  IF v_tour.buy_in IS NULL OR v_tour.buy_in<=0 OR coalesce(v_tour.rake_amount,0)<0
    OR coalesce(v_tour.service_fee_amount,0)<0 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_tournament_price'); END IF;
  v_rake:=coalesce(v_tour.rake_amount,0);
  v_service:=coalesce(v_tour.service_fee_amount,0);
  v_free:=coalesce(v_tour.free_rake_enabled,false)
    AND coalesce(v_tour.free_rake_used,0)<coalesce(v_tour.free_rake_slots,0);
  v_total:=v_tour.buy_in+(CASE WHEN v_free THEN 0 ELSE v_rake END)+v_service;
  IF v_total IS NULL OR v_total<=0 THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_tournament_price'); END IF;
  v_snapshot:=jsonb_build_object('buy_in',v_tour.buy_in,
    'rake',CASE WHEN v_free THEN 0 ELSE v_rake END,
    'waived_rake',CASE WHEN v_free THEN v_rake ELSE 0 END,
    'service_fee',v_service,'platform_fee',0,'total_pay',v_total,
    'free_rake_applied',v_free);
  FOR v_attempt IN 1..5 LOOP
    v_ref:='VINREG'||upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8));
    BEGIN
      INSERT INTO public.tournament_registrations
        (tournament_id,player_id,club_id,buy_in,platform_fixed_fee,total_pay,
         reference_code,status,used_free_rake,price_snapshot)
      VALUES(v_tour.id,p_player_id,v_tour.club_id,v_tour.buy_in,0,v_total,
        v_ref,'pending',v_free,v_snapshot) RETURNING * INTO v_reg;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt=5 THEN RAISE; END IF;
    END;
  END LOOP;
  IF v_free THEN UPDATE public.tournaments SET free_rake_used=coalesce(free_rake_used,0)+1
    WHERE id=v_tour.id; END IF;
  RETURN jsonb_build_object('ok',true,'already_registered',false,'registration_id',v_reg.id,
    'status',v_reg.status,'reference_code',v_reg.reference_code,'total_pay',v_reg.total_pay,
    'buy_in',v_reg.buy_in,'platform_fixed_fee',0,'used_free_rake',v_free,
    'committed_at',v_reg.committed_at,'price_snapshot',v_snapshot);
END $function$
;
COMMIT;
