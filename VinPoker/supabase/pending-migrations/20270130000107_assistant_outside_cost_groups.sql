-- Deploy compatible Owner UI first. Reuse the authorized decision and its exact cost basis.
BEGIN;
ALTER FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) RENAME TO assistant_wage_before_groups;
REVOKE ALL ON FUNCTION public.assistant_wage_before_groups(uuid,date,integer,uuid,uuid,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_wage_review(p_club uuid,p_day date,p_revision integer,p_tour uuid,
 p_expense uuid DEFAULT NULL,p_in_salary boolean DEFAULT NULL,p_expected integer DEFAULT NULL,p_basis text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE review jsonb; grouped jsonb; total numeric;
BEGIN
 review:=public.assistant_wage_before_groups(p_club,p_day,p_revision,p_tour,p_expense,p_in_salary,p_expected,p_basis);
 IF review#>>'{costs,subtotal}' IS NULL THEN RETURN review; END IF;
 -- No second journal read. Keep signed adjustments and all original receipt IDs.
 WITH buckets AS (
   SELECT x.category,sum(x.amount) amount,jsonb_agg(x.id ORDER BY x.id) receipts
   FROM jsonb_to_recordset(review#>'{journal,rows}') x(id uuid,category text,amount bigint,paid boolean)
   JOIN jsonb_to_recordset(review->'decisions') d(expense uuid,"inSalary" boolean) ON d.expense=x.id
   WHERE x.paid AND d."inSalary" IS FALSE GROUP BY x.category
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('category',category,'amount',amount::text,
   'receipts',receipts) ORDER BY category),'[]'::jsonb),sum(amount)
 INTO grouped,total FROM buckets;
 IF total IS DISTINCT FROM (review#>>'{costs,outside}')::numeric THEN RAISE EXCEPTION 'cost groups disagree'; END IF;
 RETURN review||jsonb_build_object('outsideGroups',grouped);
END $$;
REVOKE ALL ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
