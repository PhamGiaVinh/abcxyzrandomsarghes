-- Preserve the source keys already frozen in owner reports.
BEGIN;
DROP TRIGGER assistant_capture_digest_source ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_digest_source();
COMMIT;
