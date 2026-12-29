BEGIN;
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_empty_intake(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
