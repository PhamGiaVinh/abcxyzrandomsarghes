-- Stop serving the lookup before rollback. No receipt or ledger is changed.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean) FROM service_role;
DROP FUNCTION public.assistant_quote_ticket(uuid,bigint,bigint,uuid,boolean);
COMMIT;
