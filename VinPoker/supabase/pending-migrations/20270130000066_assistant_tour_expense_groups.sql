-- Group only the already scoped journal. Never join payroll or re-read live rows.
BEGIN;
CREATE FUNCTION public.assistant_tour_expense_groups(p_club uuid,p_day date,p_revision integer,p_tour uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE journal jsonb; categories jsonb;
BEGIN
 journal:=public.assistant_tour_expenses(p_club,p_day,p_revision,p_tour);
 SELECT coalesce(jsonb_object_agg(category,jsonb_build_object('paid',paid,'unpaid',unpaid,'count',n)),'{}')
 INTO categories FROM (
   SELECT category,count(*) n,coalesce(sum(amount) FILTER(WHERE paid),0) paid,
     coalesce(sum(amount) FILTER(WHERE NOT paid),0) unpaid
   FROM jsonb_to_recordset(journal->'rows') AS x(category text,paid boolean,amount bigint)
   GROUP BY category
 ) groups_by_category;
 RETURN journal||jsonb_build_object('categories',categories);
END $$;
REVOKE ALL ON FUNCTION public.assistant_tour_expense_groups(uuid,date,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_tour_expense_groups(uuid,date,integer,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
