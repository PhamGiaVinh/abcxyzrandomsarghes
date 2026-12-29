-- Isolated PostgreSQL TEST fixtures only. Each inserted negative receipt is
-- rolled back in its own exception subtransaction; the outer transaction also
-- rolls back. No trigger, grant, price or existing document is changed.
BEGIN;
SET LOCAL request.jwt.claim.role = 'service_role';
DO $test$
DECLARE
  target uuid := current_setting('test.satellite_reversal_target_id')::uuid;
  club uuid;
  owner_id uuid;
  template public.tournament_registrations%ROWTYPE;
  fixture_id uuid;
  ticket_key text;
  report jsonb;
BEGIN
  IF current_database() !~ '^vinpoker_v11_test_n[0-9]+$'
     OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
     OR (SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname=current_database())
        IS DISTINCT FROM 'private-v11-load-' || split_part(current_database(), '_', 4) ||
          '-bf527edd857a01506ea2f657060e3592f054ae523970502ad527dacb678d9df9'
     OR (SELECT count(*) FROM public.satellite_redemption_reversals) <> 2 THEN
    RAISE EXCEPTION 'finance_pair_requires_isolated_reversal_fixture';
  END IF;
  IF target IS DISTINCT FROM (SELECT DISTINCT target_tournament_id FROM public.satellite_redemption_reversals) THEN
    RAISE EXCEPTION 'finance_pair_requires_reversal_target';
  END IF;
  SELECT t.club_id, c.owner_id INTO STRICT club, owner_id
  FROM public.tournaments t JOIN public.clubs c ON c.id = t.club_id
  WHERE t.id = target;
  SELECT registration.* INTO STRICT template
  FROM public.tournament_registrations registration
  JOIN public.satellite_redemption_reversals reversal ON reversal.registration_id = registration.id
  WHERE registration.tournament_id = target LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.tournament_entries WHERE tournament_id = target AND player_id = owner_id) THEN
    RAISE EXCEPTION 'satellite414_negative_fixture_owner_already_entered';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);

  -- A real ticket ID alone is insufficient. Malformed input must also remain
  -- unavailable rather than throwing an unsafe UUID cast or becoming revenue.
  FOREACH ticket_key IN ARRAY ARRAY[template.price_snapshot->>'ticket_id', 'not-a-uuid'] LOOP
    BEGIN
      fixture_id := gen_random_uuid();
      INSERT INTO public.tournament_registrations(
        id, tournament_id, player_id, club_id, buy_in, platform_fixed_fee,
        total_pay, reference_code, status, price_snapshot, cashier_paid_at)
      VALUES(fixture_id, target, owner_id, club, template.buy_in, 0,
        template.total_pay, 'SATV-' || upper(left(replace(fixture_id::text, '-', ''), 12)),
        'cancelled', template.price_snapshot || jsonb_build_object('ticket_id', ticket_key),
        clock_timestamp());

      SELECT item INTO STRICT report
      FROM jsonb_array_elements(floor_private.tour_revenue_live_source_v1(club)->'tours') item
      WHERE item->>'tournamentId' = target::text;
      IF (report->>'unavailableBuys')::integer IS DISTINCT FROM 1 OR
        report->'rake' IS DISTINCT FROM 'null'::jsonb OR
        report->'collected' IS DISTINCT FROM 'null'::jsonb THEN
        RAISE EXCEPTION 'satellite414_missing_proof_must_remain_unavailable: %', report;
      END IF;
      BEGIN
        PERFORM public.get_club_finance_summary(p_club_id => club,
          p_from => '2026-12-01T00:00:00+07:00'::timestamptz,
          p_to => '2026-12-31T23:59:59.999999+07:00'::timestamptz);
        RAISE EXCEPTION 'satellite414_missing_proof_must_block_finance';
      EXCEPTION WHEN SQLSTATE '22023' THEN
        IF SQLERRM <> 'finance_report_receipt_price_unavailable' THEN RAISE; END IF;
      END;
      RAISE EXCEPTION 'satellite414_rollback_negative_fixture' USING ERRCODE = 'P0414';
    EXCEPTION WHEN SQLSTATE 'P0414' THEN
      NULL;
    END;
  END LOOP;
END $test$;
ROLLBACK;
