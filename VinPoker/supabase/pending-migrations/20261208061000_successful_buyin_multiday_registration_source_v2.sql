-- CLI scaffold20261208035754; reserved pending slot061000 after catalog check.
-- Private source contract for the four Multi-day funding evaluators. Consumer
-- promotion is separate; this alone does not change any payout/read endpoint.
-- Legacy source rows stay identical. V04 uses immutable allocations, never
-- gross deposits or surplus. Preserve all financial history and release flags.
-- Recovery before consumer promotion: DROP this helper in a reviewed forward
-- migration. Once consumers/history use it, retain it and repair forward.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$
BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('private.multi_day_registration_funding_v2(uuid)') IS NOT NULL
 OR md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))
    IS DISTINCT FROM '39848a6c5466b391af322869bebeee05'
 OR to_regclass('private.v04_cash_return_splits_v1') IS NULL
 OR to_regclass('private.v04_bank_return_sources_v1') IS NULL
 OR to_regclass('private.v04_bank_return_completions_v1') IS NULL THEN
  RAISE EXCEPTION 'v04_multiday_registration_source_parent_drift'; END IF;
END $parent$;

CREATE FUNCTION private.multi_day_registration_funding_v2(p_registration_id uuid)
RETURNS TABLE(net_paid numeric,movement_rows jsonb)
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE r public.tournament_registrations%ROWTYPE;
 c private.v04_commits_v1%ROWTYPE; i private.v04_intents_v1%ROWTYPE;
 allocated bigint; refunded numeric; deposits jsonb; linked_rows jsonb;
BEGIN
 SELECT * INTO r FROM public.tournament_registrations WHERE id=p_registration_id;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'multi_day_payout_source_inconsistent' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM private.v04_commits_v1 WHERE registration_id=r.id;
 IF c.intent_id IS NULL AND r.price_snapshot->>'funding_protocol' IS DISTINCT FROM 'v04_allocations_v1' THEN
  -- Exact original evaluator projection, including its row order and keys.
  SELECT coalesce(sum(CASE WHEN m.direction='in' AND m.purpose='buyin'
   THEN m.applied_amount WHEN m.direction='out' AND m.purpose='refund'
   THEN -m.applied_amount ELSE 0 END),0) INTO net_paid
   FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'purpose',m.purpose,
   'direction',m.direction,'appliedVnd',m.applied_amount) ORDER BY m.id),'[]'::jsonb)
   INTO movement_rows FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id;
  RETURN NEXT; RETURN;
 END IF;
 SELECT * INTO i FROM private.v04_intents_v1 WHERE id=c.intent_id;
 IF c.intent_id IS NULL OR i.id IS NULL
 OR r.price_snapshot->>'funding_protocol' IS DISTINCT FROM 'v04_allocations_v1'
 OR i.status IS DISTINCT FROM 'committed'
 OR i.club_id IS DISTINCT FROM r.club_id
 OR i.tournament_id IS DISTINCT FROM r.tournament_id
 OR i.player_id IS DISTINCT FROM r.player_id
 OR c.total_pay IS DISTINCT FROM r.total_pay
 OR c.free_rake_awarded IS DISTINCT FROM r.used_free_rake
 OR EXISTS(SELECT 1 FROM private.v04_allocations_v1 a
  LEFT JOIN public.cashier_buyin_movements m ON m.id=a.movement_id
  WHERE a.intent_id=c.intent_id AND
   (m.id IS NULL OR m.v04_intent_id IS DISTINCT FROM c.intent_id
    OR m.club_id IS DISTINCT FROM r.club_id OR m.tournament_id IS DISTINCT FROM r.tournament_id
    OR m.purpose IS DISTINCT FROM 'buyin_deposit_v2' OR m.direction IS DISTINCT FROM 'in'
    OR m.registration_id IS NOT NULL OR m.refund_id IS NOT NULL
    OR a.amount+coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s
       WHERE s.source_movement_id=m.id),0)
     +coalesce((SELECT sum(s.amount) FROM private.v04_bank_return_sources_v1 s
       JOIN private.v04_bank_return_completions_v1 done ON done.request_id=s.request_id
       WHERE s.source_movement_id=m.id),0)>m.amount))
 OR EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
  WHERE m.registration_id=r.id AND
   (m.club_id IS DISTINCT FROM r.club_id OR m.tournament_id IS DISTINCT FROM r.tournament_id)) THEN
  RAISE EXCEPTION 'multi_day_v04_allocation_scope_mismatch' USING ERRCODE='23514'; END IF;
 -- Reuse canonical allocation conservation/mixed-history validation.
 allocated:=private.v04_registration_paid_v1(r.id);
 SELECT coalesce(sum(m.applied_amount),0) INTO refunded
  FROM public.cashier_buyin_movements m
  WHERE m.registration_id=r.id AND m.direction='out' AND m.purpose='refund';
 IF refunded>allocated THEN
  RAISE EXCEPTION 'multi_day_v04_refund_exceeds_allocation' USING ERRCODE='23514'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'purpose',m.purpose,
  'direction',m.direction,'appliedVnd',a.amount,'grossVnd',m.amount,
  'fundingProtocol','v04_allocations_v1','intentId',c.intent_id,
  'registrationId',c.registration_id,'commitTotalVnd',c.total_pay,
  'freeRakeAwarded',c.free_rake_awarded,'quoteHash',i.quote_hash,
  'bankTransactionId',m.bank_transaction_id,'method',m.method) ORDER BY m.id),'[]'::jsonb)
  INTO deposits FROM private.v04_allocations_v1 a
  JOIN public.cashier_buyin_movements m ON m.id=a.movement_id WHERE a.intent_id=c.intent_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'purpose',m.purpose,
  'direction',m.direction,'appliedVnd',m.applied_amount) ORDER BY m.id),'[]'::jsonb)
  INTO linked_rows FROM public.cashier_buyin_movements m WHERE m.registration_id=r.id;
 net_paid:=allocated::numeric-refunded;
 movement_rows:=deposits||linked_rows;
 RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION private.multi_day_registration_funding_v2(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION private.multi_day_registration_funding_v2(uuid) IS
 'Private versioned Multi-day allocated funding source; exact legacy row projection, immutable V04 deposit/commit/allocation identity, net refunds; consumer promotion pending.';
COMMIT;
