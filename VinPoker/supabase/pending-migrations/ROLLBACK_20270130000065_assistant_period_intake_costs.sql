BEGIN;
DROP FUNCTION public.assistant_owner_period(uuid,date,text);
ALTER FUNCTION public.assistant_period_before_intake_costs(uuid,date,text) RENAME TO assistant_owner_period;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
