-- Replaces draft 3866. Only the scoped accounting workspace should use these endpoints.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $setup$
DECLARE writer text:=pg_get_functiondef('public.pay_staff_pt_balance(uuid,text,text,text,text)'::regprocedure);
 needle text:='or public.payroll_club_scope_v1(v_staff.club_id, false)';
BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version IN ('20270129004839','20270129003866'))
 OR to_regprocedure('public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer)') IS NOT NULL
 OR to_regprocedure('private.staff_pt_cash_4839(uuid,text,text,text,text)') IS NOT NULL
 OR to_regprocedure('private.require_pt_payment_4838(uuid,boolean)') IS NULL
 OR to_regclass('private.pt_cash_source_v1') IS NULL
 OR (length(writer)-length(replace(writer,needle,'')))/length(needle)<>2
 OR writer NOT LIKE '%pg_advisory_xact_lock%FOR UPDATE%_staff_pt_wage_balance(p_staff_id)%'
 OR writer ILIKE '%club_cashiers%' OR writer ILIKE '%''club_admin''%'
 THEN RAISE EXCEPTION 'staff_pt_cash_catalog_drift'; END IF;
 -- Use the reviewed writer including its rounding, reset and lock order. Do not
 -- extend the permissions of the public legacy balance endpoint.
 writer:=replace(writer,'FUNCTION public.pay_staff_pt_balance(', 'FUNCTION private.staff_pt_cash_4839(');
 IF writer NOT LIKE '%FUNCTION private.staff_pt_cash_4839(%' THEN RAISE EXCEPTION 'staff_pt_writer_drift'; END IF;
 EXECUTE replace(writer,needle,'or private.payroll_can_v1(v_staff.club_id,v_actor,''pay'')');
END $setup$;
REVOKE ALL ON FUNCTION private.staff_pt_cash_4839(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_pt_fund_list_v1(p_club_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $list$
BEGIN
 IF private.payroll_can_v1(p_club_id,auth.uid(),'pay') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('club_id',p_club_id,'actor_id',auth.uid(),'staff',
  (SELECT coalesce(jsonb_agg(public._staff_pt_wage_balance(s.id) ORDER BY s.full_name,s.id),'[]')
   FROM public.staff s WHERE s.club_id=p_club_id AND s.status='active'
    AND s.deleted_at IS NULL AND s.employment_type='part_time'));
END $list$;

CREATE FUNCTION public.confirm_staff_pt_cash_v1(
 p_actor_id uuid,p_club_id uuid,p_staff_id uuid,p_request_id uuid,
 p_expected_vnd bigint,p_expected_minutes integer,p_check_only boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
 actor uuid:=auth.uid();
 request_key text:='staff-pt-cash:'||p_request_id::text;
 result jsonb;
 receipt public.staff_pt_wage_payments%ROWTYPE;
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_actor_id OR private.payroll_can_v1(p_club_id,actor,'pay') IS NOT TRUE
 THEN RAISE insufficient_privilege; END IF;
 IF p_staff_id IS NULL OR p_request_id IS NULL OR p_check_only IS NULL
 OR coalesce(p_expected_vnd,0)<=0 OR coalesce(p_expected_minutes,0)<=0 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(request_key,0));
 PERFORM pg_advisory_xact_lock(hashtext('staff_pt_wage:'||p_staff_id::text));
 PERFORM private.require_pt_payment_4838(p_club_id,true);
 SELECT * INTO receipt FROM public.staff_pt_wage_payments WHERE idempotency_key=request_key FOR UPDATE;
 IF NOT FOUND THEN
  IF p_check_only THEN RETURN NULL; END IF;
  PERFORM FROM public.staff WHERE id=p_staff_id AND club_id=p_club_id AND deleted_at IS NULL
    AND status='active' AND employment_type='part_time' FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  result:=private.staff_pt_cash_4839(p_staff_id,'cash',NULL,request_key,NULL);
  SELECT * INTO STRICT receipt FROM public.staff_pt_wage_payments WHERE id=(result->>'payment_id')::uuid FOR UPDATE;
 END IF;
 IF receipt.club_id IS DISTINCT FROM p_club_id OR receipt.staff_id IS DISTINCT FROM p_staff_id
 OR receipt.paid_by IS DISTINCT FROM actor THEN RAISE insufficient_privilege; END IF;
 IF receipt.payment_method IS DISTINCT FROM 'cash' OR receipt.voided_at IS NOT NULL
 OR receipt.amount_vnd IS DISTINCT FROM p_expected_vnd OR receipt.minutes_paid IS DISTINCT FROM p_expected_minutes
 OR receipt.idempotency_key IS DISTINCT FROM request_key
 OR EXISTS(SELECT FROM public.staff_pt_wage_payments WHERE idempotency_key=request_key AND id<>receipt.id)
 OR NOT EXISTS(SELECT FROM private.pt_cash_source_v1 WHERE payment=receipt.id AND source='staff_fund'
   AND club=p_club_id AND recipient=p_staff_id AND amount=p_expected_vnd AND payer=actor)
 THEN RAISE EXCEPTION 'cash_confirmation_changed'; END IF;
 RETURN jsonb_build_object('payment_id',receipt.id,'club_id',receipt.club_id,'staff_id',receipt.staff_id,
   'request_id',p_request_id,'actor_id',actor,'payment_method',receipt.payment_method,
   'amount_vnd',receipt.amount_vnd,'minutes_paid',receipt.minutes_paid,'source','staff_fund');
END $fn$;
REVOKE ALL ON FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer,boolean),
 public.staff_pt_fund_list_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer,boolean),
 public.staff_pt_fund_list_v1(uuid) TO authenticated;
COMMIT;
