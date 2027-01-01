-- HOLD only: preserve all immutable print history and prior APIs.
BEGIN;
REVOKE ALL ON FUNCTION public.fnb_list_print_jobs_for_point_v1(uuid,uuid,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
