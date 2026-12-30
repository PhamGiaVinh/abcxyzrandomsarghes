BEGIN;
DROP FUNCTION public.assistant_tour_expense_groups(uuid,date,integer,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
