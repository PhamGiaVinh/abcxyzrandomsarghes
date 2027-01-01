-- Disable the Dealer App pending indicator first. Preserve tasks and history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DROP FUNCTION public.dealer_task_pending_v1(uuid,uuid);
DROP INDEX private.task_pending_member_v1;
COMMIT;
