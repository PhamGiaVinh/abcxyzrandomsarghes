-- Independent entry for the linked fixture actor. The original seat remains active.
DO $$
DECLARE l public.assistant_links; t uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO STRICT l FROM public.assistant_links WHERE bot=111 AND chat=81 AND revoked_at IS NULL;
 INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
 VALUES(t,l.club_id,'TEST WAIT',now(),1000000,'registering');
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,buy_in,total_pay,reference_code)
 VALUES(r,l.club_id,t,l.actor,1000000,1000000,'VINREGWAIT0001');
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,direction,method,purpose,
  amount,applied_amount,actor_id,idempotency_key)
 SELECT l.club_id,t,r,m.shift_id,'in','cash','buyin',400000,400000,m.actor_id,'ticket-partial'
 FROM public.cashier_buyin_movements m WHERE m.club_id=l.club_id AND m.shift_id IS NOT NULL LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing shift'; END IF;
END $$;
