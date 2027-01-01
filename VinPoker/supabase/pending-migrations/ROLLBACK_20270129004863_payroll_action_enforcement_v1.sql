-- Emergency containment. Keep historical definitions and receipts. Never restore
-- the accountant shortcut. Stop the reverse chain before rollback 4836.
BEGIN;
SET LOCAL lock_timeout='3s';
REVOKE EXECUTE ON FUNCTION public.transition_payroll_status_secure(uuid,text,text,text),
 public.prepare_payroll_payment_secure(uuid,text,text),
 public.mark_payroll_paid_secure(uuid,text,timestamptz,text),
 public.reconcile_payroll_payment_secure(uuid,text,text)
 FROM PUBLIC,anon,authenticated;
COMMIT;
