BEGIN;
DROP TRIGGER assistant_capture_webhook_intake_staff ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_intake_handoffs();
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_intake_handoffs(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
