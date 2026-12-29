-- Stop staff dispatch before rollback. Retain all outbox records.
BEGIN;
DROP FUNCTION public.assistant_authorize_staff_reply(uuid,bigint,bigint,uuid,uuid);
NOTIFY pgrst, 'reload schema';
COMMIT;
