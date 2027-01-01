DO $$
DECLARE b uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); artifact uuid:=gen_random_uuid();
 line uuid:=gen_random_uuid(); snapshot jsonb; ops jsonb; invalid jsonb; actor text;
BEGIN
 FOREACH actor IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(actor,'public.assistant_food_margin(jsonb,jsonb)','EXECUTE')
     OR has_function_privilege(actor,'public.assistant_capture_food_margin()','EXECUTE')
   THEN RAISE EXCEPTION 'margin helper grants'; END IF;
 END LOOP;
 snapshot:=jsonb_build_object(
   'foodSales',jsonb_build_object('review','[]'::jsonb,'sales',0,'reversals',40000,'priorPeriodReversals',40000,
     'afterCancellations',-40000,'sources',jsonb_build_array(jsonb_build_object('order',b,'payment',gen_random_uuid(),
       'cancel',gen_random_uuid(),'sale',false,'amount',40000))),
   'assistedFoodSales',jsonb_build_object('review','[]'::jsonb,'sales',130000,'reversals',0,'priorPeriodReversals',0,
     'afterCancellations',130000,'sources',jsonb_build_array(jsonb_build_object('order',a,'payment',gen_random_uuid(),
       'cancel',NULL,'sale',true,'amount',130000,'ticket',gen_random_uuid(),'reply',gen_random_uuid()))),
   'foodCosts',jsonb_build_object('artifact',artifact,'net',27000,'compNet',0,'rows',jsonb_build_array(
     jsonb_build_object('id',b,'comp',false,'sale',false,'cancel',true,'cost',18000,'returned',3000,'lines',jsonb_build_array(line)),
     jsonb_build_object('id',a,'comp',false,'sale',true,'cancel',false,'cost',30000,'returned',0,'lines',jsonb_build_array(gen_random_uuid())))));
 ops:=jsonb_build_object('artifact',artifact,'food',jsonb_build_array(
   jsonb_build_object('id',a,'paid',130000,'cancelled',0),jsonb_build_object('id',b,'paid',0,'cancelled',40000)));
 IF public.assistant_food_margin(snapshot,ops) IS DISTINCT FROM jsonb_build_object('artifact',artifact,
   'bot',jsonb_build_object('ids',jsonb_build_array(b),'cost',-3000,'revenue',-40000,'difference',-37000),
   'assisted',jsonb_build_object('ids',jsonb_build_array(a),'cost',30000,'revenue',130000,'difference',100000))
 THEN RAISE EXCEPTION 'signed margin by origin'; END IF;
 FOREACH invalid IN ARRAY ARRAY[
   snapshot-'foodCosts',snapshot#-'{assistedFoodSales,sources,0,ticket}',snapshot#-'{foodCosts,rows,1}',
   jsonb_set(snapshot,'{foodCosts,rows,1,lines,0}',to_jsonb(line)),
   jsonb_set(snapshot,'{foodCosts,rows,1,id}',to_jsonb(b)),
   jsonb_set(snapshot,'{foodCosts,rows,0,cost}','null'),
   jsonb_set(snapshot,'{foodCosts,rows,0,cancel}','false'),
   jsonb_set(snapshot,'{foodCosts,rows,1,comp}','true'),
   jsonb_set(snapshot,'{foodCosts,rows,0,cost}','2999'),
   jsonb_set(snapshot,'{foodCosts,net}','0'),
   jsonb_set(snapshot,'{foodSales,sources,0,order}',to_jsonb(a))
 ] LOOP
   IF public.assistant_food_margin(invalid,ops) IS NOT NULL THEN RAISE EXCEPTION 'unverified origin'; END IF;
 END LOOP;
 FOREACH invalid IN ARRAY ARRAY[ops-'food',ops#-'{food,1}',jsonb_set(ops,'{artifact}',to_jsonb(gen_random_uuid())),
   jsonb_set(ops,'{food,1,cancelled}','39999'),jsonb_set(ops,'{food,0,paid}','129999')]
 LOOP
   IF public.assistant_food_margin(snapshot,invalid) IS NOT NULL THEN RAISE EXCEPTION 'unverified ledger'; END IF;
 END LOOP;
END $$;
SELECT 'PASS bot and staff F&B differences, partial return, tied receipts, incomplete sources and grants';
