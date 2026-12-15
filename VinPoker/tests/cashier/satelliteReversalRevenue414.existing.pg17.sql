-- Read-only regression against an existing isolated TEST journey. The caller
-- supplies test.satellite_reversal_target_id: one active ticket redemption and
-- two cancelled redemptions with canonical, conserved reversal documents.
BEGIN READ ONLY;
DO $test$
DECLARE
  target uuid := current_setting('test.satellite_reversal_target_id')::uuid;
  club uuid;
  report jsonb;
  reversed_count integer;
BEGIN
  SELECT club_id INTO STRICT club FROM public.tournaments WHERE id = target;
  SELECT count(*) INTO reversed_count
  FROM public.satellite_redemption_reversals reversal
  JOIN public.satellite_ticket_value_transfers transfer
    ON transfer.id = reversal.original_transfer_id
    AND transfer.ticket_id = reversal.ticket_id
    AND transfer.registration_id = reversal.registration_id
    AND transfer.club_id = reversal.club_id
    AND transfer.target_tournament_id = reversal.target_tournament_id
    AND transfer.source_tournament_id = reversal.source_tournament_id
    AND transfer.target_credit_vnd = reversal.target_debit_vnd
    AND transfer.source_debit_vnd = reversal.source_credit_vnd
  JOIN public.tournament_registrations registration
    ON registration.id = reversal.registration_id
    AND registration.tournament_id = reversal.target_tournament_id
    AND registration.club_id = reversal.club_id
    AND registration.total_pay = transfer.target_credit_vnd
    AND registration.price_snapshot->>'tender' = 'satellite_ticket'
    AND registration.price_snapshot->>'ticket_id' = reversal.ticket_id::text
  WHERE reversal.target_tournament_id = target
    AND reversal.club_id = club AND registration.status = 'cancelled';
  IF reversed_count <> 2 OR
    (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id = target) <> 3 OR
    (SELECT count(*) FROM public.tournament_registrations WHERE tournament_id = target AND status = 'confirmed') <> 1
  THEN
    RAISE EXCEPTION 'satellite414_existing_fixture_precondition_failed';
  END IF;

  SELECT item INTO STRICT report
  FROM jsonb_array_elements(floor_private.tour_revenue_live_source_v1(club)->'tours') item
  WHERE item->>'tournamentId' = target::text;
  IF (report->>'unavailableBuys')::integer IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'satellite414_canonical_reversals_must_not_make_receipt_prices_unavailable: %', report;
  END IF;
  IF (report->>'paidBuys')::integer IS DISTINCT FROM 1 OR
    (report->>'refundedBuys')::integer IS DISTINCT FROM 0 OR
    (report->>'rake')::bigint IS DISTINCT FROM 0 OR
    (report->>'serviceFee')::bigint IS DISTINCT FROM 0 OR
    (report->>'collected')::bigint IS DISTINCT FROM 100000
  THEN
    RAISE EXCEPTION 'satellite414_reversed_ticket_is_neither_cash_refund_nor_active_buy: %', report;
  END IF;
END $test$;
ROLLBACK;
