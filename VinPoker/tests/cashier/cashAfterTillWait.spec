# PostgreSQL 17 isolationtester on a disposable finance420 clone with V04 funding.
# Run once per fresh clone. Require "<waiting ...>" before revoke_access,
# then "cash: <... completed>", actor_not_allowed, two true results, no ERROR and verified.
setup
{
  DO $check$
  BEGIN
    IF current_database() <> 'vinpoker_v11_finance420_20261208un'
       OR current_setting('data_directory') NOT LIKE '/dev/shm/vp-z2-%/db'
       OR inet_server_addr() IS NOT NULL THEN
      RAISE EXCEPTION 'requires isolated local TEST clone';
    END IF;
  END $check$;
  CREATE TABLE public.test_cash_wait (
    club uuid PRIMARY KEY, actor uuid NOT NULL, registration uuid NOT NULL,
    request_id uuid NOT NULL DEFAULT gen_random_uuid()
  );
  REVOKE ALL ON public.test_cash_wait FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.test_cash_wait TO authenticated;
  DO $fixture$
  DECLARE
    c uuid := gen_random_uuid();
    users uuid[];
    tour uuid;
    reg uuid;
  BEGIN
    SELECT array_agg(id) INTO users FROM (
      SELECT u.id FROM auth.users u
      WHERE u.email_confirmed_at IS NOT NULL AND u.email ILIKE '%test%'
        AND public.has_role(u.id,'super_admin'::public.app_role) IS NOT TRUE
        AND NOT EXISTS (SELECT FROM public.club_cashiers cc WHERE cc.user_id=u.id)
        AND NOT EXISTS (SELECT FROM public.clubs cl WHERE cl.owner_id=u.id)
      ORDER BY u.id LIMIT 3
    ) actors;
    IF cardinality(users) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'need three TEST users'; END IF;
    INSERT INTO public.clubs(id,owner_id,name,region,status,bot_enabled)
      VALUES(c,users[1],'TEST cashier wait','TEST','approved',false);
    INSERT INTO public.club_cashiers(club_id,user_id) VALUES(c,users[2]);
    INSERT INTO public.cashier_tour_settings(club_id,enabled) VALUES(c,true);
    INSERT INTO public.centerpoint_tournament_ops_release(id,enabled,allowed_club_ids)
      VALUES(true,true,ARRAY[c]) ON CONFLICT(id) DO UPDATE SET enabled=true,
      allowed_club_ids=array_append(centerpoint_tournament_ops_release.allowed_club_ids,c);
    -- Existing pending registration path with intent-only enrollment disabled.
    INSERT INTO public.tournaments(club_id,name,buy_in,rake_amount,service_fee_amount,
      starting_stack,status,live_status,start_time)
      VALUES(c,'TEST cashier wait',500000,50000,10000,20000,'active','registering',
        clock_timestamp()+interval '10 minutes') RETURNING id INTO tour;
    PERFORM public.cashier_create_app_registration_v1(tour,users[3]);
    SELECT id INTO STRICT reg FROM public.tournament_registrations WHERE tournament_id=tour;
    PERFORM set_config('request.jwt.claim.sub',users[2]::text,true);
    PERFORM public.cashier_open_shift_v1(c,100000);
    IF NOT EXISTS (SELECT FROM public.cashier_till_shifts WHERE club_id=c AND closed_at IS NULL)
      THEN RAISE EXCEPTION 'no open shift'; END IF;
    INSERT INTO public.test_cash_wait(club,actor,registration) VALUES(c,users[2],reg);
  END $fixture$;
}

session "drawer"
step "hold" {
  BEGIN;
  SELECT 1 FROM public.cashier_till_shifts
    WHERE club_id=(SELECT club FROM public.test_cash_wait) AND closed_at IS NULL FOR UPDATE;
}
step "release_drawer" { COMMIT; }

session "cashier"
setup {
  DO $auth$ BEGIN
    PERFORM set_config('request.jwt.claim.sub',(SELECT actor::text FROM public.test_cash_wait),false);
  END $auth$;
  SET ROLE authenticated;
}
step "cash" {
  SELECT public.cashier_record_cash_buyin_v1(registration,100000,request_id)->>'error' AS denial
    FROM public.test_cash_wait;
}
step "retry" {
  SELECT public.cashier_record_cash_buyin_v1(registration,100000,request_id)->>'ok' AS accepted
    FROM public.test_cash_wait;
}

session "manager"
step "revoke_access" {
  DELETE FROM public.club_cashiers cc USING public.test_cash_wait f
    WHERE cc.club_id=f.club AND cc.user_id=f.actor;
}
step "restore_access" {
  DO $verify$ BEGIN
    IF EXISTS (SELECT FROM public.cashier_buyin_movements m JOIN public.test_cash_wait f
      ON m.registration_id=f.registration OR m.idempotency_key=('cash:'||f.request_id::text))
      THEN RAISE EXCEPTION 'revoked payment persisted'; END IF;
  END $verify$;
  INSERT INTO public.club_cashiers(club_id,user_id) SELECT club,actor FROM public.test_cash_wait;
}
step "verify" {
  SELECT 'verified' AS outcome FROM public.cashier_buyin_movements m
    JOIN public.test_cash_wait f ON m.registration_id=f.registration
    HAVING count(*)=1 AND bool_and(public.is_club_cashier(f.actor,f.club)
      AND m.actor_id=f.actor AND m.club_id=f.club AND m.direction='in' AND m.method='cash'
      AND m.idempotency_key=('cash:'||f.request_id::text) AND m.amount=100000 AND m.applied_amount=100000);
}

permutation "hold" "cash" "revoke_access" "release_drawer" "restore_access" "retry" "retry" "verify"
