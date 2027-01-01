-- Contain access before any forward recovery. Do not restore old role checks
-- or resume payroll until the revised gates have been reviewed again.
BEGIN;
SET LOCAL lock_timeout='3s';
REVOKE EXECUTE ON FUNCTION public.calculate_club_payroll(uuid,date,date),
 public.save_payroll_period_secure(uuid,integer,integer,date,date,jsonb),
 public.save_payroll_period_v2(uuid,integer,integer,date,date,jsonb,uuid),
 public.transition_payroll_status_secure(uuid,text,text,text),
 public.prepare_payroll_payment_secure(uuid,text,text),
 public.mark_payroll_paid_secure(uuid,text,timestamptz,text),
 public.reconcile_payroll_payment_secure(uuid,text,text)
 FROM PUBLIC,anon,authenticated;
COMMIT;
