BEGIN;
DROP FUNCTION public.assistant_day_base_pay(uuid,date,integer);
NOTIFY pgrst,'reload schema';
COMMIT;
