-- Native rollback regression, no external delivery or financial writes.
-- psql -v event=<locked qualification event> -v actor=<owner> -f this-file
BEGIN;
SELECT set_config('test.event',:'event',true),set_config('test.actor',:'actor',true);
DO $$ BEGIN
 IF current_user<>'postgres' OR inet_server_port()<>5588
 OR current_setting('data_directory')<>'/tmp/vinpoker-scheduled-source-20261205-v1/data'
 OR current_database() NOT LIKE 'vinpoker_v04_multiday_%' THEN
  RAISE EXCEPTION 'requires_owned_native_multiday_test'; END IF;
END $$;
CREATE TEMP TABLE carry_notice_before ON COMMIT DROP AS SELECT
 (SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]'::jsonb)::text) FROM public.cashier_buyin_movements m) money,
 (SELECT md5(coalesce(jsonb_agg(to_jsonb(n) ORDER BY receipt_id),'[]'::jsonb)::text) FROM private.registration_notice_outbox_v1 n) outbox;
INSERT INTO public.multi_day_package_release_v1(id,enabled,allowed_club_ids)
 SELECT true,true,ARRAY[e.club_id] FROM public.tournament_events e WHERE e.id=current_setting('test.event')::uuid
 ON CONFLICT(id) DO UPDATE SET enabled=true,allowed_club_ids=excluded.allowed_club_ids;
SELECT set_config('request.jwt.claim.sub',current_setting('test.actor'),true),
 set_config('request.jwt.claim.role','authenticated',true),
 set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.actor'),'role','authenticated')::text,true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE seated jsonb; table_id uuid; BEGIN
 SELECT tt.id INTO STRICT table_id FROM public.tournament_tables tt
  JOIN public.tournament_events e ON e.final_tournament_id=tt.tournament_id
  WHERE e.id=current_setting('test.event')::uuid AND tt.status='active';
 seated:=public.multi_day_seat_final_v1(current_setting('test.event')::uuid,
  current_setting('test.actor')::uuid,table_id,1,0,gen_random_uuid());
 IF seated->>'ok' IS DISTINCT FROM 'true' OR seated->>'newBuyInVnd' IS DISTINCT FROM '0' THEN
  RAISE EXCEPTION 'qualified_carry_must_seat_without_new_buyin'; END IF;
 PERFORM set_config('test.carry_receipt',seated->>'receiptId',true);
END $$;
RESET ROLE;
DO $test$
DECLARE receipt public.seat_draw_receipts%ROWTYPE; ordinary public.seat_draw_receipts%ROWTYPE;
 change jsonb; candidate jsonb; fake uuid; other_tour uuid; ordinary_ok boolean:=false;
BEGIN
 SELECT * INTO STRICT receipt FROM public.seat_draw_receipts WHERE id=current_setting('test.carry_receipt')::uuid;
 IF receipt.registration_id IS NOT NULL OR EXISTS(SELECT 1 FROM private.registration_notice_outbox_v1 WHERE receipt_id=receipt.id)
 OR NOT EXISTS(SELECT 1 FROM public.multi_day_final_seatings_v1 s WHERE s.receipt_id=receipt.id AND s.entry_id=receipt.entry_id)
 OR (SELECT count(*) FROM public.tournament_entries WHERE id=receipt.entry_id AND status='seated' AND current_stack=20000)<>1 THEN
  RAISE EXCEPTION 'carry_receipt_must_keep_final_seating_without_buyin_notice'; END IF;
 SELECT id INTO STRICT other_tour FROM public.tournaments WHERE club_id<>(
  SELECT club_id FROM public.tournaments WHERE id=receipt.tournament_id) ORDER BY id LIMIT 1;
 FOR change IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
  jsonb_build_object('player_id','3d5d843d-5da7-4a06-8036-c01daf1278af'),
  jsonb_build_object('table_number',receipt.table_number+1),
  jsonb_build_object('seat_number',receipt.seat_number+1),
  jsonb_build_object('draw_type','manual_move'),
  jsonb_build_object('issued_by','3d5d843d-5da7-4a06-8036-c01daf1278af'),
  jsonb_build_object('tournament_id',other_tour))) LOOP
  fake:=gen_random_uuid();candidate:=to_jsonb(receipt)||jsonb_build_object('id',fake,
   'receipt_code','FD-'||replace(fake::text,'-',''),
   'qr_payload',jsonb_build_object('v',1,'receipt_id',fake,'entry_id',receipt.entry_id))||change;
  BEGIN
   INSERT INTO public.seat_draw_receipts SELECT (jsonb_populate_record(NULL::public.seat_draw_receipts,candidate)).*;
   RAISE EXCEPTION 'malformed_carry_receipt_accepted';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'registration_notice_receipt_source_mismatch' THEN RAISE; END IF;
  END;
 END LOOP;
 SELECT r.* INTO STRICT ordinary FROM public.seat_draw_receipts r
  JOIN public.tournament_registrations reg ON reg.id=r.registration_id AND reg.status='confirmed'
  JOIN public.tournament_entries e ON e.id=r.entry_id AND e.table_id=r.table_id AND e.seat_id=r.seat_id
  JOIN public.tournaments t ON t.id=r.tournament_id AND t.event_id IS NULL
  WHERE r.status='issued' ORDER BY r.id LIMIT 1;
 -- Positive ordinary capture remains transactional and unchanged.
 BEGIN
  fake:=gen_random_uuid();candidate:=to_jsonb(ordinary)||jsonb_build_object('id',fake,'receipt_code','TEST-'||fake::text);
  INSERT INTO public.seat_draw_receipts SELECT (jsonb_populate_record(NULL::public.seat_draw_receipts,candidate)).*;
  IF NOT EXISTS(SELECT 1 FROM private.registration_notice_outbox_v1 WHERE receipt_id=fake AND registration_id=ordinary.registration_id) THEN
   RAISE EXCEPTION 'ordinary_registration_notice_missing'; END IF;
  ordinary_ok:=true;
  RAISE EXCEPTION USING ERRCODE='P0999',MESSAGE='rollback positive ordinary notice';
 EXCEPTION WHEN SQLSTATE 'P0999' THEN NULL;
 END;
 IF NOT ordinary_ok THEN RAISE EXCEPTION 'ordinary_positive_required'; END IF;
 fake:=gen_random_uuid();candidate:=to_jsonb(ordinary)||jsonb_build_object('id',fake,'receipt_code','TEST-'||fake::text,'registration_id',NULL);
 BEGIN
  INSERT INTO public.seat_draw_receipts SELECT (jsonb_populate_record(NULL::public.seat_draw_receipts,candidate)).*;
  RAISE EXCEPTION 'ordinary_missing_registration_accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'registration_notice_receipt_source_mismatch' THEN RAISE; END IF;
 END;
 IF (SELECT money FROM carry_notice_before) IS DISTINCT FROM
  (SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY id),'[]'::jsonb)::text) FROM public.cashier_buyin_movements m)
 OR (SELECT outbox FROM carry_notice_before) IS DISTINCT FROM
  (SELECT md5(coalesce(jsonb_agg(to_jsonb(n) ORDER BY receipt_id),'[]'::jsonb)::text) FROM private.registration_notice_outbox_v1 n) THEN
  RAISE EXCEPTION 'money_or_buyin_notice_history_changed'; END IF;
 RAISE NOTICE 'MULTIDAY_CARRY_RECEIPT_ORDINARY_CAPTURE_AND_SEVEN_NEGATIVES_ROLLBACK_PASS';
END $test$;
ROLLBACK;
