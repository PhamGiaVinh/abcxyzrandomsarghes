DO $$
BEGIN
 INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,shift_id,direction,method,purpose,
  amount,applied_amount,actor_id,idempotency_key)
 SELECT r.club_id,r.tournament_id,r.id,m.shift_id,'in','cash','buyin',400000,400000,m.actor_id,'ticket-partial'
 FROM public.tournament_registrations r JOIN public.cashier_buyin_movements m ON m.club_id=r.club_id
 WHERE r.reference_code='VINREGWAIT0001' AND m.shift_id IS NOT NULL LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing shift'; END IF;
END $$;
