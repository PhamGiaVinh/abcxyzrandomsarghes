-- Before activation of dependent readers. Preserve both evidence and payroll.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP TRIGGER dealer_session_entry_v1 ON floor_private.dealer_initial_assign_receipts;
DROP TRIGGER dealer_session_exit_v1 ON public.dealer_assignments;
DROP FUNCTION floor_private.record_dealer_session_evidence_v1();
COMMIT;
