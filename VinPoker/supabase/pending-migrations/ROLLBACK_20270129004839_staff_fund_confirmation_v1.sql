-- Disable staffPtFund first. Keep receipts and source records for reconciliation.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer,boolean);
DROP FUNCTION public.staff_pt_fund_list_v1(uuid);
DROP FUNCTION private.staff_pt_cash_4839(uuid,text,text,text,text);
COMMIT;
