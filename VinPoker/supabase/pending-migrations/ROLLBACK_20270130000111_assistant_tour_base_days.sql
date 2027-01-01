BEGIN;
DROP FUNCTION public.assistant_tour_base_days(uuid,date,integer,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
