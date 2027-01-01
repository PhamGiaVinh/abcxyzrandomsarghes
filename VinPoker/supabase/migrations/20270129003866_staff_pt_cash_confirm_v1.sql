-- Cash for non-dealer staff comes from the separate fund. No drawer movement.
BEGIN;
-- The PT421 base writer checked membership only before waiting.
-- Require the reviewed 20270128000311 definition, including the post-lock check.
DO $prerequisite$
BEGIN
  IF md5(replace(pg_get_functiondef(
    to_regprocedure('public.pay_staff_pt_balance(uuid,text,text,text,text)')
  ), E'\r', '')) IS DISTINCT FROM 'd0cd74272e21d935bed69ff070d4e15d' THEN
    RAISE EXCEPTION 'staff_pt_cash_requires_reviewed_311';
  END IF;
END;
$prerequisite$;

CREATE FUNCTION public.confirm_staff_pt_cash_v1(
  p_actor_id uuid, p_club_id uuid, p_staff_id uuid, p_request_id uuid,
  p_expected_vnd bigint, p_expected_minutes integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  actor uuid := auth.uid();
  request_key text := 'staff-pt-cash:' || p_request_id::text;
  result jsonb;
  receipt public.staff_pt_wage_payments%ROWTYPE;
BEGIN
  IF actor IS NULL OR actor IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'actor_changed' USING ERRCODE = '42501';
  END IF;
  IF p_club_id IS NULL OR p_staff_id IS NULL OR p_request_id IS NULL
     OR coalesce(p_expected_vnd,0) <= 0 OR coalesce(p_expected_minutes,0) <= 0 THEN
    RAISE EXCEPTION 'invalid_cash_confirmation' USING ERRCODE = '22023';
  END IF;

  -- The existing writer checks membership, serializes per staff member,
  -- recomputes the balance and returns the original receipt on retry.
  PERFORM pg_advisory_xact_lock(hashtextextended(request_key, 0));
  result := public.pay_staff_pt_balance(p_staff_id, 'cash', NULL, request_key, NULL);
  SELECT * INTO STRICT receipt FROM public.staff_pt_wage_payments
    WHERE id = (result->>'payment_id')::uuid FOR UPDATE;
  IF receipt.club_id IS DISTINCT FROM p_club_id OR receipt.staff_id IS DISTINCT FROM p_staff_id
     OR receipt.paid_by IS DISTINCT FROM actor THEN
    RAISE EXCEPTION 'payment_scope_changed' USING ERRCODE = '42501';
  END IF;
  -- Any mismatch aborts the entire transaction, including a provisional insert.
  IF receipt.voided_at IS NOT NULL OR receipt.payment_method IS DISTINCT FROM 'cash'
     OR receipt.amount_vnd IS DISTINCT FROM p_expected_vnd
     OR receipt.minutes_paid IS DISTINCT FROM p_expected_minutes
     OR receipt.idempotency_key IS DISTINCT FROM request_key
     OR EXISTS (SELECT 1 FROM public.staff_pt_wage_payments
                WHERE idempotency_key = request_key AND id <> receipt.id) THEN
    RAISE EXCEPTION 'cash_confirmation_changed' USING ERRCODE = 'P0001';
  END IF;
  RETURN result || jsonb_build_object('club_id', receipt.club_id, 'staff_id', receipt.staff_id,
    'actor_id', actor, 'request_id', p_request_id, 'payment_method', receipt.payment_method);
END
$fn$;
REVOKE ALL ON FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer) TO authenticated;
COMMIT;
