-- Restore 098 with its exact decision history, no recalculation or data removal.
BEGIN;
DROP FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text);
ALTER FUNCTION public.assistant_wage_before_costs(uuid,date,integer,uuid,uuid,boolean,integer,text) RENAME TO assistant_wage_review;
GRANT EXECUTE ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
