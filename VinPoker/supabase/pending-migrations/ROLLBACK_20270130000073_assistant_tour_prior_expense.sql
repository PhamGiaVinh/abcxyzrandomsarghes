BEGIN;
DROP FUNCTION public.assistant_tour_prior_expense(uuid,date,integer,uuid,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
