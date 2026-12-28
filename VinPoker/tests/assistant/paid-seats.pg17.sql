CREATE TABLE public.table_sessions (
  id uuid PRIMARY KEY, game_table_id uuid REFERENCES public.game_tables,
  tournament_id uuid REFERENCES public.tournaments, club_id uuid REFERENCES public.clubs,
  closed_at timestamptz
);
ALTER TABLE public.tournament_tables ADD COLUMN game_table_id uuid REFERENCES public.game_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions;
ALTER TABLE public.tournament_seats ADD COLUMN tournament_table_id uuid REFERENCES public.tournament_tables,
  ADD COLUMN table_session_id uuid REFERENCES public.table_sessions, ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.seat_assignment_history ADD COLUMN created_at timestamptz DEFAULT now();
\i supabase/migrations/20270129000019_assistant_registration_status.sql
\i supabase/migrations/20270129000103_assistant_collection_evidence.sql
\i supabase/migrations/20270129000104_cashier_registration_evidence.sql
\i supabase/migrations/20270129000105_assistant_paid_seats.sql
\i supabase/migrations/20270129000112_assistant_busted_seat_digest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; actor uuid:='91000000-0000-4000-8000-000000000001';
 t uuid; rid uuid; lo timestamptz; link uuid; n integer; desk uuid:=gen_random_uuid();
 logical uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); entry uuid:=gen_random_uuid(); seat uuid:=gen_random_uuid();
BEGIN
 SELECT (report->>'start')::timestamptz INTO STRICT lo FROM public.assistant_owner_support_days WHERE club_id=a AND revision=3;
 SELECT id INTO STRICT link FROM public.assistant_links WHERE club_id=a;
 FOR n IN 1..6 LOOP
   t:=gen_random_uuid(); rid:=gen_random_uuid();
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
   VALUES(t,a,'SEAT TEST '||n,lo,100,CASE WHEN n=5 THEN 'cancelled' ELSE 'scheduled' END);
   INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,reference_code,buy_in,total_pay,committed_at,status)
   VALUES(rid,a,t,actor,'SEAT-TEST-'||n,100,100,lo,CASE WHEN n IN (1,3) THEN 'confirmed' WHEN n=4 THEN 'cancelled' ELSE 'pending' END);
   INSERT INTO public.bank_transactions(id,club_id) VALUES(rid,a);
   INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,bank_transaction_id,direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,created_at)
   VALUES(a,t,rid,rid,'in','bank','buyin',100,100,actor,'seat-test-'||n,lo+CASE WHEN n=6 THEN interval '24 hours' ELSE interval '1 hour' END);
   IF n IN (1,2,6) THEN
     INSERT INTO public.assistant_registration_quotes(binding,tournament_id,request_id,terms,expires_at,registration_id,confirmed_at)
     VALUES(link,t,70000+n,'{}',lo+interval '1 hour',rid,lo);
   END IF;
   IF n=4 THEN
     INSERT INTO public.cashier_refund_requests(club_id,tournament_id,registration_id,amount,status,reason,requested_by,paid_at)
     VALUES(a,t,rid,100,'paid','TEST refund',actor,now());
   END IF;
   IF n<>1 THEN CONTINUE; END IF;
   INSERT INTO public.game_tables(id,club_id,table_number) VALUES(desk,a,7);
   INSERT INTO public.table_sessions VALUES(sess,desk,t,a,NULL);
   INSERT INTO public.tournament_tables(id,tournament_id,table_id,game_table_id,table_session_id,table_number)
   VALUES(logical,t,desk,desk,sess,7);
   INSERT INTO public.tournament_entries(id,tournament_id,player_id,entry_no,source,status,seat_id,seat_number,registration_id)
   VALUES(entry,t,actor,1,'online','seated',seat,4,rid);
   INSERT INTO public.tournament_seats(id,tournament_id,player_id,entry_id,table_id,seat_number,tournament_table_id,table_session_id)
   VALUES(seat,t,actor,entry,desk,4,logical,sess);
   INSERT INTO public.seat_draw_receipts(tournament_id,entry_id,player_id,display_name,table_id,table_number,seat_id,seat_number,receipt_code,qr_payload,draw_type)
   VALUES(t,entry,actor,'TEST',desk,7,seat,4,'TEST-SEAT','{}','manual');
   INSERT INTO public.seat_assignment_history(tournament_id,entry_id,player_id,to_table_id,to_table_number,to_seat_number,reason,draw_type,actor_user_id,metadata)
   VALUES(t,entry,actor,desk,7,4,'move','manual',actor,jsonb_build_object('to_tournament_table_id',logical,
     'destination_session_id',sess,'chip_count_at_move',30000,'receipt_code','TEST-SEAT'));
 END LOOP;
END $$;
