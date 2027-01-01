-- Stop recovery without reopening or deleting any attempt.
BEGIN;
DROP FUNCTION public.assistant_reminder_claim(uuid,bigint);
ALTER FUNCTION public.assistant_reminder_claim_before_recovery(uuid,bigint) RENAME TO assistant_reminder_claim;
GRANT EXECUTE ON FUNCTION public.assistant_reminder_claim(uuid,bigint) TO service_role;
DROP INDEX public.assistant_reminders_inflight;
COMMIT;
