-- Preserve original observations and issued reports. Stop marking new cases.
BEGIN;
DROP TRIGGER assistant_capture_webhook_intake_usage ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_intake_usage();
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_usage(jsonb) RENAME TO assistant_queue_counts;
ALTER TABLE public.assistant_request_intake ALTER COLUMN usage_observed DROP DEFAULT;
COMMIT;
