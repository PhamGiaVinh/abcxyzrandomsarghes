-- Disposable PostgreSQL only. No changes survive this test.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
  actor uuid := gen_random_uuid();
  club uuid := gen_random_uuid();
  sat uuid := gen_random_uuid();
  ordinary uuid := gen_random_uuid();
  target uuid;
BEGIN
  INSERT INTO auth.users(id) VALUES (actor);
  INSERT INTO public.clubs(id,owner_id,name,region,status)
    VALUES (club,actor,'TEST stack','TEST','approved');
  INSERT INTO public.tournaments
    (id,club_id,name,start_time,buy_in,starting_stack,status,live_status,operations_mode)
  VALUES
    (sat,club,'TEST satellite',now()+interval '1 hour',150000,0,'registering','registering','satellite'),
    (ordinary,club,'TEST standard',now()+interval '1 hour',150000,0,'registering','registering','standard');
  BEGIN
    INSERT INTO public.tournament_registrations
      (club_id,tournament_id,player_id,buy_in,total_pay,reference_code,status)
    VALUES (club,sat,actor,150000,150000,'TEST-STACK-ZERO','pending');
    RAISE EXCEPTION 'satellite_accepted_zero_stack';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'satellite_starting_stack_required' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT FROM public.tournament_registrations WHERE tournament_id=sat)
     OR EXISTS (SELECT FROM public.cashier_buyin_movements WHERE tournament_id=sat) THEN
    RAISE EXCEPTION 'unexpected_source';
  END IF;
  UPDATE public.tournaments SET starting_stack=20000 WHERE id=sat;
  FOREACH target IN ARRAY ARRAY[sat,ordinary] LOOP
    INSERT INTO public.tournament_registrations
      (club_id,tournament_id,player_id,buy_in,total_pay,reference_code,status)
    VALUES (club,target,actor,150000,150000,left(target::text,12),'pending');
    IF NOT FOUND THEN RAISE EXCEPTION 'registration_missing'; END IF;
  END LOOP;
  BEGIN
    UPDATE public.tournaments SET starting_stack=0 WHERE id=sat;
    RAISE EXCEPTION 'satellite_rules_unlocked';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'satellite_source_rules_fixed_after_source' THEN RAISE; END IF;
  END;
END $test$;
ROLLBACK;
