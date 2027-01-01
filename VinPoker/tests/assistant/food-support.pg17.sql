-- Exercise the same frozen paid order, then copies of its JSON evidence only.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; saved jsonb; op jsonb;
 counter_id uuid; comp_id uuid; direct jsonb; n text; m text; changed jsonb; ledger jsonb; f jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT business_day,report,operating_sources INTO STRICT d,saved,op FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND report->'supportAccepted'='["422:1"]'::jsonb;
 SELECT id INTO STRICT counter_id FROM public.fnb_orders WHERE club_id=a AND client_request_id='TEST independent counter';
 SELECT id INTO STRICT comp_id FROM public.fnb_orders WHERE club_id=a AND client_request_id='TEST complimentary';
 direct:=saved->'foodSupport';
 IF direct IS DISTINCT FROM public.assistant_food_support(saved,op)
   OR (direct @> jsonb_build_object('artifact',op->'artifact','net',57000,'belowNet',50000,
     'rows',jsonb_build_array(jsonb_build_object('id',comp_id,'price',0,'net',7000,'kind','comp'),
       jsonb_build_object('id',counter_id,'price',45000,'net',50000,'kind','below')))) IS NOT TRUE
   OR jsonb_array_length(direct->'rows')<>2 THEN RAISE EXCEPTION 'gift and below cost mismatch'; END IF;
 SELECT (ord-1)::text INTO STRICT n FROM jsonb_array_elements(op->'food') WITH ORDINALITY e(item,ord)
   WHERE item->>'id'=counter_id::text;
 SELECT (ord-1)::text INTO STRICT m FROM jsonb_array_elements(saved#>'{foodCosts,rows}') WITH ORDINALITY e(item,ord)
   WHERE item->>'id'=counter_id::text;
 ledger:=jsonb_set(op,ARRAY['food',n,'paid'],'50000');
 f:=public.assistant_food_support(saved,ledger);
 IF (f @> '{"net":7000,"belowNet":0}') IS NOT TRUE OR jsonb_array_length(f->'rows')<>1 THEN RAISE EXCEPTION 'at cost'; END IF;
 ledger:=jsonb_set(jsonb_set(op,ARRAY['food',n,'paid'],'0'),ARRAY['food',n,'cancelled'],'45000');
 changed:=jsonb_set(saved,ARRAY['foodCosts','rows',m],(saved#>ARRAY['foodCosts','rows',m])||
   '{"sale":false,"cancel":true,"returned":20000}'::jsonb);
 changed:=jsonb_set(changed,'{foodCosts,net}','-30000');
 f:=public.assistant_food_support(changed,ledger);
 IF (f @> '{"net":-13000,"belowNet":-20000,"rows":[{"price":45000,"net":-20000,"kind":"below"}]}') IS NOT TRUE
 THEN RAISE EXCEPTION 'prior period partial return'; END IF;
 IF public.assistant_food_support(saved,op-'artifact') IS NOT NULL
 OR public.assistant_food_support(saved,jsonb_set(op,'{food}',(op->'food')||(op->'food'))) IS NOT NULL
 OR public.assistant_food_support(saved-'foodMargins',op) IS NOT NULL
 OR EXISTS(SELECT FROM unnest(ARRAY['authenticated','anon','service_role']) r
   WHERE has_function_privilege(r,'public.assistant_food_support(jsonb,jsonb)','execute')
      OR has_function_privilege(r,'public.assistant_capture_food_support()','execute'))
 THEN RAISE EXCEPTION 'invalid support evidence or grant'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_support(a,d)->'foodSupport' IS DISTINCT FROM direct THEN RAISE EXCEPTION 'replay'; END IF;
END $$;
ROLLBACK;
