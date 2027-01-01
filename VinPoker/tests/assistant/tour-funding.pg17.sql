-- Disposable loopback fixture only. The production reader never changes a guarantee.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date; tour uuid; result jsonb;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT business_day INTO STRICT d FROM public.assistant_owner_support_days
 WHERE club_id=a AND revision=1 AND report->'supportAccepted'='["422:1"]'::jsonb;
 SELECT tournament_id INTO STRICT tour FROM public.tournament_registrations WHERE club_id=a AND reference_code='TESTFEE2';
 IF has_function_privilege('anon','public.assistant_tour_funding(uuid,date,integer,uuid)','execute')
 OR has_function_privilege('service_role','public.assistant_tour_funding(uuid,date,integer,uuid)','execute')
 THEN RAISE EXCEPTION 'unexpected funding grant'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 SET LOCAL ROLE authenticated;
 result:=public.assistant_tour_funding(a,d,1,tour);
 IF (result @> '{"state":"verified","guarantee":null,"subsidy":null,"paidBuys":4,"uniquePlayers":3,
   "collected":468000,"playerFunded":400000,"rake":48000,"serviceFee":20000,"platformFee":0}') IS NOT TRUE
 THEN RAISE EXCEPTION 'missing guarantee or native funding mismatch %',result->>'state'; END IF;
 BEGIN
   PERFORM public.assistant_tour_funding(a,d,999,tour);
   RAISE EXCEPTION 'wrong revision';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN
   PERFORM public.assistant_tour_funding('92000000-0000-4000-8000-000000000002',d,1,tour);
   RAISE EXCEPTION 'wrong club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 UPDATE public.tournaments SET guarantee_amount=350000 WHERE club_id=a AND id=tour;
 IF (public.assistant_tour_funding(a,d,1,tour) @> '{"subsidy":0}') IS NOT TRUE THEN RAISE EXCEPTION 'negative subsidy'; END IF;
 UPDATE public.tournaments SET guarantee_amount=450000 WHERE club_id=a AND id=tour;
 result:=public.assistant_tour_funding(a,d,1,tour);
 IF (result @> '{"guarantee":450000,"subsidy":50000}') IS NOT TRUE OR jsonb_array_length(result->'receipts')<>5
   OR result-'asOf' IS DISTINCT FROM public.assistant_tour_funding(a,d,1,tour)-'asOf'
   OR EXISTS(SELECT FROM public.cashier_buyin_movements x WHERE x.club_id=a AND x.tournament_id=tour
      AND NOT (result->'receipts' @> jsonb_build_array(jsonb_build_object('id',x.registration_id,'movements',jsonb_build_array(x.id)))))
 THEN RAISE EXCEPTION 'funding mismatch'; END IF;
 IF result->>'refundedBuys' IS DISTINCT FROM '1'
   OR NOT EXISTS(SELECT FROM jsonb_array_elements(result->'receipts') x
     WHERE x->>'refunded'='true' AND jsonb_array_length(x->'movements')=3)
 THEN RAISE EXCEPTION 'split refund missing'; END IF;
 DECLARE invalid text; ref uuid; held jsonb;
 BEGIN
   SELECT f.id INTO STRICT ref FROM public.cashier_refund_requests f JOIN public.tournament_registrations r
     ON r.id=f.registration_id WHERE f.club_id=a AND f.tournament_id=tour AND r.reference_code='TESTFUNDREF';
   FOREACH invalid IN ARRAY ARRAY['missing','late','early','actor','pending'] LOOP
     BEGIN
       UPDATE public.cashier_refund_requests SET
         paid_at=CASE invalid WHEN 'missing' THEN NULL WHEN 'late' THEN clock_timestamp()+interval '1 day'
           WHEN 'early' THEN requested_at-interval '1 second' ELSE paid_at END,
         paid_by=CASE WHEN invalid='actor' THEN NULL ELSE paid_by END,
         status=CASE WHEN invalid='pending' THEN 'requested' ELSE status END WHERE id=ref;
       held:=public.assistant_tour_funding(a,d,1,tour);
       IF held->>'state' IS DISTINCT FROM 'review' OR held ?| ARRAY['subsidy','playerFunded','receipts','rake','collected']
       THEN RAISE EXCEPTION 'unproven refund % exposed a result',invalid; END IF;
       RAISE SQLSTATE 'Z0005';
     EXCEPTION WHEN SQLSTATE 'Z0005' THEN NULL; END;
   END LOOP;
 END;
 BEGIN
   INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,
     direction,method,purpose,amount,applied_amount,actor_id,idempotency_key)
   SELECT club_id,tournament_id,registration_id,shift_id,'in','cash','buyin',1,1,actor_id,'TEST extra receipt'
   FROM public.cashier_buyin_movements WHERE club_id=a AND tournament_id=tour AND idempotency_key='TESTFEE2';
   result:=public.assistant_tour_funding(a,d,1,tour);
   IF result->>'state' IS DISTINCT FROM 'review' OR result ?| ARRAY['subsidy','playerFunded','receipts']
   THEN RAISE EXCEPTION 'extra movement not held'; END IF;
   RAISE SQLSTATE 'Z0004';
 EXCEPTION WHEN SQLSTATE 'Z0004' THEN NULL; END;
END $$;
COMMIT;
