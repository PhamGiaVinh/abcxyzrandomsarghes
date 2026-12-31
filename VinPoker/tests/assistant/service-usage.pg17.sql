BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; owner_test uuid:='91000000-0000-4000-8000-000000000001';
 d date:='2024-11-01'; t timestamptz; l uuid; j uuid:=gen_random_uuid(); ids uuid[]; slots uuid[]; orders jsonb; r jsonb;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT t FROM public.club_settings WHERE club_id=a;
 SELECT id INTO STRICT l FROM public.assistant_links WHERE club_id=a;
 SELECT array_agg(gen_random_uuid()),array_agg(gen_random_uuid()) INTO ids,slots FROM generate_series(1,6);
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,reserved,price)
 SELECT slots[n],a,gen_random_uuid(),CASE WHEN n=1 THEN 'room' ELSE 'ride' END,'TEST',
 t-CASE WHEN n=1 THEN interval '7 days' ELSE interval '0' END,1,1,100 FROM generate_series(1,5) n;
 SELECT jsonb_agg(jsonb_build_object('id',ids[n],'resource',i.resource,'kind',i.kind,'status','CONFIRMED',
 'slots',jsonb_build_array(jsonb_build_object('id',i.id,'start',extract(epoch FROM i.starts_at)))))
 INTO orders FROM generate_series(1,5) n JOIN public.assistant_inventory i ON i.id=slots[n];
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,reserved,price)
 SELECT slots[6],a,resource,'room','TEST',t-interval '6 days',1,1,100 FROM public.assistant_inventory WHERE id=slots[1];
 SELECT jsonb_agg(CASE WHEN o->>'kind'='room' THEN jsonb_set(o,'{slots}',(o->'slots')||jsonb_build_array(
   jsonb_build_object('id',slots[6],'start',extract(epoch FROM t-interval '6 days')))) ELSE o END)
 INTO orders FROM jsonb_array_elements(orders) o;
 INSERT INTO public.assistant_journeys(id,binding,request_id,slots,quote,expires_at,result)
 VALUES(j,l,990,slots,'{}',t,jsonb_build_object('orders',orders,'checked_at',t-interval '9 days'));
 INSERT INTO public.assistant_service_cancellations(order_id,journey) VALUES(ids[3],j);
 INSERT INTO public.assistant_service_cancellations(order_id,journey,state,decided_at,decided_by,clearance_ref)
 VALUES(ids[4],j,'CANCELLED',now(),owner_test,'TEST');
 IF has_function_privilege('service_role','public.assistant_verify_usage(uuid,uuid,uuid,timestamptz,text)','EXECUTE')
 THEN RAISE EXCEPTION 'bot verification'; END IF;
 IF has_table_privilege('authenticated','public.assistant_room_nights','SELECT')
 OR has_function_privilege('service_role','public.assistant_verify_room_night(uuid,uuid,uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'night grants'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_verify_usage(a,slots[1],ids[1],t,'A01'); RAISE EXCEPTION 'wrong actor';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_room_night(a,slots[1],ids[1],'BAD'); RAISE EXCEPTION 'wrong owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',owner_test::text,true);
 BEGIN PERFORM public.assistant_verify_room_night(a,slots[1],ids[1],'BAD'); RAISE EXCEPTION 'missing check-in';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_usage(a,slots[2],ids[2],t-interval '1 second','CAR'); RAISE EXCEPTION 'early';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_usage(a,slots[2],ids[2],now()+interval '1 hour','CAR'); RAISE EXCEPTION 'future';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_usage('92000000-0000-4000-8000-000000000002',slots[1],ids[1],t,'ROOM');
 RAISE EXCEPTION 'wrong club'; EXCEPTION WHEN no_data_found THEN NULL; END;
 FOR n IN 3..4 LOOP
   IF public.assistant_usage_orders(a,slots[n]) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'cancelled listed'; END IF;
   BEGIN PERFORM public.assistant_verify_usage(a,slots[n],ids[n],t,'CAR'); RAISE EXCEPTION 'cancelled';
   EXCEPTION WHEN no_data_found THEN NULL; END;
 END LOOP;
 r:=public.assistant_verify_usage(a,slots[1],ids[1],t-interval '7 days','room-01');
 IF r IS DISTINCT FROM public.assistant_verify_usage(a,slots[1],ids[1],t-interval '7 days','ROOM-01')
 THEN RAISE EXCEPTION 'retry'; END IF;
 PERFORM public.assistant_verify_usage(a,slots[2],ids[2],t,'CAR-01');
 BEGIN PERFORM public.assistant_verify_room_night(a,slots[2],ids[2],'BAD'); RAISE EXCEPTION 'ride as room';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_room_night('92000000-0000-4000-8000-000000000002',slots[1],ids[1],'BAD');
 RAISE EXCEPTION 'night in other club'; EXCEPTION WHEN no_data_found OR insufficient_privilege THEN NULL; END;
 IF public.assistant_owner_support(a,d-7)#>>'{roomAllotment,slots,0,orders,0}' IS DISTINCT FROM ids[1]::text
 OR public.assistant_owner_support(a,d-6)#>>'{roomAllotment,slots,0,orders,0}' IS DISTINCT FROM ids[1]::text
 THEN RAISE EXCEPTION 'multi-night inventory'; END IF;
 IF public.assistant_owner_support(a,d-7)->'roomNightsUsed' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'check-in counted as completed night'; END IF;
 r:=public.assistant_verify_room_night(a,slots[1],ids[1],' night-a ');
 IF r->>'proof' IS NULL OR r IS DISTINCT FROM public.assistant_verify_room_night(a,slots[1],ids[1],'NIGHT-A')
 OR public.assistant_room_night_orders(a,slots[1]) IS DISTINCT FROM jsonb_build_array(r)
 OR public.assistant_room_night_orders(a,slots[6])#>>'{0,proof}' IS NOT NULL
 THEN RAISE EXCEPTION 'night replay or second night'; END IF;
 BEGIN PERFORM public.assistant_verify_room_night(a,slots[1],ids[1],'OTHER'); RAISE EXCEPTION 'changed proof';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM public.assistant_verify_room_night(a,slots[6],ids[1],'NIGHT-A'); RAISE EXCEPTION 'duplicate receipt';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF public.assistant_correct_support_day(a,d-7,1,gen_random_uuid(),'late_event')#>>'{roomNightsUsed,0,proof}'
 IS DISTINCT FROM r->>'proof' OR public.assistant_support_version(a,d-7,1)->'roomNightsUsed' IS DISTINCT FROM '[]'::jsonb
 OR public.assistant_owner_support(a,d-6)->'roomNightsUsed' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'night attribution, revision or cutoff'; END IF;
 BEGIN PERFORM public.assistant_verify_usage(a,slots[5],ids[5],t,'CAR-01'); RAISE EXCEPTION 'duplicate';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 r:=public.assistant_owner_support(a,d);
 IF r#>>'{serviceUsage,orders,0,id}' IS DISTINCT FROM ids[2]::text
 OR r#>>'{serviceUsage,rooms}' IS DISTINCT FROM '0'
 OR r#>>'{serviceUsage,rides}' IS DISTINCT FROM '1'
 OR public.assistant_owner_support(a,d-7)#>>'{serviceUsage,orders,0,id}' IS DISTINCT FROM ids[1]::text
 OR public.assistant_owner_support(a,d-1)->'serviceUsage' IS DISTINCT FROM '{"orders":[],"rooms":0,"rides":0,"rideSlots":0,"accounts":0,"roomAccounts":0,"rideAccounts":0,"bothServices":0}'::jsonb
 THEN RAISE EXCEPTION 'daily usage mismatch'; END IF;
 IF r->>'returnScope' IS DISTINCT FROM 'services' OR r#>>'{returns,7,0,first}' IS DISTINCT FROM 'room:'||ids[1]::text
 OR r#>>'{returns,7,0,repeat}' IS DISTINCT FROM 'ride:'||ids[2]::text OR r::text LIKE '%CAR-01%'
 THEN RAISE EXCEPTION 'attribution mismatch %',r->'returns'; END IF;
 -- A second receipt on the same pickup changes orders, not slots. Keep the original revision.
 DECLARE second_id uuid:=gen_random_uuid(); extra jsonb; corrected jsonb;
 BEGIN
   RESET ROLE;
   UPDATE public.assistant_inventory SET capacity=2,reserved=2 WHERE id=slots[2];
   SELECT o||jsonb_build_object('id',second_id) INTO STRICT extra FROM jsonb_array_elements(orders) o
     WHERE o->>'id'=ids[2]::text;
   INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at,result)
     VALUES(l,991,ARRAY[slots[2]],'{}',t,jsonb_build_object('orders',jsonb_build_array(extra),'checked_at',t-interval '1 day'));
   SET LOCAL ROLE authenticated;
   PERFORM public.assistant_verify_usage(a,slots[2],second_id,t+interval '1 minute','TEST-SHARED');
   corrected:=public.assistant_correct_support_day(a,d,1,gen_random_uuid(),'late_event');
   IF corrected#>>'{serviceUsage,rideSlots}' IS DISTINCT FROM '1'
     OR corrected#>>'{serviceUsage,rides}' IS DISTINCT FROM '2'
     OR corrected#>>'{serviceUsage,rideAccounts}' IS DISTINCT FROM '1'
     OR corrected#>>'{serviceUsage,orders,1,pickup}' IS DISTINCT FROM slots[2]::text
     OR public.assistant_support_version(a,d,1)->'serviceUsage' IS DISTINCT FROM r->'serviceUsage'
     THEN RAISE EXCEPTION 'shared pickup or original revision'; END IF;
   RAISE SQLSTATE 'Z0082';
 EXCEPTION WHEN SQLSTATE 'Z0082' THEN NULL;
 END;
END $$;
COMMIT;
SELECT 'PASS verified room and ride cohort, grants, cutoff, replay, cancellation and unique receipts';
