-- HOLD only: retire the new write/read endpoints, preserve every frozen job,
-- observation, original receipt, copy configuration and financial record.
BEGIN;
REVOKE ALL ON FUNCTION public.fnb_create_print_job_v1(uuid,uuid,text,uuid,uuid,bigint,integer[],uuid),public.fnb_get_print_job_v1(uuid,uuid,uuid),public.fnb_list_print_jobs_v1(uuid,uuid,uuid),public.fnb_claim_print_dispatch_v1(uuid,uuid,uuid),public.fnb_record_print_observation_v1(uuid,uuid,uuid,uuid,text,integer,text)FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
