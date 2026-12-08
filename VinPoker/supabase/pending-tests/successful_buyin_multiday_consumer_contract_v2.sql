-- Actual two-player qualified legacy/V04 event postcheck, no writes retained.
-- psql -v event=<V04event> -v legacy=<legacyEvent> -v actor=<owner> -f this-file
BEGIN;
SELECT set_config('test.event',:'event',true),set_config('test.legacy',:'legacy',true),set_config('test.actor',:'actor',true);
DO $$ BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data'
 OR current_database() NOT LIKE 'vinpoker_v04_multiday_%' THEN
  RAISE EXCEPTION 'requires_owned_native_multiday_test'; END IF;
END $$;
INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids)
 SELECT true,true,ARRAY[club_id] FROM public.tournament_events WHERE id=current_setting('test.event')::uuid
 ON CONFLICT(id) DO UPDATE SET enabled=true,allowed_club_ids=excluded.allowed_club_ids;
SELECT set_config('request.jwt.claim.sub',current_setting('test.actor'),true),
 set_config('request.jwt.claim.role','authenticated',true),
 set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.actor'),'role','authenticated')::text,true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE actual jsonb; legacy jsonb; BEGIN
 actual:=public.multi_day_payout_configuration_preview_v1(current_setting('test.event')::uuid,
  '[{"position":1,"amount":500000},{"position":2,"amount":500000}]');
 legacy:=public.multi_day_payout_configuration_preview_v1(current_setting('test.legacy')::uuid,
  '[{"position":1,"amount":500000},{"position":2,"amount":500000}]');
 IF actual->>'state' IS DISTINCT FROM 'LIVE_PRIZE_CONFIGURATION_PROPOSAL'
 OR (actual->>'directPoolVnd')::bigint<>1000000 OR (actual->>'feesVnd')::bigint<>120000
 OR (legacy->>'directPoolVnd')::bigint<>1000000 OR (legacy->>'feesVnd')::bigint<>120000
 OR jsonb_array_length(actual->'sourceSnapshot'->'registrations')<>2
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(actual->'sourceSnapshot'->'registrations') r
   WHERE (r->>'ledgerNetVnd')::bigint<>560000
    OR r->'movementRows'->0->>'fundingProtocol' IS DISTINCT FROM 'v04_allocations_v1') THEN
  RAISE EXCEPTION 'allocated_two_player_event_must_supply_exact_pool_and_fees'; END IF;
END $$;
RESET ROLE;
DO $$ DECLARE evidence jsonb; BEGIN
 evidence:=private.multi_day_v04_event_source_v1(current_setting('test.event')::uuid);
 IF evidence IS NULL OR jsonb_array_length(evidence->'deposits')<>2
 OR jsonb_array_length(evidence->'commits')<>2 OR jsonb_array_length(evidence->'allocations')<>2
 OR private.multi_day_v04_event_source_v1(current_setting('test.legacy')::uuid) IS NOT NULL THEN
  RAISE EXCEPTION 'event_revision_must_bind_v04_only_and_preserve_legacy_path'; END IF;
 IF has_function_privilege('anon','private.multi_day_v04_event_source_v1(uuid)','EXECUTE')
 OR has_function_privilege('authenticated','private.multi_day_v04_event_source_v1(uuid)','EXECUTE')
 OR has_function_privilege('service_role','private.multi_day_v04_event_source_v1(uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'event_evidence_must_remain_private'; END IF;
 RAISE NOTICE 'MULTIDAY_TWO_PLAYER_PUBLIC_ALLOCATED_POOL_FEE_AND_REVISION_SOURCE_PASS';
END $$;
ROLLBACK;
