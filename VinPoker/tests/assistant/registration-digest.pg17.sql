\i tests/assistant/owner-http.pg17.sql
\i supabase/migrations/20270115000003_cashier_tour_money_v1.sql
\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
\i supabase/pending-migrations/20270129000024_assistant_registration_digest.sql
\i supabase/pending-migrations/20270129000101_assistant_tour_sources.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; u uuid:='91000000-0000-4000-8000-000000000001';
 t uuid:='93000000-0000-4000-8000-000000000001'; d date:=current_date-10;
 lo timestamptz; first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); link uuid; summary jsonb; movement uuid;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a;
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,committed_at,status,source_entry_id)
 VALUES(first_id,a,t,u,'TEST1',100,100,lo,'cancelled',NULL),
 (second_id,a,t,u,'TEST2',100,100,lo+interval '1 hour','pending',gen_random_uuid()),
 (gen_random_uuid(),a,t,u,'TEST3',100,100,lo+interval '1 day','cancelled',NULL);
 INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
 VALUES(link,t,99,'{}',lo+interval '2 hours',second_id,lo+interval '1 hour');
 INSERT INTO public.bank_transactions(id,club_id) VALUES(first_id,a),(second_id,a);
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
 VALUES(a,t,second_id,second_id,'in','bank','buyin',120,100,u,'digest1',lo+interval '3 hours'),
 (a,t,first_id,first_id,'in','bank','buyin',100,100,u,'digest2',lo+interval '1 day');
 SELECT id INTO STRICT movement FROM public.cashier_buyin_movements WHERE club_id=a AND registration_id=second_id;
 SET LOCAL ROLE authenticated;
 summary:=public.assistant_owner_support(a,d)->'registrations';
 IF summary->'created' IS DISTINCT FROM jsonb_build_array(first_id,second_id)
 OR summary->'players' IS DISTINCT FROM jsonb_build_array(first_id)
 OR summary->'bot' IS DISTINCT FROM jsonb_build_array(second_id)
 OR summary->'botTours' IS DISTINCT FROM jsonb_build_object(second_id::text,t)
 OR summary->'paid' IS DISTINCT FROM jsonb_build_array(second_id)
 OR summary->'reentries' IS DISTINCT FROM jsonb_build_array(second_id)
 OR summary->'movements' IS DISTINCT FROM jsonb_build_array(movement)
 THEN RAISE EXCEPTION 'registration attribution'; END IF;
END $$;
SELECT 'PASS two registrations, one player, one bot reentry, settled and late receipts';

-- A payment made at cutoff belongs to the next cash window, but the
-- registration itself must not be counted as a new order on that day.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 d date:=current_date-10; prior jsonb; following jsonb; receipt uuid; next_order uuid;
BEGIN
 SELECT id INTO STRICT next_order FROM public.tournament_registrations
 WHERE club_id=a AND reference_code='TEST3';
 SELECT m.id INTO STRICT receipt FROM public.cashier_buyin_movements m
 JOIN public.tournament_registrations r ON r.id=m.registration_id AND r.club_id=m.club_id
 WHERE m.club_id=a AND r.reference_code='TEST1' AND m.applied_amount=100
 AND m.direction='in' AND m.purpose='buyin';
 SET LOCAL ROLE authenticated;
 prior:=public.assistant_owner_support(a,d);
 following:=public.assistant_owner_support(a,d+1);
 IF following#>'{registrations,created}' IS DISTINCT FROM jsonb_build_array(next_order)
 OR following#>'{registrations,paid}' IS DISTINCT FROM '[]'::jsonb
 OR following#>'{registrations,movements}' IS DISTINCT FROM '[]'::jsonb
 OR (prior#>'{registrations,movements}') ? receipt::text
 OR public.assistant_owner_support(a,d) IS DISTINCT FROM prior
 THEN RAISE EXCEPTION 'late receipt crossed registration cohorts'; END IF;
 RESET ROLE;
 IF NOT EXISTS (SELECT FROM public.cashier_buyin_movements WHERE id=receipt AND club_id=a
   AND created_at=(prior->>'endExclusive')::timestamptz
   AND created_at=(following->>'start')::timestamptz
   AND created_at<(following->>'endExclusive')::timestamptz)
 THEN RAISE EXCEPTION 'cash receipt missing at boundary'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS next cash window includes the receipt, neither registration cohort reassigns it';
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000028_assistant_booking_digest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-11;
 lo timestamptz; link uuid; summary jsonb; movement uuid; room uuid:=gen_random_uuid(); ride uuid:=gen_random_uuid();
 failed uuid:=gen_random_uuid(); j uuid:=gen_random_uuid(); payload jsonb;
BEGIN
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=a;
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a;
 payload:=jsonb_build_object('checked_at',lo,'orders',jsonb_build_array(
 jsonb_build_object('id',room,'kind','room','status','CONFIRMED','slots','[{},{}]'::jsonb),
 jsonb_build_object('id',ride,'kind','ride','status','CONFIRMED','slots','[{}]'::jsonb),
 jsonb_build_object('id',failed,'kind','ride','status','NEEDS_REVIEW','slots','[{}]'::jsonb)));
 INSERT INTO public.assistant_journeys(id,binding,request_id,slots,quote,expires_at,result)
 VALUES(j,link,1,'{}','{}',lo,payload),
 (gen_random_uuid(),link,2,'{}','{}',lo,payload||jsonb_build_object('checked_at',lo+interval '1 day')),
 (gen_random_uuid(),link,3,'{}','{}',lo,'{"status":"EXPIRED"}');
 SET LOCAL ROLE authenticated;
 summary:=public.assistant_owner_support(a,d)->'bookings';
 IF summary IS DISTINCT FROM jsonb_build_object('rooms',jsonb_build_object(room::text,2),
 'rides',jsonb_build_array(ride),'review',jsonb_build_array(failed),
 'journeys',jsonb_build_object(room::text,j,ride::text,j,failed::text,j))
 THEN RAISE EXCEPTION 'booking attribution'; END IF;
 IF public.assistant_owner_support(a,d+1) ? 'bookings' THEN RAISE EXCEPTION 'rewrote prior snapshot'; END IF;
END $$;
SELECT 'PASS room nights, ride, review, source mapping, cutoff and historical revision';
\i tests/assistant/corrections.pg17.sql
