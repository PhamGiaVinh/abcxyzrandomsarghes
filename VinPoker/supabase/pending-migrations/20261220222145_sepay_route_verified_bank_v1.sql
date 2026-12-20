-- Deploy before the matching reconcile worker. Rollback only after stopping
-- that worker: DROP FUNCTION public.sepay_route_verified_bank_v1(uuid,boolean);
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
  IF current_user <> 'postgres' OR EXISTS (
    SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
      AND proname='sepay_route_verified_bank_v1'
  ) THEN RAISE EXCEPTION 'sepay_route_owner_or_namespace_drift'; END IF;
END $guard$;

CREATE FUNCTION public.sepay_route_verified_bank_v1(p_bank_transaction_id uuid,p_auto_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  b public.bank_transactions%ROWTYPE;
  router regprocedure;
  result jsonb;
  review constant jsonb := '{"handled":true,"legacy_routing_allowed":false,"outcome":"pending_review"}';
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO b FROM public.bank_transactions WHERE id=p_bank_transaction_id FOR UPDATE;
  IF NOT FOUND OR b.provider IS DISTINCT FROM 'sepay' OR b.api_verified_at IS NULL
    OR b.transfer_type IS DISTINCT FROM 'in' OR b.amount IS NULL OR b.amount<=0 THEN
    RETURN review;
  END IF;

  -- Hold even malformed or mixed VINQ references on pre-funding schemas.
  IF upper(coalesce(b.content,'') || ' ' || coalesce(b.txn_ref,'')) NOT LIKE '%VINQ%' THEN
    RETURN '{"handled":false,"legacy_routing_allowed":true}'::jsonb;
  END IF;
  router := to_regprocedure('public.cashier_route_verified_intent_bank_v2(uuid,boolean)');
  IF router IS NULL THEN RETURN review; END IF;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=router AND proowner='postgres'::regrole
    AND prosecdef AND prorettype='jsonb'::regtype) THEN
    RAISE EXCEPTION 'unexpected_intent_router';
  END IF;
  result := public.cashier_route_verified_intent_bank_v2(p_bank_transaction_id,p_auto_confirm);
  IF (result @> '{"handled":true,"legacy_routing_allowed":false}'::jsonb) IS NOT TRUE THEN
    RAISE EXCEPTION 'invalid_intent_route';
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.sepay_route_verified_bank_v1(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sepay_route_verified_bank_v1(uuid,boolean) TO service_role;
COMMIT;
