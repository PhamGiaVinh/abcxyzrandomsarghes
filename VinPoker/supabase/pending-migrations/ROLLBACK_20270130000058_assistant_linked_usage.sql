BEGIN;
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_linked_usage(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
