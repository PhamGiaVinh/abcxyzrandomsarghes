BEGIN;
DROP TRIGGER assistant_capture_z_club_backlog ON public.assistant_owner_support_days;
DROP FUNCTION public.assistant_snapshot_club_backlog();
DROP FUNCTION public.assistant_queue_counts(jsonb);
ALTER FUNCTION public.assistant_queue_before_club_backlog(jsonb) RENAME TO assistant_queue_counts;
COMMIT;
