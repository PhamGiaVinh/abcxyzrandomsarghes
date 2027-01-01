-- A prior-day sale may still belong to the selected week, month or range.
BEGIN;
ALTER FUNCTION public.assistant_owner_period(uuid,date,text) RENAME TO assistant_period_before_food;
REVOKE ALL ON FUNCTION public.assistant_period_before_food(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_period(p_club uuid,p_day date,p_period text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; revenue jsonb;
BEGIN
 result:=public.assistant_period_before_food(p_club,p_day,p_period);
 IF jsonb_typeof(result->'metrics') IS DISTINCT FROM 'object' THEN RETURN result; END IF;
 WITH days AS MATERIALIZED (
   SELECT s.day,d.report FROM jsonb_to_recordset(result->'sources') s(day date,revision int)
   JOIN public.assistant_owner_support_days d ON d.club_id=p_club
     AND d.business_day=s.day AND d.revision=s.revision
   WHERE public.assistant_owner_food_revenue(d.report) IS NOT NULL
 ), origins(origin,k) AS (VALUES ('bot','foodSales'),('assisted','assistedFoodSales')),
 entries AS MATERIALIZED (
   SELECT day,origin,x.* FROM days CROSS JOIN origins
   CROSS JOIN LATERAL jsonb_to_recordset(report->k->'sources') x(
     "order" uuid,payment uuid,cancel uuid,sale boolean,amount numeric,ticket uuid,reply uuid)
 ), orders AS (
   SELECT "order",min(origin) origin,min(amount) amount,bool_or(sale) sold,
     count(cancel)>0 cancelled,
     count(DISTINCT (origin,payment,amount,ticket,reply))=1
       AND count(*) FILTER(WHERE sale)<=1 AND count(cancel)<=1
       AND (count(*)=1 OR min(day) FILTER(WHERE sale)<max(day) FILTER(WHERE cancel IS NOT NULL)) AS valid
   FROM entries GROUP BY "order"
 ), totals AS (
   SELECT o.origin,coalesce(sum(amount) FILTER(WHERE sold),0) sales,
     coalesce(sum(amount) FILTER(WHERE cancelled),0) reversals,
     coalesce(sum(amount) FILTER(WHERE cancelled AND NOT sold),0) prior
   FROM origins o LEFT JOIN orders USING(origin) GROUP BY o.origin
 )
 SELECT jsonb_object_agg(origin,jsonb_build_object('sales',sales,'reversals',reversals,
     'priorPeriodReversals',prior,'afterCancellations',sales-reversals))
 INTO revenue FROM totals
 HAVING (SELECT count(*) FROM days)=jsonb_array_length(result->'sources')
   AND max(greatest(sales,reversals))<=9007199254740991
   AND NOT EXISTS(SELECT FROM orders WHERE valid IS NOT TRUE)
   AND NOT EXISTS(
     SELECT id FROM entries e CROSS JOIN LATERAL unnest(ARRAY[e."order",e.payment,e.cancel]) ref(id)
     WHERE id IS NOT NULL GROUP BY id HAVING count(DISTINCT e."order")>1
   );
 IF revenue IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('foodRevenue',revenue);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_period(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_period(uuid,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
