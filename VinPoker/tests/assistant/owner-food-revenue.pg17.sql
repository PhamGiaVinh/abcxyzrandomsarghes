DO $$
DECLARE b jsonb; a jsonb; v jsonb; invalid jsonb; actor text;
BEGIN
 FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(actor,'public.assistant_owner_food_revenue(jsonb)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_food_net_before_breakdown(jsonb)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_claim_before_food_revenue(uuid,bigint)','EXECUTE')
   OR has_function_privilege(actor,'public.assistant_owner_claim(uuid,bigint)','EXECUTE')<>(actor='service_role')
   THEN RAISE EXCEPTION 'owner food claim grants'; END IF;
 END LOOP;
 b:=jsonb_build_object('order',gen_random_uuid(),'payment',gen_random_uuid(),'cancel',gen_random_uuid(),
   'sale',false,'amount',40000);
 a:=jsonb_build_object('order',gen_random_uuid(),'payment',gen_random_uuid(),'cancel',NULL,
   'sale',true,'amount',130000,'ticket',gen_random_uuid(),'reply',gen_random_uuid());
 v:=jsonb_build_object(
   'foodSales',jsonb_build_object('review','[]'::jsonb,'sources',jsonb_build_array(b),
      'sales',0,'reversals',40000,'priorPeriodReversals',40000,'afterCancellations',-40000),
   'assistedFoodSales',jsonb_build_object('review','[]'::jsonb,'sources',jsonb_build_array(a),
      'sales',130000,'reversals',0,'priorPeriodReversals',0,'afterCancellations',130000));
 IF public.assistant_owner_food_revenue(v) IS DISTINCT FROM '{"bot":-40000,"assisted":130000,
   "breakdown":{"bot":{"sales":0,"reversals":40000,"priorPeriodReversals":40000},
   "assisted":{"sales":130000,"reversals":0,"priorPeriodReversals":0}}}'::jsonb
 THEN RAISE EXCEPTION 'signed food receipts'; END IF;
 FOREACH invalid IN ARRAY ARRAY[
   v-'foodSales',v-'assistedFoodSales',v#-'{foodSales,afterCancellations}',
   v#-'{assistedFoodSales,sources,0,reply}',v#-'{assistedFoodSales,sources,0,ticket}',
   jsonb_set(v,'{foodSales,sources,0,order}',a->'order'),
   jsonb_set(v,'{foodSales,sources,0,cancel}',a->'payment'),
   jsonb_set(v,'{foodSales,sources,0,payment}',b->'cancel'),
   jsonb_set(v,'{foodSales,sources,0,order}','"invalid"'),
   jsonb_set(v,'{foodSales,review}',jsonb_build_array(gen_random_uuid())),
   jsonb_set(v,'{foodSales,priorPeriodReversals}','0'),
   jsonb_set(v,'{assistedFoodSales,sales}','1'),
   jsonb_set(v,'{assistedFoodSales,sources,0,amount}','"130000"'),
   jsonb_set(v,'{assistedFoodSales,sources}',jsonb_build_array(a,a))
 ] LOOP
   IF public.assistant_owner_food_revenue(invalid) IS NOT NULL THEN RAISE EXCEPTION 'unverified food amounts'; END IF;
 END LOOP;
END $$;
SELECT 'PASS owner F&B net by origin, prior-period cancellation, missing, invalid, duplicate sources and grants';
