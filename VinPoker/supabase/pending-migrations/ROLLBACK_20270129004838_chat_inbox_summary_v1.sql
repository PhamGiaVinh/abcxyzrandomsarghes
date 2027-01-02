-- Disable chatInboxSummary and drain readers before rollback.
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP FUNCTION public.chat_inbox_summary_v1(boolean);
COMMIT;
