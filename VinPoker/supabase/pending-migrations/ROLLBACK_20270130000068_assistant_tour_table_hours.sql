BEGIN;
DROP FUNCTION public.assistant_tour_table_hours(uuid,date,integer,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
