-- Disable the calling UI first. Preserve all existing payment receipts.
DROP FUNCTION public.confirm_staff_pt_cash_v1(uuid,uuid,uuid,uuid,bigint,integer);
