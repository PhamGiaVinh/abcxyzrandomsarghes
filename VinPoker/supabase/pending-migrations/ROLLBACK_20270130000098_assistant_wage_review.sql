-- Disable the review entry point. Retain the restricted audit trail for reconciliation.
-- Any reactivation must review the retained table before enabling a new writer.
BEGIN;
DROP FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text);
REVOKE ALL ON public.assistant_wage_reviews FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
