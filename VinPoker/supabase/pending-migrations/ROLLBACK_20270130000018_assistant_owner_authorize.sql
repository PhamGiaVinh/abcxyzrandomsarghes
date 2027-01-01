-- Stop the internal bot before rollback. Keep receipts intact.
BEGIN;
DROP FUNCTION public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer);
NOTIFY pgrst, 'reload schema';
COMMIT;
