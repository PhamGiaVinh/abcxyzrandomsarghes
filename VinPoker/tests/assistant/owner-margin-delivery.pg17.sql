-- Disposable historical orders. No real checkout, customer, stock or Telegram connection.
BEGIN;
\i tests/assistant/owner-responses.pg17.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 other_guest uuid:=gen_random_uuid(); other_link uuid:=gen_random_uuid(); new_tour uuid;
 guest uuid:=gen_random_uuid(); link uuid:=gen_random_uuid(); reg uuid:=gen_random_uuid();
 tour uuid:=gen_random_uuid(); quote uuid:=gen_random_uuid(); menu uuid:=gen_random_uuid(); second_menu uuid:=gen_random_uuid();
 gift uuid:=gen_random_uuid(); discounted uuid:=gen_random_uuid();
 meal uuid:=gen_random_uuid(); assisted uuid:=gen_random_uuid(); ticket uuid:=gen_random_uuid();
 reply uuid:=gen_random_uuid(); assignment bigint; c record; hi timestamptz; paid timestamptz;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR (SELECT count(*) FROM public.clubs)<>2 OR EXISTS(SELECT FROM public.assistant_owner_deliveries)
 THEN RAISE EXCEPTION 'isolated owner archive required'; END IF;
 SELECT ((statement_timestamp() AT TIME ZONE timezone)::date+time '06:00') AT TIME ZONE timezone
 INTO STRICT hi FROM public.club_settings WHERE club_id=a;
 paid:=hi-interval '25 hours';
 FOR c IN SELECT id,owner_id,CASE WHEN id=a THEN 87 ELSE 88 END AS peer FROM public.clubs WHERE id IN (a,b) LOOP
   INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
     VALUES(c.id,c.owner_id,721,c.peer,clock_timestamp());
   PERFORM set_config('request.jwt.claim.sub',c.owner_id::text,true);
   SET LOCAL ROLE authenticated;
   IF NOT public.assistant_daily_schedule(c.id,true) THEN RAISE EXCEPTION 'schedule'; END IF;
   SET LOCAL ROLE service_role;
   IF NOT public.assistant_owner_subscribe(c.id,723,c.peer,true,101,721,ceil(extract(epoch FROM clock_timestamp()))::bigint)
   THEN RAISE EXCEPTION 'subscription'; END IF;
   RESET ROLE;
   UPDATE public.assistant_daily_optins SET digest_v2_enabled=true WHERE club_id=c.id;
   INSERT INTO public.fnb_settings(club_id,fnb_in_club_net) VALUES(c.id,true)
     ON CONFLICT(club_id) DO UPDATE SET fnb_in_club_net=true;
 END LOOP;
 -- One settled call, one pending at capture, and a prior-day call excluded from this revision.
 INSERT INTO public.assistant_model_calls(request_id,club_id,dept,model,business_day,reserved,actual,
   started_at,settled_at,prompt_nano,completion_nano,prompt_tokens,completion_tokens)
 SELECT gen_random_uuid(),a,'concierge','test-only',(hi AT TIME ZONE timezone)::date-ago,
   reserve,amount,stamp,CASE WHEN amount IS NOT NULL THEN stamp+interval '1 second' END,
   1000,2000,amount,CASE WHEN amount IS NOT NULL THEN 0 END
 FROM public.club_settings CROSS JOIN (VALUES
   (1,250,125,hi-interval '3 hours'),(1,300,NULL,hi-interval '2 hours'),
   (2,900,899,hi-interval '27 hours')) v(ago,reserve,amount,stamp)
 WHERE club_id=a;
 INSERT INTO auth.users(id) VALUES(guest);
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at)
   VALUES(link,a,guest,721,910,paid-interval '2 hours',paid-interval '90 minutes');
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
   VALUES(tour,a,'TEST previous day',paid-interval '1 hour',100000,'playing');
 INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,reference_code,status,
   created_at,committed_at,confirmed_at,cashier_paid_at)
   VALUES(reg,tour,a,guest,100000,100000,'TESTMARGIN','confirmed',paid-interval '1 hour',paid-interval '1 hour',
     paid-interval '50 minutes',paid-interval '50 minutes');
 INSERT INTO auth.users(id) VALUES(other_guest);
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at)
   VALUES(other_link,a,other_guest,721,912,paid-interval '2 hours',paid-interval '90 minutes');
 PERFORM pg_temp.seed_owner_responses(a,link,other_link,hi);
 -- Two registrations at distinct tournaments for the same responder. The earlier meal registration is out of scope.
 FOR i IN 1..2 LOOP
   new_tour:=gen_random_uuid();
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
     VALUES(new_tour,a,'TEST later '||i,hi+interval '1 day',100000,'playing');
   INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,reference_code,status,created_at,committed_at)
     VALUES(gen_random_uuid(),new_tour,a,guest,100000,100000,'TESTAFTER'||i,'pending',
       hi-interval '5 hours',hi-interval '5 hours'+i*interval '1 minute');
 END LOOP;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
   VALUES('721:851',a,910,'vi','[]',true,'accepted',851,hi-interval '5 hours',hi-interval '5 hours');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at,offer_key,support_outcome)
   VALUES('721:852',a,910,'vi','[]',false,'accepted',852,hi-interval '4 hours',hi-interval '4 hours','721:851','waiting');
 INSERT INTO public.assistant_support_cases(id,club_id,bot_id,chat_id,offer_key,decision_key,opened_at,state,assigned_to)
   VALUES(ticket,a,721,910,'721:851','721:852',hi-interval '4 hours','assigned',agent);
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
   VALUES(ticket,agent,'take',hi-interval '210 minutes') RETURNING id INTO assignment;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
   VALUES(reply,ticket,agent,hi-interval '200 minutes','accepted',hi-interval '190 minutes',853);
 PERFORM floor_private.fnb_cash_event_gate_v1(a);
 INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd)
   VALUES(menu,a,'TEST hot',30000),(second_menu,a,'TEST cold',40000);
 INSERT INTO public.fnb_orders(id,club_id,source,status,client_request_id,subtotal_vnd,cogs_vnd,created_by,player_ref,paid_by,paid_at,created_at)
   VALUES(meal,a,'counter','paid','assistant:'||quote::text,70000,40000,agent,guest,agent,paid,paid-interval '1 minute'),
     (assisted,a,'counter','paid','TEST assisted margin',30000,19000,agent,guest,agent,hi-interval '1 hour',hi-interval '2 hours');
 INSERT INTO public.fnb_orders(id,club_id,source,status,client_request_id,subtotal_vnd,cogs_vnd,paid_by,paid_at,created_at,is_comp)
 VALUES(gift,a,'counter','paid','TEST gift',0,7000,agent,hi-interval '1 hour',hi-interval '2 hours',true),
   (discounted,a,'counter','paid','TEST below',45000,50000,agent,hi-interval '1 hour',hi-interval '2 hours',false);
 INSERT INTO public.fnb_order_items(order_id,club_id,menu_item_id,name_snapshot,qty,unit_cost_snapshot,line_status,shipped_at)
   VALUES(gift,a,menu,'TEST gift',1,7000,'paid',NULL),
     (discounted,a,menu,'TEST below',2,25000,'paid',NULL),
     (meal,a,menu,'TEST kept',1,30000,'shipped',paid+interval '1 minute'),
     (meal,a,second_menu,'TEST returned',1,10000,'cancelled',NULL),
     (assisted,a,menu,'TEST assisted',1,19000,'paid',NULL);
 INSERT INTO floor_private.fnb_paid_line_snapshot_v1(line_id,order_id,club_id,qty,unit_cost,ingredients)
   SELECT id,order_id,club_id,qty,unit_cost_snapshot,'[]' FROM public.fnb_order_items WHERE order_id IN (meal,assisted,gift,discounted);
 UPDATE public.fnb_orders SET status='cancelled',cancelled_by=agent,cancelled_at=hi-interval '1 minute' WHERE id=meal;
 INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor,created_at,metadata)
   VALUES(meal,a,'paid','pending','paid',agent,paid,'{}'),
     (assisted,a,'paid','pending','paid',agent,hi-interval '1 hour','{}'),
     (meal,a,'cancelled','paid','cancelled',agent,hi-interval '1 minute','{"cancel_cost_version":1,"returned_cogs_vnd":10000}');
 INSERT INTO public.assistant_fnb_quotes(id,binding,registration_id,request_id,destination,terms,expires_at,order_id,confirmed_at)
   VALUES(quote,link,reg,819,'{}','{"currency":"VND","method":"cash","total":70000}',paid,meal,paid-interval '3 minutes');
 INSERT INTO public.assistant_staff_food(order_id,club_id,binding,ticket,reply,assignment,confirmed_at)
   VALUES(assisted,a,link,ticket,reply,assignment,hi-interval '90 minutes');
END $$;
COMMIT;
DO $$
BEGIN
 PERFORM public.assistant_run_daily();
 IF (SELECT count(*) FROM public.assistant_owner_support_days WHERE revision=1 AND report ? 'foodMargins')<>2 THEN
   RAISE EXCEPTION 'expected two owner margin snapshots';
 END IF;
 -- In-memory variation only. Count a paid and cancelled order in both flows.
 DECLARE base jsonb; item jsonb; changed jsonb; counts jsonb;
 BEGIN
   SELECT report INTO STRICT base FROM public.assistant_owner_support_days
   WHERE club_id='92000000-0000-4000-8000-000000000001' AND revision=1;
   item:=jsonb_build_object('order',gen_random_uuid(),'payment',gen_random_uuid(),
     'cancel',gen_random_uuid(),'sale',true,'amount',40000);
   changed:=jsonb_set(base,'{foodSales}',(base->'foodSales')||jsonb_build_object(
     'sources',(base#>'{foodSales,sources}')||jsonb_build_array(item),'sales',40000,'reversals',110000));
   counts:=public.assistant_owner_food_revenue(changed);
   IF counts#>'{breakdown,bot,orders}' IS DISTINCT FROM '{"paid":1,"cancelled":2,"prior":1}'::jsonb
     OR counts#>'{breakdown,assisted,orders}' IS DISTINCT FROM '{"paid":1,"cancelled":0,"prior":0}'::jsonb
     OR counts->>'bot' IS DISTINCT FROM '-70000'
     OR public.assistant_owner_food_revenue(jsonb_set(changed,'{foodSales,sources,1,order}',
        changed#>'{assistedFoodSales,sources,0,order}')) IS NOT NULL
   THEN RAISE EXCEPTION 'source counts or duplicate order'; END IF;
 END;
 -- Settlement after capture must not change the digest about to be sent.
 UPDATE public.assistant_model_calls SET actual=211,prompt_tokens=211,completion_tokens=0,settled_at=clock_timestamp()
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND model='test-only' AND actual IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing pending call'; END IF;
END $$;
