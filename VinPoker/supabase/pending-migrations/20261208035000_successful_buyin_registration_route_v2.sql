-- CLI scaffold 20261207140324; pending logical order after 34000.
-- WIP service-only atomic routing for both legacy and cashier Edge clients.
-- No production activation approval. Compensation: restore prior Edge and revoke this RPC;
-- retain registrations/quota/history. Never recompute/delete existing promises.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('public.cashier_route_app_registration_v2(uuid,uuid)') IS NOT NULL
 OR to_regprocedure('public.cashier_route_app_registration_v2(uuid,uuid,boolean)') IS NOT NULL
 OR md5(replace(pg_get_functiondef('public.cashier_create_app_registration_v1(uuid,uuid)'::regprocedure),chr(13),''))<>'d83082843cfae49f2123eef40ad4f3e8'
 OR to_regclass('private.v04_unfunded_cancellations_v1') IS NULL THEN
 RAISE EXCEPTION 'v04_registration_route_parent_or_namespace_drift';END IF;
END $parent$;
CREATE FUNCTION public.cashier_route_app_registration_v2(p_tournament_id uuid, p_player_id uuid, p_expected_cashier_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_tour public.tournaments%ROWTYPE; v_reg public.tournament_registrations%ROWTYPE;
  v_rake bigint; v_service bigint; v_total bigint; v_free boolean; v_ref text;
  v_snapshot jsonb; v_attempt integer; v_prospective boolean; v_cashier boolean;
BEGIN
  IF p_tournament_id IS NULL OR p_player_id IS NULL THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_request'); END IF;
  SELECT * INTO v_tour FROM public.tournaments WHERE id=p_tournament_id FOR UPDATE;
  IF NOT FOUND OR v_tour.club_id IS NULL THEN
    RETURN jsonb_build_object('ok',false,'error','tournament_not_found'); END IF;
  SELECT * INTO v_reg FROM public.tournament_registrations
    WHERE tournament_id=p_tournament_id AND player_id=p_player_id
      AND status IN ('pending','confirmed') ORDER BY committed_at DESC,id DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok',true,'already_registered',true,'registration_id',v_reg.id,
      'registration_mode',CASE WHEN v_reg.price_snapshot IS NULL THEN 'legacy' ELSE 'cashier' END,
      'status',v_reg.status,'reference_code',v_reg.reference_code,'total_pay',v_reg.total_pay,
      'buy_in',v_reg.buy_in,'platform_fixed_fee',v_reg.platform_fixed_fee,
      'used_free_rake',v_reg.used_free_rake,'committed_at',v_reg.committed_at,
      'price_snapshot',v_reg.price_snapshot,
      'transfer_proof_image_url',v_reg.transfer_proof_image_url,
      'transfer_proof_submitted',v_reg.transfer_proof_submitted);
  END IF;
  -- Materialize absent OFF settings so a concurrent first enable cannot evade the row lock.
  -- Tour -> prospective setting -> cashier setting is the routing lock order.
  INSERT INTO private.v04_settings_v1(club_id,enabled) VALUES(v_tour.club_id,false) ON CONFLICT(club_id) DO NOTHING;
  SELECT s.enabled INTO v_prospective FROM private.v04_settings_v1 s WHERE s.club_id=v_tour.club_id FOR SHARE;
  INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES(v_tour.club_id,false) ON CONFLICT(club_id) DO NOTHING;
  SELECT enabled INTO v_cashier FROM public.cashier_tour_settings WHERE club_id=v_tour.club_id FOR SHARE;
  IF coalesce(v_prospective,false) OR EXISTS(SELECT 1 FROM private.v04_intents_v1 i
    WHERE i.tournament_id=v_tour.id AND i.player_id=p_player_id AND i.status IN('open','funding','needs_review')) THEN
    RETURN jsonb_build_object('ok',false,'error','intent_workflow_required');END IF;
  -- The Edge selected payment instructions under this observed mode. Refuse a
  -- new promise if it changed; retry must read the current configuration first.
  IF p_expected_cashier_enabled IS NULL OR v_cashier IS DISTINCT FROM p_expected_cashier_enabled THEN
    RETURN jsonb_build_object('ok',false,'error','registration_mode_changed');END IF;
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
  -- NULL is the historical unpriced legacy contract, not a reconstructed price promise.
  IF NOT v_cashier THEN v_snapshot:=NULL;END IF;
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
    'registration_mode',CASE WHEN v_cashier THEN 'cashier' ELSE 'legacy' END,
    'status',v_reg.status,'reference_code',v_reg.reference_code,'total_pay',v_reg.total_pay,
    'buy_in',v_reg.buy_in,'platform_fixed_fee',0,'used_free_rake',v_free,
    'committed_at',v_reg.committed_at,'price_snapshot',v_snapshot);
END $function$
;

REVOKE ALL ON FUNCTION public.cashier_route_app_registration_v2(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cashier_route_app_registration_v2(uuid,uuid,boolean) TO service_role;
COMMENT ON FUNCTION public.cashier_route_app_registration_v2(uuid,uuid,boolean) IS 'Trusted Edge supplies verified auth user and observed payment mode; authoritative mode, quota and insert share one transaction.';
COMMIT;
