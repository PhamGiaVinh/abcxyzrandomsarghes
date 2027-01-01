-- Preserve the frozen grouping on existing reports.
BEGIN;
DROP TRIGGER assistant_capture_webhook_intake_usage_z_chat ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_chat_day();
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_chat_day(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
