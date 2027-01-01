-- Keep the internal bot stopped until a compatible version is reviewed.
BEGIN;
DROP FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint,bigint,bigint);
GRANT EXECUTE ON FUNCTION public.assistant_owner_subscribe(uuid,bigint,bigint,boolean,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
