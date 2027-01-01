-- Owned contract fixtures only; not genuine Auth or operational cancellation proof.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_min_messages=error;
DO $$ BEGIN
  IF current_database() !~ '^vinpoker_customer_notice_' OR current_user<>'postgres'
    OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN RAISE EXCEPTION 'receipt_notice_test_target';END IF;
END $$;
CREATE TEMP TABLE receipt_notice_inputs(second_reg uuid,third_reg uuid);
INSERT INTO receipt_notice_inputs VALUES(:'second_reg',:'third_reg');
DO $tests$
DECLARE a uuid;b uuid;r public.seat_draw_receipts%ROWTYPE;new_id uuid:=gen_random_uuid();
  bad_id uuid:=gen_random_uuid();denied boolean:=false;before_count bigint;x jsonb;event uuid;
BEGIN
  SELECT second_reg,third_reg INTO a,b FROM receipt_notice_inputs;
  SELECT * INTO STRICT r FROM public.seat_draw_receipts WHERE registration_id=a AND status='issued';
  SELECT count(*) INTO before_count FROM private.registration_notice_outbox_v1;
  BEGIN
    INSERT INTO public.seat_draw_receipts SELECT(jsonb_populate_record(NULL::public.seat_draw_receipts,
      to_jsonb(r)||jsonb_build_object('id',bad_id,'receipt_code','TEST-BAD-'||bad_id,'registration_id',b))).*;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'registration_notice_receipt_source_mismatch' THEN RAISE;END IF;
    denied:=true;
  END;
  IF NOT denied OR (SELECT count(*) FROM private.registration_notice_outbox_v1)<>before_count THEN RAISE EXCEPTION 'cross_registration_receipt_queued';END IF;
  denied:=false;
  BEGIN UPDATE private.registration_notice_outbox_v1 SET player_id=gen_random_uuid();
  EXCEPTION WHEN raise_exception THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'notice_identity_mutable';END IF;
  -- A new administrative fixture receipt is cancelled only inside this rollback.
  INSERT INTO public.seat_draw_receipts SELECT(jsonb_populate_record(NULL::public.seat_draw_receipts,
    to_jsonb(r)||jsonb_build_object('id',new_id,'receipt_code','TEST-CANCEL-'||new_id))).*;
  SELECT event_id INTO STRICT event FROM private.registration_notice_outbox_v1 WHERE receipt_id=new_id;
  UPDATE public.seat_draw_receipts SET status='cancelled' WHERE id=new_id;
  x:=private.deliver_registration_receipt_notices_v1();
  IF (x->>'skipped')::integer<>1 OR NOT EXISTS(SELECT 1 FROM private.registration_notice_attempts_v1
    WHERE event_id=event AND status='SKIPPED' AND reason_code='RECEIPT_NOT_ACTIVE') THEN RAISE EXCEPTION 'cancelled_fixture_notice_attempted';END IF;
  x:=private.deliver_registration_receipt_notices_v1();
  IF (x->>'processed')::integer<>0 THEN RAISE EXCEPTION 'terminal_skip_replayed';END IF;
END $tests$;
SELECT 'RECEIPT_NOTICE_CONTRACT_SCOPE_IMMUTABILITY_CANCEL_SKIP_PASS';
ROLLBACK;
