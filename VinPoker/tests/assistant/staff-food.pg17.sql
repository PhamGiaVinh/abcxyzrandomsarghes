-- Disposable migration-chain fixture only.
CREATE FUNCTION public.fixture_staff_food() RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001'; player uuid:='91000000-0000-4000-8000-000000000002';
 l uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
 d date:='2024-10-01'; lo timestamptz; v jsonb; n integer; bad uuid:=gen_random_uuid();
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at) VALUES(l,a,player,719,97,lo-interval '2 days');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('719:1',a,97,'vi','[]',true,'accepted',701,lo-interval '1 day',lo-interval '1 day');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,support_outcome,offer_key)
 VALUES('719:2',a,97,'vi','[]',false,'waiting','719:1');
 INSERT INTO public.assistant_support_cases(id,club_id,bot_id,chat_id,offer_key,decision_key,opened_at,state,assigned_to)
 VALUES(c,a,719,97,'719:1','719:2',lo-interval '6 hours','assigned',u);
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at) VALUES(c,u,'take',lo-interval '5 hours');
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,state,queued_at,finished_at,message_id)
 VALUES(m,c,u,'accepted',lo-interval '4 hours',lo-interval '3 hours',702);
 FOR n IN 1..8 LOOP
   INSERT INTO public.fnb_orders(id,club_id,client_request_id,payment_method,status,subtotal_vnd,created_at,created_by,player_ref,paid_at,paid_by,is_comp)
   VALUES(CASE n WHEN 1 THEN o WHEN 8 THEN bad ELSE gen_random_uuid() END,CASE n WHEN 2 THEN b ELSE a END,
     CASE n WHEN 3 THEN 'assistant:reserved' ELSE n::text END,'cash','paid',130000,
     lo-CASE n WHEN 4 THEN interval '4 hours' ELSE interval '1 hour' END,
     CASE n WHEN 5 THEN player ELSE u END,CASE n WHEN 6 THEN u ELSE player END,
     CASE n WHEN 8 THEN lo+interval '2 days' ELSE lo END,u,n=7);
 END LOOP;
 INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor) VALUES(o,a,'paid','pending','paid',u);
 RETURN jsonb_build_object('binding',l,'ticket',c,'order',o,'bad',bad,'reply',m);
END $$;
REVOKE ALL ON FUNCTION public.fixture_staff_food() FROM PUBLIC,anon,authenticated,service_role;
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 u uuid:='91000000-0000-4000-8000-000000000001'; player uuid:='91000000-0000-4000-8000-000000000002';
 seed jsonb:=public.fixture_staff_food(); l uuid:=(seed->>'binding')::uuid; c uuid:=(seed->>'ticket')::uuid;
 o uuid:=(seed->>'order')::uuid; bad uuid:=(seed->>'bad')::uuid; m uuid:=(seed->>'reply')::uuid;
 d date:='2024-10-01'; lo timestamptz; v jsonb; n integer; reserved uuid;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 BEGIN PERFORM public.assistant_my_staff_food(a,l,c,o); RAISE EXCEPTION 'other user'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',player::text,true);
 BEGIN PERFORM public.assistant_my_staff_food(b,l,c,o); RAISE EXCEPTION 'other club'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF jsonb_array_length(public.assistant_my_staff_food(a,l,c))<>2 THEN RAISE EXCEPTION 'candidate scope'; END IF;
 FOR n IN 1..2 LOOP
   IF public.assistant_my_staff_food(a,l,c,o)#>>'{0,linked}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'confirmation'; END IF;
 END LOOP;
 PERFORM public.assistant_my_staff_food(a,l,c,bad);
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_staff_food)<>2 THEN RAISE EXCEPTION 'duplicate'; END IF;
 UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE id=l;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM public.assistant_my_staff_food(a,l,c); RAISE EXCEPTION 'revoked'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 UPDATE public.fnb_orders SET status='cancelled',cancelled_at=lo+interval '1 day',cancelled_by=u WHERE id=o;
 INSERT INTO public.fnb_order_events(order_id,club_id,action,old_status,new_status,actor) VALUES(o,a,'cancelled','paid','cancelled',u);
 SELECT id INTO STRICT reserved FROM public.fnb_orders WHERE client_request_id='assistant:reserved';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 v:=public.assistant_owner_support(a,d);
 IF v#>>'{assistedFoodSales,afterCancellations}' IS DISTINCT FROM '130000' OR (v->'foodSales') ? 'afterCancellations'
 OR v#>>'{assistedFoodSales,sales}' IS DISTINCT FROM '130000' OR v#>>'{assistedFoodSales,reversals}' IS DISTINCT FROM '0'
 OR v#>>'{assistedFoodSales,sources,0,ticket}' IS DISTINCT FROM c::text OR v#>>'{assistedFoodSales,sources,0,reply}' IS DISTINCT FROM m::text
 OR v#>'{foodSales,sales}' IS DISTINCT FROM 'null'::jsonb OR v#>'{foodSales,sources}' IS DISTINCT FROM '[]'::jsonb
 OR v#>>'{foodSales,review,0}' IS DISTINCT FROM reserved::text THEN RAISE EXCEPTION 'staff receipt % %',v->'assistedFoodSales',v->'foodSales'; END IF;
 v:=public.assistant_owner_support(a,d+1)->'assistedFoodSales';
 IF v->>'afterCancellations' IS DISTINCT FROM '-130000' OR v->>'priorPeriodReversals' IS DISTINCT FROM '130000'
 OR v->>'sales' IS DISTINCT FROM '0' OR v->>'reversals' IS DISTINCT FROM '130000' THEN RAISE EXCEPTION 'reversal'; END IF;
 v:=public.assistant_owner_support(a,d+2)->'assistedFoodSales';
 IF v->'sales' IS DISTINCT FROM 'null'::jsonb OR v#>>'{review,0}' IS DISTINCT FROM bad::text THEN RAISE EXCEPTION 'unverified'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS customer-confirmed staff F&B, distinct sources, tenant, binding, replay, payment gap and next-day reversal';
