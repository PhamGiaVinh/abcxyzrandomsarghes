-- Stop decisions and publication. Preserve read access, cutoff checks and immutable receipts.
BEGIN;
REVOKE ALL ON FUNCTION public.assistant_review_shifts(uuid,date,uuid,integer,text),
 public.assistant_publish_shifts(uuid,date,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
