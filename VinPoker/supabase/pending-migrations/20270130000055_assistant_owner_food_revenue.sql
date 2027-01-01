-- Report the signed daily ledger by source. No live re-read or implied cash refund.
BEGIN;
CREATE FUNCTION public.assistant_owner_food_revenue(snapshot jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path='' AS $$
DECLARE k text; s jsonb; gross numeric; reductions numeric; prior numeric;
 result jsonb:='{}'; valid boolean;
BEGIN
 FOREACH k IN ARRAY ARRAY['foodSales','assistedFoodSales'] LOOP
   s:=snapshot->k;
   IF s->'review' IS DISTINCT FROM '[]'::jsonb OR jsonb_typeof(s->'sources') IS DISTINCT FROM 'array'
   THEN RETURN NULL; END IF;
   SELECT coalesce(sum(amount) FILTER(WHERE sale),0),
          coalesce(sum(amount) FILTER(WHERE cancel IS NOT NULL),0),
          coalesce(sum(amount) FILTER(WHERE NOT sale),0),
          bool_and((jsonb_typeof(r->'amount')='number' AND amount=trunc(amount) AND amount>=0
            AND jsonb_typeof(r->'sale')='boolean' AND r ? 'cancel' AND (sale OR cancel IS NOT NULL)
            AND "order" IS NOT NULL AND payment IS NOT NULL AND
            (k='foodSales' OR (ticket IS NOT NULL AND reply IS NOT NULL))) IS TRUE)
   INTO gross,reductions,prior,valid
   FROM jsonb_array_elements(s->'sources') r
   CROSS JOIN LATERAL jsonb_to_record(r) AS x("order" uuid,payment uuid,cancel uuid,
     amount numeric,sale boolean,ticket uuid,reply uuid);
   IF valid IS FALSE OR greatest(gross,reductions)>9007199254740991 OR NOT s @> jsonb_build_object(
     'sales',gross,'reversals',reductions,'afterCancellations',gross-reductions,'priorPeriodReversals',prior)
   THEN RETURN NULL; END IF;
   result:=result||jsonb_build_object(CASE k WHEN 'foodSales' THEN 'bot' ELSE 'assisted' END,gross-reductions);
 END LOOP;
 -- Never attribute the same order or ledger event twice, even within one group.
 IF EXISTS(
   SELECT id FROM jsonb_to_recordset((snapshot#>'{foodSales,sources}')||(snapshot#>'{assistedFoodSales,sources}'))
     AS x("order" uuid,payment uuid,cancel uuid)
   CROSS JOIN LATERAL unnest(ARRAY[x."order",x.payment,x.cancel]) AS ref(id)
   WHERE id IS NOT NULL GROUP BY id HAVING count(*)>1
 ) THEN RETURN NULL; END IF;
 RETURN result;
EXCEPTION WHEN data_exception THEN RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_food_revenue(jsonb) FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_food_revenue;
REVOKE ALL ON FUNCTION public.assistant_claim_before_food_revenue(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; revenue jsonb;
BEGIN
 job:=public.assistant_claim_before_food_revenue(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT public.assistant_owner_food_revenue(report) INTO STRICT revenue FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF revenue IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('foodRevenue',revenue);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
