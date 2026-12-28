\i tests/assistant/owner-http.pg17.sql
\i supabase/migrations/20270115000003_cashier_tour_money_v1.sql
\i supabase/migrations/20270129000021_assistant_registration_quotes.sql
\i supabase/migrations/20270129000024_assistant_registration_digest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; u uuid:='91000000-0000-4000-8000-000000000001';
 t uuid:='93000000-0000-4000-8000-000000000001'; d date:=current_date-10;
 lo timestamptz; first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); link uuid; summary jsonb;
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
 SET LOCAL ROLE authenticated;
 summary:=public.assistant_owner_support(a,d)->'registrations';
 IF summary->'created' IS DISTINCT FROM jsonb_build_array(first_id,second_id)
 OR summary->'players' IS DISTINCT FROM jsonb_build_array(first_id)
 OR summary->'bot' IS DISTINCT FROM jsonb_build_array(second_id)
 OR summary->'paid' IS DISTINCT FROM jsonb_build_array(second_id)
 OR summary->'reentries' IS DISTINCT FROM jsonb_build_array(second_id)
 OR jsonb_array_length(summary->'movements') IS DISTINCT FROM 1
 THEN RAISE EXCEPTION 'registration attribution'; END IF;
END $$;
SELECT 'PASS two registrations, one player, one bot reentry, settled and late receipts';
