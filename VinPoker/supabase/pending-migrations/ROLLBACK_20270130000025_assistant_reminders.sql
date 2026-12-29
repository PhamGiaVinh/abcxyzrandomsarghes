-- Stop the worker first and reconcile claimed and sending attempts. Retain decisions and receipts.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_reminder_set(uuid,bigint,bigint,bigint,bigint,text,text,boolean),
 public.assistant_reminder_claim(uuid,bigint),public.assistant_reminder_authorize(uuid,bigint,uuid),
 public.assistant_reminder_finish(uuid,bigint,uuid,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
