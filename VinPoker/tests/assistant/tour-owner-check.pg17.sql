DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 owner_a uuid:='91000000-0000-4000-8000-000000000001';
 cashier uuid:='91000000-0000-4000-8000-000000000002';
 invalid_tour uuid:=gen_random_uuid(); t uuid; src jsonb; result jsonb;
BEGIN
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 src:=public.assistant_owner_support(a,current_date-10)->'registrations';
 t:=(src->'botTours'->>(src->'bot'->>0))::uuid;
 IF t IS NULL OR public.get_tour_revenue_buy_close_v1(t)->>'status' IS DISTINCT FROM 'snapshot_missing'
 THEN RAISE EXCEPTION 'terminal without snapshot %',t; END IF;
 RESET ROLE;
 UPDATE public.tournaments SET status='scheduled' WHERE id=t;
 INSERT INTO public.tournament_registrations(club_id,tournament_id,player_id,reference_code,buy_in,total_pay,
  committed_at,status,cashier_paid_at,price_snapshot)
 VALUES(a,t,cashier,'TEST-FEE',100,117,now(),'pending',now(),
 '{"buy_in":100,"rake":12,"service_fee":5,"platform_fee":0,"total_pay":117}');
 SET LOCAL ROLE authenticated;
 IF public.get_tour_revenue_buy_close_v1(t)->>'status' IS DISTINCT FROM 'buy_open'
 THEN RAISE EXCEPTION 'open'; END IF;
 RESET ROLE;
 UPDATE public.tournaments SET registration_closed_at=now() WHERE id=t;
 SET LOCAL ROLE authenticated;
 result:=public.get_tour_revenue_buy_close_v1(t);
 IF result->>'status' IS DISTINCT FROM 'final' OR result#>>'{snapshot,tournamentId}' IS DISTINCT FROM t::text
 OR NOT (result @> '{"canExport":true,"snapshot":{"provisional":false,"rake":12,"serviceFee":5,"waitingSeatBuys":1,"collected":117}}')
 THEN RAISE EXCEPTION 'close %',result; END IF;
 PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
 BEGIN PERFORM public.get_tour_revenue_buy_close_v1(t); RAISE EXCEPTION 'cashier read';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'forbidden' THEN RAISE; END IF; END;
 RESET ROLE;
 UPDATE public.clubs SET owner_id=cashier WHERE id=b;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM public.get_tour_revenue_buy_close_v1(t); RAISE EXCEPTION 'other owner read';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'forbidden' THEN RAISE; END IF; END;
 RESET ROLE;
 BEGIN
   UPDATE floor_private.tour_revenue_buy_close_v1 SET snapshot='{}' WHERE tournament_id=t;
   RAISE EXCEPTION 'mutable statement';
 EXCEPTION WHEN SQLSTATE '55000' THEN
   IF SQLERRM <> 'tour_revenue_snapshot_immutable' THEN RAISE; END IF;
 END;
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES(invalid_tour,a,'TEST incomplete receipt',now(),100,'scheduled');
 INSERT INTO public.tournament_registrations(club_id,tournament_id,player_id,reference_code,buy_in,total_pay,
   committed_at,status,cashier_paid_at,price_snapshot)
 VALUES(a,invalid_tour,cashier,'TEST-FEE-MISSING',100,117,now(),'pending',now(),
   '{"buy_in":100,"rake":12,"platform_fee":0,"total_pay":117}');
 UPDATE public.tournaments SET registration_closed_at=now() WHERE id=invalid_tour;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 result:=public.get_tour_revenue_buy_close_v1(invalid_tour);
 IF result IS NULL OR NOT (result @> '{"status":"unavailable","canExport":false,"snapshot":{"unavailableBuys":1,"rake":null,"serviceFee":null,"collected":null}}')
 THEN RAISE EXCEPTION 'missing price treated as money %',result; END IF;
 IF public.get_tour_revenue_buy_close_v1(t)->>'status' IS DISTINCT FROM 'final'
 THEN RAISE EXCEPTION 'unrelated invalid receipt changed closed statement'; END IF;
 RESET ROLE;
 UPDATE public.tournaments SET registration_closed_at=now()+interval '1 minute' WHERE id=t;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 IF public.get_tour_revenue_buy_close_v1(t) IS DISTINCT FROM '{"status":"closure_changed","canExport":false}'::jsonb
 THEN RAISE EXCEPTION 'old closure'; END IF;
 RESET ROLE;
 UPDATE public.tournaments SET registration_closed_at=NULL WHERE id=t;
 SET LOCAL ROLE authenticated;
 IF public.get_tour_revenue_buy_close_v1(t) IS DISTINCT FROM '{"status":"buy_open","canExport":false}'::jsonb
 THEN RAISE EXCEPTION 'reopened'; END IF;
END $$;
SELECT 'PASS mapped bot tour, terminal, open, paid waiting, immutable event fees, incomplete price, denied cashier and foreign owner, closure drift and reopening';

\i supabase/migrations/20270129000102_assistant_bot_fees.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001';
 t uuid:=gen_random_uuid();
 d date:=current_date-8; lo timestamptz; link uuid; reg uuid:=gen_random_uuid(); ref uuid:=gen_random_uuid();
 other_reg uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); snap jsonb; result jsonb;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status) VALUES(t,a,'TEST BOT',lo,100,'scheduled');
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a;
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,
  committed_at,status,cashier_paid_at,price_snapshot,source_entry_id)
 VALUES(reg,a,t,u,'TEST-BOT-FEE',100,118,lo,'pending',lo+interval '1 hour',
 '{"buy_in":100,"rake":12,"service_fee":5,"platform_fee":1,"total_pay":118}',gen_random_uuid());
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 VALUES(link,t,101,'{}',lo+interval '2 hours',reg,lo);
 INSERT INTO public.bank_transactions(id,club_id) VALUES(reg,a);
 INSERT INTO public.cashier_buyin_movements(id,club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,
 amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(m,a,t,reg,reg,'in','bank','buyin',120,118,u,'bot-fee-in',lo+interval '1 hour');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 RESET ROLE;
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,
  committed_at,status,cashier_paid_at,price_snapshot)
 VALUES(other_reg,a,t,'91000000-0000-4000-8000-000000000002','TEST-OTHER-FEE',100,150,lo,'pending',lo+interval '1 hour',
 '{"buy_in":100,"rake":40,"service_fee":10,"platform_fee":0,"total_pay":150}');
 INSERT INTO public.bank_transactions(id,club_id) VALUES(other_reg,a);
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,
 amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,t,other_reg,other_reg,'in','bank','buyin',150,150,u,'other-fee-in',lo+interval '1 hour');
 UPDATE public.tournaments SET registration_closed_at=lo+interval '2 hours' WHERE id=t;
 SET LOCAL ROLE authenticated;
 snap:=public.assistant_owner_support(a,d);
 IF jsonb_array_length(snap#>'{registrations,paid}') IS DISTINCT FROM 2
 OR NOT (public.get_tour_revenue_buy_close_v1(t) @> '{"snapshot":{"rake":52,"serviceFee":15,"collected":268}}')
 THEN RAISE EXCEPTION 'expected both channels at close'; END IF;
 result:=public.assistant_bot_fees(a,d,1,t);
 IF result IS NULL OR NOT (result @> '{"rake":12,"serviceFee":5}')
 OR result->'orders' IS DISTINCT FROM jsonb_build_array(jsonb_build_object('id',reg,'state','verified','movements',jsonb_build_array(m)))
 THEN RAISE EXCEPTION 'wrong fees %',result; END IF;
 BEGIN PERFORM public.assistant_bot_fees(a,d,1,gen_random_uuid()); RAISE EXCEPTION 'foreign tour';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN PERFORM public.assistant_bot_fees(a,d,2,t); RAISE EXCEPTION 'unknown revision';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_bot_fees(a,d,1,t); RAISE EXCEPTION 'foreign owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 INSERT INTO public.cashier_refund_requests(id,club_id,tournament_id,registration_id,amount,reason,requested_by)
 VALUES(ref,a,t,reg,118,'TEST refund',u);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 result:=public.assistant_bot_fees(a,d,1,t);
 IF NOT (result @> '{"rake":null,"serviceFee":null,"orders":[{"state":"review"}]}') THEN RAISE EXCEPTION 'pending refund'; END IF;
 RESET ROLE;
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,refund_id,direction,method,purpose,
 amount,applied_amount,actor_id,idempotency_key)
 VALUES(a,t,reg,ref,'out','bank','refund',118,118,u,'bot-fee-out');
 UPDATE public.cashier_refund_requests SET status='paid',paid_at=now(),paid_by=u WHERE id=ref;
 UPDATE public.tournament_registrations SET status='cancelled' WHERE id=reg;
 SET LOCAL ROLE authenticated;
 result:=public.assistant_bot_fees(a,d,1,t);
 IF NOT (result @> '{"rake":null,"serviceFee":null,"orders":[{"state":"refunded"}]}')
 OR jsonb_array_length(result#>'{orders,0,movements}')<>2 OR public.assistant_owner_support(a,d) IS DISTINCT FROM snap
 THEN RAISE EXCEPTION 'refunded %',result; END IF;
 IF NOT (public.get_tour_revenue_buy_close_v1(t) @> '{"snapshot":{"rake":52,"serviceFee":15,"collected":268}}')
 THEN RAISE EXCEPTION 'refund rewrote event close'; END IF;
END $$;
SELECT 'PASS mixed channels, frozen close vs live bot-only fees, applied amount, platform exclusion, permission, revision and refund lifecycle';
