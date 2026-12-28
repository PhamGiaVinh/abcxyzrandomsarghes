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
