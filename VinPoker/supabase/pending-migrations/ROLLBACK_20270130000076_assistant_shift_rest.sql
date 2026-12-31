-- Restore the exact reader and grants. Keep all decisions and publications.
BEGIN;
SET LOCAL lock_timeout='5s';
DROP FUNCTION public.assistant_shift_review_state(uuid,date);
ALTER FUNCTION public.assistant_shift_review_before_rest(uuid,date) RENAME TO assistant_shift_review_state;
GRANT EXECUTE ON FUNCTION public.assistant_shift_review_state(uuid,date) TO authenticated;
COMMIT;
