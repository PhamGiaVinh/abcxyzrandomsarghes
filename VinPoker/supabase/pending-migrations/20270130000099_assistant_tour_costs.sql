-- Management costs for one service day, not an event close or a ledger write.
BEGIN;
ALTER FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) RENAME TO assistant_wage_before_costs;
REVOKE ALL ON FUNCTION public.assistant_wage_before_costs(uuid,date,integer,uuid,uuid,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_wage_review(p_club uuid,p_day date,p_revision integer,p_tour uuid,
 p_expense uuid DEFAULT NULL,p_in_salary boolean DEFAULT NULL,p_expected integer DEFAULT NULL,p_basis text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE review jsonb; journal jsonb; pay jsonb; part_time numeric; assigned numeric; inside numeric;
 outside numeric; pending bigint; unpaid bigint; broken bigint; shared bigint; subtotal numeric; holds text[]:='{}';
BEGIN
 -- 098 authorizes the current owner, serializes each decision and invalidates stale votes.
 review:=public.assistant_wage_before_costs(p_club,p_day,p_revision,p_tour,p_expense,p_in_salary,p_expected,p_basis);
 journal:=review->'journal';
 pay:=review->'pay';
 SELECT sum((i->>'amount')::numeric) INTO assigned FROM jsonb_array_elements(pay->'rows') w
 CROSS JOIN LATERAL jsonb_array_elements(w->'items') i WHERE i->>'tour'=p_tour::text;
 part_time:=(journal->>'ptPaid')::numeric;
 -- An adjustment must trace back to a paid root in this day and category.
 -- Walk outwards from roots, so cycles and out-of-window ancestors never qualify.
 WITH RECURSIVE paid AS (
   SELECT x.id,x.adjusts,x.category,x.amount,d."inSalary" AS included
   FROM jsonb_to_recordset(journal->'rows') x(id uuid,adjusts uuid,category text,amount bigint,paid boolean)
   LEFT JOIN jsonb_to_recordset(review->'decisions') d(expense uuid,"inSalary" boolean) ON d.expense=x.id
   WHERE x.paid
 ), linked AS (
   SELECT id,category FROM paid WHERE adjusts IS NULL
   UNION ALL
   SELECT p.id,p.category FROM paid p JOIN linked l ON p.adjusts=l.id AND p.category=l.category
 )
 SELECT sum(amount) FILTER(WHERE included),sum(amount) FILTER(WHERE NOT included),
   count(*) FILTER(WHERE included IS NULL),count(*) FILTER(WHERE l.id IS NULL),
   count(*) FILTER(WHERE p.category IN ('rent','utilities'))
 INTO inside,outside,pending,broken,shared FROM paid p LEFT JOIN linked l ON l.id=p.id;
 SELECT count(*) INTO unpaid FROM jsonb_array_elements(journal->'rows') x WHERE x->'paid'='false';
 IF pending>0 THEN holds:=array_append(holds,'decisions'); END IF;
 IF broken>0 THEN holds:=array_append(holds,'adjustments'); END IF;
 IF shared>0 THEN holds:=array_append(holds,'overhead'); END IF;
 IF (pay->>'pending')::bigint IS DISTINCT FROM 0 THEN holds:=array_append(holds,'hours'); END IF;
 IF assigned IS NULL AND part_time IS NULL THEN holds:=array_append(holds,'wages'); END IF;
 IF journal->'ptOverlaps' IS DISTINCT FROM '[]'::jsonb OR journal->'ptMonths' IS DISTINCT FROM '[]'::jsonb
 THEN holds:=array_append(holds,'partTime'); END IF;
 IF inside<0 OR inside>coalesce(assigned,0)+coalesce(part_time,0) OR outside<0
 THEN holds:=array_append(holds,'amounts'); END IF;
 IF cardinality(holds)=0 AND journal->>'paid' IS NOT NULL
   AND (journal->>'paid')::numeric=coalesce(inside,0)+coalesce(outside,0) THEN
   -- Only the represented sources. Keep unpaid receipts, idle hours and unverified pay out.
   subtotal:=coalesce(assigned,0)+coalesce(part_time,0)+coalesce(outside,0);
 END IF;
 RETURN review||jsonb_build_object('costs',jsonb_build_object(
   'base',assigned::text,'partTime',part_time::text,'inside',inside::text,'outside',outside::text,
   'pending',pending,'unpaid',unpaid,'holds',holds,'subtotal',subtotal::text));
END $$;
REVOKE ALL ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_wage_review(uuid,date,integer,uuid,uuid,boolean,integer,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
