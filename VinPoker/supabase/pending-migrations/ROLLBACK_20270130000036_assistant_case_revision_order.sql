-- Emergency stop for ticket mutations. Do not restore the unsafe text sort.
-- Keep events, reads and the fixed body. Reapply 036 to resume after review.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_case_action(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
