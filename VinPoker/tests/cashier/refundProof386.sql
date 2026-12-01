BEGIN;
SET LOCAL statement_timeout='30s';
DO $test$
DECLARE f jsonb:=current_setting('vinpoker.test.refund386_fixture')::jsonb;intent jsonb;reply jsonb;again jsonb;
 source jsonb;request jsonb;v_refund uuid;before_facts text;after_facts text;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_e08_refund386_%' THEN RAISE EXCEPTION 'refund386_isolated_test_only';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'cashier',true);
 source:=f->'sources'->0;
 intent:=jsonb_build_object('club_id',f->>'club','tournament_id',source->>'tour','registration_id',source->>'registration',
  'refund_id',source->'refundRequest'->>'refund_id','amount',100000,'cash_amount',0,'bank_amount',100000,
  'shift_id',NULL,'bank_reference','REFUND385-UI-PLAYED','evidence','Synthetic TEST played completed refund; no external transfer');
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_refund_requests t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t))::text) INTO before_facts;
 reply:=public.resolve_cashier_refund_v2((f->'refundActors'->>'cashier')::uuid,intent,'read');
 IF reply->>'status' IS DISTINCT FROM 'paid' OR reply->'intent' IS DISTINCT FROM intent
  OR reply->'proof'->>'refund_id' IS DISTINCT FROM intent->>'refund_id'
  OR reply->>'matches_intent' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'original_paid_refund_not_recovered: %',reply;END IF;
 again:=public.resolve_cashier_refund_v2((f->'refundActors'->>'cashier')::uuid,intent,'pay');
 IF again IS DISTINCT FROM reply THEN RAISE EXCEPTION 'paid_retry_changed_original_proof';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 again:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent,'read');
 IF again->>'status' IS DISTINCT FROM 'paid' OR again->'proof' IS DISTINCT FROM reply->'proof'
  OR again->>'matches_intent' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'other_authorized_cashier_proof_wrong';END IF;
 again:=public.resolve_cashier_refund_v2((f->'refundActors'->>'cashier')::uuid,intent,'pay');
 IF again->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'actor_binding_missing';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'floor',true);
 again:=public.resolve_cashier_refund_v2((f->'refundActors'->>'floor')::uuid,intent,'read');
 IF again->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'floor_read_cashier_proof';END IF;
 PERFORM set_config('request.jwt.claim.sub',f->'refundActors'->>'cashier',true);
 again:=public.resolve_cashier_refund_v2((f->'refundActors'->>'cashier')::uuid,intent||jsonb_build_object('tournament_id',f->>'flightB'),'read');
 IF again->>'error' IS DISTINCT FROM 'refund_context_changed' THEN RAISE EXCEPTION 'foreign_tournament_proof_returned';END IF;
 SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_buyin_movements t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.cashier_refund_requests t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_entries t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tournament_seats t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM floor_private.entry_arrivals_v1 t))::text) INTO after_facts;
 IF after_facts IS DISTINCT FROM before_facts THEN RAISE EXCEPTION 'paid_read_or_retry_changed_facts';END IF;
 -- A2 is a real paid/busted entry left unused by the previous UI runs.
 source:=f->'sources'->1;
 PERFORM set_config('request.jwt.claim.sub',f->>'owner',true);
 request:=public.cashier_request_refund_v1((source->>'registration')::uuid,'TEST fresh386 caller-bound refund proof');
 IF request->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'fresh_refund_fixture_failed: %',request;END IF;
 v_refund:=(request->>'refund_id')::uuid;
 reply:=public.cashier_floor_clear_refund_v1(v_refund);
 IF reply->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'fresh_floor_clear_failed';END IF;
 intent:=jsonb_build_object('club_id',f->>'club','tournament_id',source->>'tour','registration_id',source->>'registration',
  'refund_id',v_refund,'amount',100000,'cash_amount',40000,'bank_amount',60000,
  'shift_id',(SELECT id FROM public.cashier_till_shifts WHERE club_id=(f->>'club')::uuid AND closed_at IS NULL),
  'bank_reference','REFUND386-SPLIT','evidence','TEST caller-bound split proof');
 reply:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent,'read');
 IF reply->>'status' IS DISTINCT FROM 'not_paid' THEN RAISE EXCEPTION 'read_dispatched_a_payment';END IF;
 reply:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent||jsonb_build_object('shift_id',gen_random_uuid()),'pay');
 IF reply->>'error' IS DISTINCT FROM 'refund_shift_changed' THEN RAISE EXCEPTION 'wrong_cash_shift_accepted: %',reply;END IF;
 BEGIN
  -- Fault fixture only: an unexpected earlier outflow must not be hidden by
  -- a fresh payout. Both the fixture and assertions roll back independently.
  INSERT INTO public.cashier_buyin_movements(club_id,tournament_id,registration_id,refund_id,
   direction,method,purpose,amount,applied_amount,actor_id,idempotency_key,reason)
  VALUES((f->>'club')::uuid,(source->>'tour')::uuid,(source->>'registration')::uuid,v_refund,
   'out','bank','refund',2000,2000,(f->>'owner')::uuid,'TEST386-anomaly:'||v_refund,'TEST unexpected earlier outflow');
  reply:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent,'pay');
  IF reply->>'error' IS DISTINCT FROM 'refund_proof_unverified' THEN RAISE EXCEPTION 'anomalous_paid_proof_accepted: %',reply;END IF;
  IF (SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE refund_id=v_refund AND direction='out') IS DISTINCT FROM 2000::numeric
   OR (SELECT status FROM public.cashier_refund_requests WHERE id=v_refund) IS DISTINCT FROM 'floor_cleared'
  THEN RAISE EXCEPTION 'unverified_proof_left_new_payment';END IF;
  RAISE EXCEPTION USING ERRCODE='ZT386',MESSAGE='rollback anomaly fixture';
 EXCEPTION WHEN SQLSTATE 'ZT386' THEN NULL;END;
 reply:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent,'pay');
 IF reply->>'status' IS DISTINCT FROM 'paid' OR reply->>'matches_intent' IS DISTINCT FROM 'true'
  OR reply->'proof'->>'cash_amount' IS DISTINCT FROM '40000' OR reply->'proof'->>'bank_amount' IS DISTINCT FROM '60000'
 THEN RAISE EXCEPTION 'split_paid_proof_wrong: %',reply;END IF;
 again:=public.resolve_cashier_refund_v2((f->>'owner')::uuid,intent,'pay');
 IF again IS DISTINCT FROM reply THEN RAISE EXCEPTION 'split_retry_proof_changed';END IF;
 IF (SELECT sum(applied_amount) FROM public.cashier_buyin_movements WHERE refund_id=v_refund AND direction='out') IS DISTINCT FROM 100000::numeric
 THEN RAISE EXCEPTION 'split_retry_duplicated_outflow';END IF;
 RAISE NOTICE 'PASS caller-bound paid read/retry, other Cashier proof, actor/role/tenant, read-only not-paid and exact split/till proof';
END $test$;
ROLLBACK;
