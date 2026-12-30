-- Only after the two-club archived owner fixture and the current day's delivery.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002'; d date; hi timestamptz; snap jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT (r.queued_at AT TIME ZONE s.timezone)::date INTO STRICT d FROM public.assistant_replies r
 JOIN public.club_settings s ON s.club_id=r.club_id WHERE r.club_id=a AND r.event_key='422:1';
 SELECT ((d+1)+time '06:00') AT TIME ZONE timezone INTO STRICT hi FROM public.club_settings WHERE club_id=a;
 -- Historical TEST receipts only. Real creation and re-entry run separately in archived-floor.
 DECLARE
   tour uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); manual uuid:=gen_random_uuid();
   owner_a uuid:='91000000-0000-4000-8000-000000000001';
   link uuid:=gen_random_uuid(); till uuid:=gen_random_uuid(); first_entry uuid:=gen_random_uuid();
   reg uuid; stamp timestamptz; price jsonb; closed jsonb; final_report jsonb;
 BEGIN
   INSERT INTO auth.users(id) VALUES(guest),(manual);
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
     VALUES(tour,a,'TEST prior fee receipts',hi-interval '5 hours',100000,'playing');
   INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
     VALUES(link,a,guest,721,967,hi-interval '9 hours',hi-interval '8 hours',hi-interval '1 hour');
   INSERT INTO public.cashier_till_shifts(id,club_id,opening_cash,opened_by,opened_at,closed_by,
     closed_at,counted_cash,expected_cash,variance_cash)
     VALUES(till,a,0,owner_a,hi-interval '8 hours',owner_a,hi-interval '1 hour',351000,351000,0);
   FOR n IN 1..3 LOOP
     reg:=gen_random_uuid();
     stamp:=hi-(7-n)*interval '1 hour';
     price:='{"buy_in":100000,"rake":12000,"service_fee":5000,"platform_fee":0,"total_pay":117000}';
     IF n=2 THEN price:=price||jsonb_build_object('reentry',true,'source_entry_id',first_entry); END IF;
     INSERT INTO public.tournament_registrations(id,tournament_id,club_id,player_id,buy_in,total_pay,
       reference_code,status,created_at,committed_at,confirmed_at,cashier_paid_at,price_snapshot,source_entry_id)
     VALUES(reg,tour,a,CASE WHEN n=3 THEN manual ELSE guest END,100000,117000,
       'TESTFEE'||n,'confirmed',stamp,stamp,stamp+interval '2 minutes',stamp+interval '2 minutes',
       price,CASE WHEN n=2 THEN first_entry END);
     IF n=1 THEN
       INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,status,registration_id)
         VALUES(first_entry,tour,guest,1,'busted',reg);
     END IF;
     IF n<>3 THEN
       INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,
         expires_at,registration_id,confirmed_at)
       VALUES(link,tour,n,jsonb_build_object('price',price),stamp+interval '3 minutes',reg,stamp+interval '1 second');
     END IF;
     INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
       direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
     VALUES(a,tour,reg,till,'in','cash','buyin',117000,117000,owner_a,'TESTFEE'||n,stamp+interval '2 minutes');
   END LOOP;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
   IF public.get_tour_revenue_buy_close_v1(tour)->>'status' IS DISTINCT FROM 'buy_open'
   THEN RAISE EXCEPTION 'unexpected close before owner action'; END IF;
   closed:=public.close_tournament_buy_v1(tour);
   final_report:=public.get_tour_revenue_buy_close_v1(tour);
   IF closed->>'status' IS DISTINCT FROM 'closed'
     OR final_report->>'registrationClosedAt' IS DISTINCT FROM closed->>'registrationClosedAt'
     OR (final_report @> '{"status":"final","canExport":true,"snapshot":{"paidBuys":3,"uniquePlayers":2,
       "rake":36000,"serviceFee":15000,"collected":351000,"unavailableBuys":0,"provisional":false}}') IS NOT TRUE
   THEN RAISE EXCEPTION 'all-channel fee snapshot mismatch'; END IF;
   IF public.close_tournament_buy_v1(tour) IS DISTINCT FROM (closed||'{"status":"already_closed"}'::jsonb)
     OR public.get_tour_revenue_buy_close_v1(tour) IS DISTINCT FROM final_report
   THEN RAISE EXCEPTION 'closure replay changed snapshot'; END IF;
   RESET ROLE;
 END;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:71',a,951,'vi','[]',true,'accepted',71,hi-interval '1 minute',hi),
       ('423:72',b,951,'vi','[]',true,'accepted',72,hi-interval '2 minutes',hi-interval '1 minute');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 snap:=public.assistant_owner_support(a,d);
 IF snap->'supportAccepted' IS DISTINCT FROM '["422:1"]'::jsonb OR snap ? 'telegramServed'
 -- The quality fixture's three replies finish the following day.
 OR snap#>'{activity,unconfirmed}' IS DISTINCT FROM '["422:71","731:1","731:2","731:3"]'::jsonb
 THEN RAISE EXCEPTION 'wrong prior support cohort'; END IF;
 RESET ROLE;
END $$;
SELECT business_day FROM public.assistant_owner_support_days
 WHERE club_id='92000000-0000-4000-8000-000000000001' AND report->'supportAccepted'='["422:1"]'::jsonb;
COMMIT;
