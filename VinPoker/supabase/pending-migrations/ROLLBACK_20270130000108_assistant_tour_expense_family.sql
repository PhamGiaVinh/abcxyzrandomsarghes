BEGIN;
DROP FUNCTION public.assistant_tour_expense_family(uuid,date,integer,uuid,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
