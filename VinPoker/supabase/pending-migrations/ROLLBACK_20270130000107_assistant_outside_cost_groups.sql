-- Keep all Owner decisions, expense history and payroll receipts intact.
BEGIN;
DROP FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text);
ALTER FUNCTION public.assistant_wage_before_groups(uuid,date,integer,uuid,uuid,boolean,integer,text) RENAME TO assistant_wage_review;
GRANT EXECUTE ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
