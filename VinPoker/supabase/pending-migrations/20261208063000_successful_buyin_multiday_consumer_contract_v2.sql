-- CLI scaffold20261208042905; pending063000 after source/catalog check.
-- Versioned V04 event source contract for the four actual evaluators and four
-- authorized funding wrappers. Preserve exact legacy outputs and authority.
-- No financial writes, history rewrite, new API grant or release flag change.
-- Unallocated deposits and unsettled V04 obligations remain held: finalization
-- freezes linked money writers, so these funds must not be silently orphaned.
-- Recovery: suspend new intake/config/finalization and repair forward; retain
-- the allocation contract while any V04-based configuration/history uses it.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $parent$
DECLARE item record; actual text;
BEGIN
 IF current_user<>'postgres' OR to_regprocedure('private.multi_day_v04_event_source_v1(uuid)') IS NOT NULL THEN
  RAISE EXCEPTION 'v04_multiday_consumer_parent_drift'; END IF;
 FOR item IN SELECT * FROM (VALUES
  ('private.multi_day_registration_funding_v2(uuid)','2f2e14f5c107984c094a9d1d92cf55d8'),
  ('public.multi_day_payout_preview_v1(uuid)','c9f4ef527e800314de5380224de84340'),
  ('public.multi_day_payout_configuration_preview_v1(uuid,jsonb)','af0ea592ac21fd16e4db8b0aaeebb1fc'),
  ('private.multi_day_payout_evaluate_v2(uuid,jsonb)','5cec1e40c3a458dd73671aae9aedc6bc'),
  ('private.multi_day_funding_evaluate_v1(uuid,jsonb)','55dfcd5f4e3d49924e5265218fab33a9'),
  ('private.multi_day_verified_funding_source_v1(uuid)','926dc0320897ac1a3141f9d008f68a2c'),
  ('private.multi_day_payment_funding_evaluate_v1(uuid,jsonb)','417c36fff9d826957b401582b9ed2a4c'),
  ('private.multi_day_payment_verified_funding_v1(uuid)','d0f92015d730a7946781f37866f2d0f7'),
  ('private.multi_day_live_prize_source_v1(uuid,jsonb)','dba110e7a1086885ad6b880e98cfda3d')
 ) p(signature,hash) LOOP
  SELECT md5(replace(pg_get_functiondef(oid),chr(13),'')) INTO actual
   FROM pg_proc WHERE oid=to_regprocedure(item.signature);
  IF actual IS DISTINCT FROM item.hash THEN
   RAISE EXCEPTION 'v04_multiday_consumer_parent_drift: %',item.signature; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=item.signature::regprocedure
   AND pg_get_userbyid(proowner)='postgres' AND proconfig=ARRAY['search_path=""']::text[]
   AND prosecdef=(item.signature<>'private.multi_day_registration_funding_v2(uuid)')
   AND proacl::text=CASE item.signature
    WHEN 'public.multi_day_payout_preview_v1(uuid)' THEN '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
    WHEN 'public.multi_day_payout_configuration_preview_v1(uuid,jsonb)' THEN '{postgres=X/postgres,authenticated=X/postgres}'
    ELSE '{postgres=X/postgres}' END) THEN
   RAISE EXCEPTION 'v04_multiday_consumer_authority_drift: %',item.signature; END IF;
 END LOOP;
END $parent$;

CREATE FUNCTION private.multi_day_v04_event_source_v1(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE club uuid; funding_record record; commit_record record; return_record record;
 allocated numeric; returned numeric; return_sources jsonb;
 deposits jsonb:='[]'; returns jsonb:='[]'; commits jsonb:='[]'; allocations jsonb; source jsonb;
BEGIN
 SELECT e.club_id INTO club FROM public.tournament_events e WHERE e.id=p_event_id;
 FOR funding_record IN SELECT m.*,i.id intent_id,i.club_id intent_club,i.tournament_id intent_tour,
  mt.event_id movement_event,it.event_id intent_event,mt.phase movement_phase
  FROM public.cashier_buyin_movements m
  LEFT JOIN private.v04_intents_v1 i ON i.id=m.v04_intent_id
  LEFT JOIN public.tournaments mt ON mt.id=m.tournament_id
  LEFT JOIN public.tournaments it ON it.id=i.tournament_id
  LEFT JOIN public.tournament_registrations r ON r.id=m.registration_id
  LEFT JOIN public.tournaments rt ON rt.id=r.tournament_id
  WHERE m.purpose='buyin_deposit_v2'
   AND (mt.event_id=p_event_id OR it.event_id=p_event_id OR rt.event_id=p_event_id)
  ORDER BY m.id
 LOOP
  IF funding_record.intent_id IS NULL OR funding_record.intent_club IS DISTINCT FROM club
   OR funding_record.club_id IS DISTINCT FROM club OR funding_record.tournament_id IS DISTINCT FROM funding_record.intent_tour
   OR funding_record.movement_event IS DISTINCT FROM p_event_id OR funding_record.intent_event IS DISTINCT FROM p_event_id
   OR funding_record.movement_phase IS DISTINCT FROM 'flight' OR funding_record.direction IS DISTINCT FROM 'in'
   OR funding_record.registration_id IS NOT NULL OR funding_record.refund_id IS NOT NULL THEN
   RAISE EXCEPTION 'multi_day_v04_funding_scope_mismatch' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(a.amount),0) INTO allocated FROM private.v04_allocations_v1 a WHERE a.movement_id=funding_record.id;
  SELECT coalesce((SELECT sum(s.amount) FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=funding_record.id),0)
   +coalesce((SELECT sum(s.amount) FROM private.v04_bank_return_sources_v1 s
     JOIN private.v04_bank_return_completions_v1 done ON done.request_id=s.request_id
     WHERE s.source_movement_id=funding_record.id),0) INTO returned;
  IF allocated+returned>funding_record.amount THEN
   RAISE EXCEPTION 'multi_day_v04_funding_conservation_mismatch' USING ERRCODE='23514'; END IF;
  IF allocated+returned<funding_record.amount THEN
   RAISE EXCEPTION 'multi_day_v04_funding_unallocated' USING ERRCODE='23514'; END IF;
  deposits:=deposits||jsonb_build_array(jsonb_build_object('id',funding_record.id,'intentId',funding_record.intent_id,
   'clubId',funding_record.club_id,'tournamentId',funding_record.tournament_id,'grossVnd',funding_record.amount,
   'allocatedVnd',allocated,'returnedVnd',returned,'method',funding_record.method,'bankTransactionId',funding_record.bank_transaction_id,
   'cashReturns',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.return_movement_id),'[]'::jsonb)
     FROM private.v04_cash_return_splits_v1 s WHERE s.source_movement_id=funding_record.id),
   'bankReturns',(SELECT coalesce(jsonb_agg(jsonb_build_object('requestId',s.request_id,
     'movementId',done.movement_id,'amountVnd',s.amount) ORDER BY s.request_id),'[]'::jsonb)
     FROM private.v04_bank_return_sources_v1 s JOIN private.v04_bank_return_completions_v1 done
      ON done.request_id=s.request_id WHERE s.source_movement_id=funding_record.id)));
 END LOOP;
 FOR return_record IN SELECT m.*,i.id intent_id,i.club_id intent_club,i.tournament_id intent_tour,
  mt.event_id movement_event,it.event_id intent_event,mt.phase movement_phase
  FROM public.cashier_buyin_movements m LEFT JOIN private.v04_intents_v1 i ON i.id=m.v04_intent_id
  LEFT JOIN public.tournaments mt ON mt.id=m.tournament_id
  LEFT JOIN public.tournaments it ON it.id=i.tournament_id
  LEFT JOIN public.tournament_registrations r ON r.id=m.registration_id
  LEFT JOIN public.tournaments rt ON rt.id=r.tournament_id
  WHERE m.purpose='buyin_deposit_return_v2'
   AND (mt.event_id=p_event_id OR it.event_id=p_event_id OR rt.event_id=p_event_id) ORDER BY m.id
 LOOP
  IF return_record.intent_id IS NULL OR return_record.intent_club IS DISTINCT FROM club
   OR return_record.club_id IS DISTINCT FROM club OR return_record.tournament_id IS DISTINCT FROM return_record.intent_tour
   OR return_record.movement_event IS DISTINCT FROM p_event_id OR return_record.intent_event IS DISTINCT FROM p_event_id
   OR return_record.movement_phase IS DISTINCT FROM 'flight' OR return_record.direction IS DISTINCT FROM 'out'
   OR return_record.registration_id IS NOT NULL OR return_record.refund_id IS NOT NULL
   OR return_record.applied_amount IS DISTINCT FROM 0 THEN
   RAISE EXCEPTION 'multi_day_v04_return_scope_mismatch' USING ERRCODE='23514'; END IF;
  IF return_record.method='cash' THEN
   IF NOT EXISTS(SELECT 1 FROM private.v04_cash_return_requests_v1 q
    WHERE q.return_movement_id=return_record.id AND q.intent_id=return_record.intent_id
     AND q.club_id=club AND q.amount=return_record.amount) THEN
    RAISE EXCEPTION 'multi_day_v04_return_scope_mismatch' USING ERRCODE='23514'; END IF;
   SELECT coalesce(sum(s.amount),0),coalesce(jsonb_agg(jsonb_build_object('sourceMovementId',s.source_movement_id,
    'amountVnd',s.amount) ORDER BY s.source_movement_id),'[]'::jsonb) INTO returned,return_sources
    FROM private.v04_cash_return_splits_v1 s JOIN public.cashier_buyin_movements m ON m.id=s.source_movement_id
    WHERE s.return_movement_id=return_record.id AND m.v04_intent_id=return_record.intent_id
     AND m.tournament_id=return_record.tournament_id AND m.club_id=club AND m.purpose='buyin_deposit_v2' AND m.direction='in';
  ELSIF return_record.method='bank' THEN
   IF NOT EXISTS(SELECT 1 FROM private.v04_bank_return_completions_v1 done
    JOIN private.v04_bank_return_requests_v1 q ON q.id=done.request_id
    WHERE done.movement_id=return_record.id AND q.intent_id=return_record.intent_id
     AND q.club_id=club AND q.amount=return_record.amount) THEN
    RAISE EXCEPTION 'multi_day_v04_return_scope_mismatch' USING ERRCODE='23514'; END IF;
   SELECT coalesce(sum(s.amount),0),coalesce(jsonb_agg(jsonb_build_object('requestId',s.request_id,
    'sourceMovementId',s.source_movement_id,'amountVnd',s.amount) ORDER BY s.source_movement_id),'[]'::jsonb)
    INTO returned,return_sources FROM private.v04_bank_return_sources_v1 s
    JOIN private.v04_bank_return_completions_v1 done ON done.request_id=s.request_id
    JOIN public.cashier_buyin_movements m ON m.id=s.source_movement_id
    WHERE done.movement_id=return_record.id AND m.v04_intent_id=return_record.intent_id
     AND m.tournament_id=return_record.tournament_id AND m.club_id=club AND m.purpose='buyin_deposit_v2' AND m.direction='in';
  ELSE RAISE EXCEPTION 'multi_day_v04_return_scope_mismatch' USING ERRCODE='23514';
  END IF;
  IF returned IS DISTINCT FROM return_record.amount THEN
   RAISE EXCEPTION 'multi_day_v04_return_conservation_mismatch' USING ERRCODE='23514'; END IF;
  returns:=returns||jsonb_build_array(jsonb_build_object('id',return_record.id,'intentId',return_record.intent_id,
   'amountVnd',return_record.amount,'method',return_record.method,'sources',return_sources));
 END LOOP;
 FOR commit_record IN SELECT c.*,i.quote_hash,i.tournament_id intent_tour,it.event_id intent_event,
  r.tournament_id registration_tour,rt.event_id registration_event,rt.phase,r.status
  FROM private.v04_commits_v1 c JOIN private.v04_intents_v1 i ON i.id=c.intent_id
  JOIN public.tournament_registrations r ON r.id=c.registration_id
  JOIN public.tournaments it ON it.id=i.tournament_id JOIN public.tournaments rt ON rt.id=r.tournament_id
  WHERE it.event_id=p_event_id OR rt.event_id=p_event_id ORDER BY c.intent_id
 LOOP
  IF commit_record.intent_tour IS DISTINCT FROM commit_record.registration_tour OR commit_record.intent_event IS DISTINCT FROM p_event_id
   OR commit_record.registration_event IS DISTINCT FROM p_event_id OR commit_record.phase IS DISTINCT FROM 'flight' THEN
   RAISE EXCEPTION 'multi_day_v04_funding_scope_mismatch' USING ERRCODE='23514'; END IF;
  SELECT to_jsonb(x) INTO source FROM private.multi_day_registration_funding_v2(commit_record.registration_id) x;
  IF (source->>'net_paid')::numeric>0 AND commit_record.status IS DISTINCT FROM 'confirmed' THEN
   RAISE EXCEPTION 'multi_day_v04_registration_unsettled' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.cashier_refund_requests r WHERE r.registration_id=commit_record.registration_id
    AND r.status IN('requested','floor_cleared')) THEN
   RAISE EXCEPTION 'multi_day_v04_refund_unsettled' USING ERRCODE='23514'; END IF;
  commits:=commits||jsonb_build_array(jsonb_build_object('intentId',commit_record.intent_id,
   'registrationId',commit_record.registration_id,'status',commit_record.status,'totalVnd',commit_record.total_pay,
   'freeRakeAwarded',commit_record.free_rake_awarded,'quoteHash',commit_record.quote_hash,'source',source));
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.tournament_registrations r JOIN public.tournaments t ON t.id=r.tournament_id
  WHERE t.event_id=p_event_id AND r.price_snapshot->>'funding_protocol'='v04_allocations_v1'
   AND NOT EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)) THEN
  RAISE EXCEPTION 'multi_day_v04_allocation_scope_mismatch' USING ERRCODE='23514'; END IF;
 IF deposits='[]'::jsonb AND returns='[]'::jsonb AND commits='[]'::jsonb THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('intentId',a.intent_id,'movementId',a.movement_id,
  'amountVnd',a.amount) ORDER BY a.intent_id,a.movement_id),'[]'::jsonb) INTO allocations
  FROM private.v04_allocations_v1 a JOIN private.v04_intents_v1 i ON i.id=a.intent_id
  JOIN public.tournaments t ON t.id=i.tournament_id WHERE t.event_id=p_event_id;
 RETURN jsonb_build_object('protocol','v04_allocations_v1','deposits',deposits,'returns',returns,'commits',commits,'allocations',allocations);
END $$;
REVOKE ALL ON FUNCTION private.multi_day_v04_event_source_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE signature text; definition text; old_body text; body text; metadata jsonb; after_metadata jsonb;
 ledger text:=$ledger$   SELECT coalesce(sum(CASE WHEN m.direction='in' AND m.purpose='buyin'
      THEN m.applied_amount WHEN m.direction='out' AND m.purpose='refund'
      THEN -m.applied_amount ELSE 0 END),0) INTO v_ledger
     FROM public.cashier_buyin_movements m WHERE m.registration_id=v_reg.id;
   SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'id',m.id,'purpose',m.purpose,'direction',m.direction,
     'appliedVnd',m.applied_amount) ORDER BY m.id),'[]'::jsonb)
     INTO v_movement_rows FROM public.cashier_buyin_movements m
     WHERE m.registration_id=v_reg.id;$ledger$;
 funding text:=$funding$ v_funding_revision:=pg_catalog.md5(pg_catalog.jsonb_build_object(
   'sources',v_source,'overlay',v_overlay_rows)::text);$funding$;
 guard text:=$guard$ -- Check exact movement identity before the old source classifier runs.$guard$;
 identity text:=$identity$   WHERE (rt.event_id=p_event_id OR mt.event_id=p_event_id) AND$identity$;
BEGIN
 FOR signature IN SELECT unnest(ARRAY[
  'private.multi_day_payout_evaluate_v2(uuid,jsonb)',
  'private.multi_day_funding_evaluate_v1(uuid,jsonb)',
  'private.multi_day_payment_funding_evaluate_v1(uuid,jsonb)',
  'private.multi_day_live_prize_source_v1(uuid,jsonb)',
  'public.multi_day_payout_preview_v1(uuid)',
  'public.multi_day_payout_configuration_preview_v1(uuid,jsonb)',
  'private.multi_day_verified_funding_source_v1(uuid)',
  'private.multi_day_payment_verified_funding_v1(uuid)']) LOOP
  SELECT replace(pg_get_functiondef(oid),chr(13),''),replace(prosrc,chr(13),''),
   jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl::text,
    'volatility',provolatile,'args',proargtypes::text,'names',proargnames,'result',prorettype::text)
   INTO definition,old_body,metadata FROM pg_proc WHERE oid=signature::regprocedure;
  body:=old_body;
  IF signature LIKE '%evaluate%' OR signature LIKE '%live_prize_source%' THEN
   IF (length(body)-length(replace(body,ledger,'')))/length(ledger)<>1
    OR (length(body)-length(replace(body,funding,'')))/length(funding)<>1
    OR (length(body)-length(replace(body,'DECLARE','')))/length('DECLARE')<>1 THEN
    RAISE EXCEPTION 'v04_multiday_evaluator_anchor_drift: %',signature; END IF;
   body:=replace(body,'DECLARE','DECLARE v_v04_source jsonb;');
   body:=replace(body,ledger,$new$   SELECT net_paid,movement_rows INTO v_ledger,v_movement_rows
     FROM private.multi_day_registration_funding_v2(v_reg.id);$new$);
   body:=replace(body,funding,funding||$new$
 v_v04_source:=private.multi_day_v04_event_source_v1(p_event_id);
 IF v_v04_source IS NOT NULL THEN
  v_funding_revision:=md5(jsonb_build_object('protocol','v04_allocations_v1',
   'priorFunding',v_funding_revision,'eventSource',v_v04_source)::text);
 END IF;$new$);
  ELSE
   IF (length(body)-length(replace(body,guard,'')))/length(guard)<>1
    OR (length(body)-length(replace(body,identity,'')))/length(identity)<>1 THEN
    RAISE EXCEPTION 'v04_multiday_wrapper_anchor_drift: %',signature; END IF;
   body:=replace(body,guard,$new$ -- Validate all event-linked V04 deposits/commits first, including wrong-scope
 -- links and unresolved balances, before excluding them from the legacy join.
 PERFORM private.multi_day_v04_event_source_v1(p_event_id);
$new$||guard);
   body:=replace(body,identity,$new$   WHERE (rt.event_id=p_event_id OR mt.event_id=p_event_id)
     AND m.purpose IS DISTINCT FROM 'buyin_deposit_v2'
     AND m.purpose IS DISTINCT FROM 'buyin_deposit_return_v2' AND$new$);
  END IF;
  EXECUTE replace(definition,old_body,body);
  SELECT jsonb_build_object('owner',proowner,'definer',prosecdef,'config',proconfig,'acl',proacl::text,
   'volatility',provolatile,'args',proargtypes::text,'names',proargnames,'result',prorettype::text)
   INTO after_metadata FROM pg_proc WHERE oid=signature::regprocedure;
  IF after_metadata IS DISTINCT FROM metadata THEN
   RAISE EXCEPTION 'v04_multiday_consumer_authority_changed: %',signature; END IF;
 END LOOP;
END $patch$;
COMMIT;
