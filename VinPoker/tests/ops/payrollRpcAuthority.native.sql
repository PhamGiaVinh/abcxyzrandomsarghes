\set ON_ERROR_STOP on
-- Native captured schema only. Synthetic fixture and every mutation roll back.
BEGIN;
DO $local_only$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_payroll_authority_%'
   OR current_setting('port') <> '5548'
   OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-%' THEN
  RAISE EXCEPTION 'isolated_payroll_authority_database_required';
 END IF;
END $local_only$;
-- The runner injects the existing payrollStorageAuthority fixture here.
-- FIXTURE
SET LOCAL ROLE service_role;
SELECT * FROM public.apply_club_operator_invite(
 '17410000-0000-4000-8000-000000000001','17410000-0000-4000-8000-000000000011',
 '17410000-0000-4000-8000-000000000003','r02-payroll-3@example.test','dealer_control',false,'not_required');
RESET ROLE;
CREATE FUNCTION pg_temp.expect_payroll_denied(actor uuid, statement text)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE denied boolean:=false;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 BEGIN EXECUTE statement;
 EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
  IF SQLERRM LIKE 'Actor %is not authorized%' OR SQLERRM IN ('forbidden','payroll_approval_forbidden') THEN
   denied:=true;
  ELSE RAISE; END IF;
 END;
 PERFORM set_config('role','none',true);
 IF NOT denied THEN RAISE EXCEPTION 'UNAUTHORIZED_PAYROLL_SUCCEEDED: %',statement; END IF;
END $fn$;
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000003',
 $$SELECT public.calculate_club_payroll('17410000-0000-4000-8000-000000000011','2026-10-01','2026-10-31')$$);
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000006',
 $$SELECT public.calculate_club_payroll('17410000-0000-4000-8000-000000000011','2026-10-01','2026-10-31')$$);
-- A global role is not club membership; another club's owner/cashier cannot review A.
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000006',
 $$SELECT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','submitted','approved',NULL)$$);
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000002',
 $$SELECT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','submitted','rejected',NULL)$$);
INSERT INTO public.club_cashiers(club_id,user_id,granted_by) VALUES
 ('17410000-0000-4000-8000-000000000011','17410000-0000-4000-8000-000000000008','17410000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000008',
 $$SELECT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','submitted','approved',NULL)$$);
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000004',
 $$SELECT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','submitted','approved',NULL)$$);

-- Accountant A and cashier B (no global role) retain only their own draft/submit.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000004',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000004","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000031','draft','submitted',NULL); END $$;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000003',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000003","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000032','draft','submitted',NULL); END $$;
RESET ROLE;
-- Actor-owned receipts, exact replay/cancel, saved totals and employee self read.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000004',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000004","role":"authenticated"}',true);
DO $$ DECLARE roster jsonb; first jsonb; request uuid:='17410000-0000-4000-8000-000000000071'; BEGIN
 SELECT coalesce(jsonb_agg(value ORDER BY key),'[]') INTO roster FROM jsonb_each(public.calculate_club_payroll('17410000-0000-4000-8000-000000000011','2088-01-01','2088-01-31')->'dealers');
 first:=public.save_payroll_period_v2('17410000-0000-4000-8000-000000000011',2088,1,'2088-01-01','2088-01-31',roster,request);
 ASSERT first->>'outcome'='saved';
 ASSERT public.save_payroll_period_v2('17410000-0000-4000-8000-000000000011',2088,1,'2088-01-01','2088-01-31',roster,request)=first;
 ASSERT public.get_payroll_save_receipt_v2(request,'17410000-0000-4000-8000-000000000011')=first;
 ASSERT public.cancel_unresolved_payroll_save_v2(request,'17410000-0000-4000-8000-000000000011',2088,1)=first;
END $$;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000005',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000005","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.get_my_dealer_payroll('17410000-0000-4000-8000-000000000021',2026,10)->>'net_pay_vnd'='5000000';END $$;
RESET ROLE;
UPDATE public.payroll_periods SET status='approved' WHERE id='17410000-0000-4000-8000-000000000033';
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000008',
 $$SELECT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','approved','locked',NULL)$$);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.transition_payroll_status_secure('17410000-0000-4000-8000-000000000033','approved','locked',NULL); END $$;
RESET ROLE;
-- Payment remains canonical owner/cashier/SA; pure accountant gets no extra right.
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000006',
 $$SELECT public.prepare_payroll_payment_secure('17410000-0000-4000-8000-000000000033','bank_transfer',NULL)$$);
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000004',
 $$SELECT public.prepare_payroll_payment_secure('17410000-0000-4000-8000-000000000033','bank_transfer',NULL)$$);
-- The saved 5M row is the sole source of the prepared amount.
UPDATE public.payroll_periods SET status='locked' WHERE id='17410000-0000-4000-8000-000000000031';
DELETE FROM public.payment_records WHERE id='17410000-0000-4000-8000-000000000051';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000008',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000008","role":"authenticated"}',true);
SELECT public.prepare_payroll_payment_secure('17410000-0000-4000-8000-000000000031','bank_transfer',NULL);
RESET ROLE;
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000006',
 $$SELECT public.mark_payroll_paid_secure('17410000-0000-4000-8000-000000000031','E05 TEST',now(),NULL)$$);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000008',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000008","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.mark_payroll_paid_secure('17410000-0000-4000-8000-000000000031','E05 TEST',now(),NULL); END $$;
DO $$ DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM public.mark_payroll_paid_secure('17410000-0000-4000-8000-000000000031','E05 TEST',now(),NULL);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Expected status payment_prepared%' THEN RAISE;END IF;denied:=true;END;
 ASSERT denied,'double payment unexpectedly succeeded';
END $$;
RESET ROLE;
SELECT pg_temp.expect_payroll_denied('17410000-0000-4000-8000-000000000006',
 $$SELECT public.reconcile_payroll_payment_secure('17410000-0000-4000-8000-000000000031','TEST',NULL)$$);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.reconcile_payroll_payment_secure('17410000-0000-4000-8000-000000000031','TEST',NULL); END $$;
RESET ROLE;
-- An owner cannot reconcile a payment they personally made; SA can review it.
UPDATE public.payroll_periods SET status='paid' WHERE id='17410000-0000-4000-8000-000000000033';
INSERT INTO public.payment_records(period_id,club_id,status,total_net_vnd,dealer_count,prepared_by,paid_by,paid_at,payment_ref)
VALUES('17410000-0000-4000-8000-000000000033','17410000-0000-4000-8000-000000000011','paid',0,0,'17410000-0000-4000-8000-000000000001','17410000-0000-4000-8000-000000000001',now(),'E05 owner TEST');
SET LOCAL ROLE authenticated;
DO $$ DECLARE denied boolean:=false; BEGIN
 BEGIN PERFORM public.reconcile_payroll_payment_secure('17410000-0000-4000-8000-000000000033','TEST',NULL);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Reconciler must be different from the payer (role separation)' THEN RAISE;END IF;denied:=true;END;
 ASSERT denied,'payer reconciled own payment';
END $$;
SELECT set_config('request.jwt.claim.sub','17410000-0000-4000-8000-000000000007',true);
SELECT set_config('request.jwt.claims','{"sub":"17410000-0000-4000-8000-000000000007","role":"authenticated"}',true);
DO $$ BEGIN ASSERT public.reconcile_payroll_payment_secure('17410000-0000-4000-8000-000000000033','SA TEST',NULL);END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT total_net_vnd=5000000 AND status='reconciled' FROM public.payment_records WHERE period_id='17410000-0000-4000-8000-000000000031');
 ASSERT (SELECT net_pay_vnd=5000000 FROM public.dealer_payroll WHERE id='17410000-0000-4000-8000-000000000041');
 ASSERT NOT has_function_privilege('authenticated','public.transition_payroll_status(uuid,text,text,uuid,text)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.transition_payroll_status_secure(uuid,text,text,text)','EXECUTE');
END $$;
ROLLBACK;
SELECT 'PAYROLL_RPC_AUTHORITY_NATIVE_PASS';
