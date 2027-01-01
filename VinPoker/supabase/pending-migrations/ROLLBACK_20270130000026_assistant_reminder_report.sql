-- Retain receipt_id for existing snapshots. Resume with a new forward migration.
BEGIN;
DROP TRIGGER assistant_capture_reminder_delivery ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_reminder_delivery();
COMMIT;
