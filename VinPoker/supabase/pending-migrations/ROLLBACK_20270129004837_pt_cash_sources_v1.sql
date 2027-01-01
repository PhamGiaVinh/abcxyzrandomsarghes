-- Stop cash writes before rollback. Retain the source journal and voucher evidence.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP TRIGGER pt_dealer_cash_capture_v1 ON public.dealer_pt_wage_payments;
DROP TRIGGER pt_staff_cash_capture_v1 ON public.staff_pt_wage_payments;
DROP FUNCTION private.pt_cash_capture_v1(),public.pt_cash_report_v1(uuid,timestamptz,timestamptz),public.pt_cash_match_v1(uuid,uuid,bigint,text);
ALTER TABLE private.pt_cash_source_v1 RENAME TO pt_cash_source_retired_4837;
ALTER TABLE private.pt_cash_match_v1 RENAME TO pt_cash_match_retired_4837;
COMMIT;
