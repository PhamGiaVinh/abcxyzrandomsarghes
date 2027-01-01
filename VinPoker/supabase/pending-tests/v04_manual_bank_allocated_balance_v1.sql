-- Disposable integrated TEST after the manual bank RPC and replay on both paths.
-- Use a fully allocated pending registration and a separate legacy partial receipt.
BEGIN READ ONLY;
DO $test$
DECLARE
  writer regprocedure := 'floor_private.record_cashier_manual_bank_v1(jsonb)'::regprocedure;
BEGIN
  IF md5(replace(pg_get_functiondef(writer), chr(13), ''))
       IS DISTINCT FROM '28353ab05316fbfea64f5df49fddc892' THEN
    RAISE EXCEPTION 'v04_manual_bank_unexpected_writer';
  END IF;

  IF NOT EXISTS (
    SELECT FROM floor_private.cashier_manual_bank_intents_v1 i
    JOIN private.v04_commits_v1 c ON c.registration_id = (i.payload->>'registration_id')::uuid
    JOIN public.tournament_registrations r ON r.id = c.registration_id AND r.club_id = i.club_id
    WHERE i.payload->>'operation' = 'record' AND i.status = 'rejected'
      AND i.result->>'error' = 'amount_exceeds_remaining' AND i.result->>'remaining' = '0'
      AND r.status = 'pending' AND private.v04_registration_paid_v1(r.id) = r.total_pay
      AND NOT EXISTS (SELECT FROM floor_private.cashier_manual_bank_receipts_v1 b
                      WHERE b.registration_id = r.id)
      AND NOT EXISTS (SELECT FROM public.cashier_buyin_movements m
                      WHERE m.registration_id = r.id AND m.direction = 'in')
  ) THEN
    RAISE EXCEPTION 'v04_manual_bank_missing_paid_rejection';
  END IF;

  IF NOT EXISTS (
    SELECT FROM floor_private.cashier_manual_bank_intents_v1 i
    JOIN floor_private.cashier_manual_bank_receipts_v1 b
      ON b.actor_id = i.actor_id AND b.request_id = i.request_id AND b.club_id = i.club_id
    JOIN public.tournament_registrations r ON r.id = b.registration_id AND r.club_id = b.club_id
    WHERE i.status = 'recorded' AND i.payload->>'operation' = 'record'
      AND r.status = 'pending' AND b.amount > 0 AND b.amount < r.total_pay
      AND private.v04_registration_paid_v1(r.id) = b.amount
      AND NOT EXISTS (SELECT FROM private.v04_commits_v1 c WHERE c.registration_id = r.id)
      AND 1 = (SELECT count(*) FROM public.cashier_buyin_movements m
               WHERE m.manual_bank_receipt_id = b.id AND m.registration_id = r.id
                 AND m.method = 'bank' AND m.direction = 'in' AND m.applied_amount = b.amount)
  ) THEN
    RAISE EXCEPTION 'v04_manual_bank_missing_legacy_partial';
  END IF;
END $test$;
ROLLBACK;
