-- Disable chatInboxSummary and drain readers before rollback.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
 IF to_regprocedure('public.chat_inbox_summary_v2(boolean)') IS NOT NULL THEN
  RAISE EXCEPTION 'Rollback 20270129004842 before 20270129004841';
 END IF;
END $$;
DROP FUNCTION public.chat_inbox_summary_v1(boolean);
COMMIT;
