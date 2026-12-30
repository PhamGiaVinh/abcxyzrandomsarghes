BEGIN;
DROP FUNCTION public.assistant_tour_expense_chain(uuid,date,integer,uuid,uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
