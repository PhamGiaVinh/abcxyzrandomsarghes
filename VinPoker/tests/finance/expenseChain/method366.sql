-- Pending only. Requires the post-366 reader and exact hosted CRLF actor.
-- Pending V01. Add the actual method only for a verified, settled payment.
-- Rollback before commit on drift. After commit keep this additive field with the prior UI.
-- For an exact revert, restore the pinned reader from 20270128000366 after verifying its successor.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
 IF current_user <> 'postgres' OR NOT EXISTS (
   SELECT 1 FROM pg_proc p
   WHERE p.oid = to_regprocedure('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)')
     AND md5(pg_get_functiondef(p.oid)) = 'a35d62fe59067893dcae90e32449c837'
     AND p.proowner = 'postgres'::regrole AND p.proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
 ) OR NOT EXISTS (
   SELECT 1 FROM pg_proc p
   WHERE p.oid = to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)')
     AND md5(pg_get_functiondef(p.oid)) = '3faf51ca8e2a5b5ee16be2d6bae09e16'
     AND p.proowner = 'postgres'::regrole AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}'
 ) OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND proname = 'get_part_time_payroll_statement_status_v1') <> 1 THEN
   RAISE EXCEPTION 'PT_RECEIPT_METHOD_PARENT_DRIFT' USING ERRCODE='55000';
 END IF;
END $guard$;

CREATE OR REPLACE FUNCTION public.get_part_time_payroll_statement_status_v1(p_club_id uuid, p_dealer_id uuid, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE paid_method text; s public.dealer_payroll_statements%ROWTYPE; coverage public.dealer_pt_wage_settlements%ROWTYPE;
BEGIN
 IF p_club_id IS NULL OR p_dealer_id IS NULL THEN
 RAISE EXCEPTION 'PAYROLL_STATEMENT_INVALID_REQUEST' USING ERRCODE='22023';END IF;
 PERFORM public._assert_dealer_payroll_statement_actor(p_club_id);
 IF NOT EXISTS(SELECT 1 FROM public.dealers d WHERE d.id=p_dealer_id AND d.club_id=p_club_id) THEN
 RAISE EXCEPTION 'PAYROLL_STATEMENT_DEALER_NOT_FOUND' USING ERRCODE='P0002';END IF;
 SELECT * INTO s FROM public.dealer_payroll_statements x
 WHERE x.club_id=p_club_id AND x.dealer_id=p_dealer_id AND x.statement_kind='part_time_settlement'
 AND ((p_request_id IS NOT NULL AND x.request_id=p_request_id)
 OR (p_request_id IS NULL AND x.state NOT IN('voided','replaced')))
 ORDER BY x.finalized_at DESC,x.id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT x.* INTO STRICT coverage FROM public.dealer_pt_wage_settlements x
 WHERE x.statement_id=s.id AND x.club_id=s.club_id AND x.dealer_id=s.dealer_id;
 IF coverage.amount_vnd IS DISTINCT FROM s.net_amount_vnd
  OR coverage.covered_from IS NULL OR coverage.covered_to IS NULL
  OR coverage.covered_to<coverage.covered_from THEN
  RAISE EXCEPTION 'PT_STATEMENT_COVERAGE_UNVERIFIED' USING ERRCODE='55000'; END IF;
 IF s.pt_wage_payment_id IS NOT NULL AND coverage.status = 'paid'
    AND coverage.payment_id = s.pt_wage_payment_id THEN
  SELECT p.payment_method INTO paid_method
  FROM public.dealer_pt_wage_payments p
  WHERE p.id = s.pt_wage_payment_id AND p.statement_id = s.id
    AND p.dealer_id = s.dealer_id AND p.club_id = s.club_id
    AND p.amount_vnd = s.net_amount_vnd AND p.voided_at IS NULL
    AND p.payment_method IN ('cash','bank');
 END IF;
 RETURN pg_catalog.jsonb_build_object('payment_method',paid_method,'statement_id',s.id,'request_id',s.request_id,
 'club_id',s.club_id,'dealer_id',s.dealer_id,'state',s.state,'net_amount_vnd',s.net_amount_vnd,
 'finalized_at',s.finalized_at,'payment_id',s.pt_wage_payment_id,'statement_hash',s.statement_hash,
 'covered_from',coverage.covered_from,'covered_to',coverage.covered_to);
END $function$;
DO $verify$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.get_part_time_payroll_statement_status_v1(uuid,uuid,uuid)')
    AND md5(pg_get_functiondef(oid)) = 'a532a4a40bf0c9c02998696119f970b4'
    AND proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
 ) THEN RAISE EXCEPTION 'PT_RECEIPT_METHOD_POSTIMAGE_DRIFT'; END IF;
END $verify$;
COMMIT;
