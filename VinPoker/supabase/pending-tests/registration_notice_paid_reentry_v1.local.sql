-- Embedded native regression, not a migration or production runner.
-- Requires a marked owned TEST DB and an outer ROLLBACK transaction with one
-- real paid/busted source entry and its real unpaid re-entry registration.
DO $context$ BEGIN
 IF current_user<>'postgres'
 OR current_setting('vinpoker.registration_notice_reentry_test',true)IS DISTINCT FROM'owned-v1'
 OR coalesce((SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()),'')NOT LIKE'vinpoker-owned-%'
 OR NOT EXISTS(SELECT 1 FROM public.clubs WHERE id='a2000000-0000-4000-8000-000000000001'AND name='Cashier Edge TEST')
 OR NOT EXISTS(SELECT 1 FROM public.tournament_registrations r JOIN public.tournament_entries e ON e.id=r.source_entry_id
   WHERE r.id=current_setting('vinpoker.reentry_probe_id')::uuid AND r.status='pending'
     AND r.cashier_paid_at IS NULL AND r.price_snapshot IS NOT NULL AND e.status='busted'
     AND private.v04_registration_paid_v1(r.id)=0)
 THEN RAISE EXCEPTION 'paid_reentry_notice_test_context_required';END IF;
END $context$;

-- Even the canonical private allocator cannot mint a pending unpaid receipt.
DO $unpaid$ DECLARE r public.tournament_registrations%ROWTYPE;rejected boolean:=false;BEGIN
 SELECT * INTO STRICT r FROM public.tournament_registrations WHERE id=current_setting('vinpoker.reentry_probe_id')::uuid;
 BEGIN
  PERFORM public._assign_reentry_seat(r.tournament_id,r.player_id,r.source_entry_id,r.id,
    current_setting('vinpoker.notice_test_cashier')::uuid,'random_balanced',20000);
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='registration_notice_receipt_source_mismatch'THEN rejected:=true;ELSE RAISE;END IF;
 END;
 IF NOT rejected OR EXISTS(SELECT 1 FROM public.tournament_entries WHERE registration_id=r.id)
 THEN RAISE EXCEPTION 'unpaid_reentry_receipt_accepted';END IF;
END $unpaid$;

-- A real user authorized for another TEST club cannot pay this registration;
-- spoofing the original cashier in the intent is rejected too.
INSERT INTO public.clubs(id,owner_id,name,region,status)
VALUES('b2000000-0000-4000-8000-000000000043',current_setting('vinpoker.notice_test_outsider')::uuid,'TEST receipt other tenant','HCM','approved');
INSERT INTO public.club_cashiers(club_id,user_id)
VALUES('b2000000-0000-4000-8000-000000000043',current_setting('vinpoker.notice_test_outsider')::uuid);
INSERT INTO public.cashier_tour_settings(club_id,enabled)
VALUES('b2000000-0000-4000-8000-000000000043',true);
INSERT INTO public.tournaments(id,club_id,name,status,live_status,buy_in,rake_amount,service_fee_amount,start_time)
VALUES('b3000000-0000-4000-8000-000000000043','b2000000-0000-4000-8000-000000000043','TEST other receipt tour','registering','registering',6000000,600000,0,now()+interval'1 day');
SELECT set_config('request.jwt.claim.sub',current_setting('vinpoker.notice_test_outsider'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('vinpoker.notice_test_outsider'))::text,true);
SET LOCAL ROLE authenticated;
DO $actors$ DECLARE response jsonb;intent jsonb;BEGIN
 intent:=jsonb_build_object('actor_id',current_setting('vinpoker.notice_test_outsider'),'club_id','b2000000-0000-4000-8000-000000000043',
  'tournament_id','b3000000-0000-4000-8000-000000000043','registration_id',current_setting('vinpoker.reentry_probe_id'),
  'amount',6600000,'request_id','b9000000-0000-4000-8000-000000000043');
 response:=public.resolve_cashier_cash_buyin_intent_v1(intent,'record');
 IF response->>'error'IS DISTINCT FROM'actor_not_allowed'THEN RAISE EXCEPTION 'foreign_tenant_reentry_payment_accepted';END IF;
 intent:=jsonb_set(intent,'{actor_id}',to_jsonb(current_setting('vinpoker.notice_test_cashier')));
 response:=public.resolve_cashier_cash_buyin_intent_v1(intent,'record');
 IF response->>'error'IS DISTINCT FROM'actor_not_allowed'THEN RAISE EXCEPTION 'spoofed_cashier_reentry_payment_accepted';END IF;
END $actors$;
RESET ROLE;

-- Controlled bad NEW rows exercise the actual receipt trigger without changing
-- any existing receipt, payment, audit or production trigger. Every attempted
-- payment below is rolled back by its own exception subtransaction.
CREATE FUNCTION pg_temp.notice_reentry_fault()RETURNS trigger LANGUAGE plpgsql AS $fault$
DECLARE mode text:=current_setting('vinpoker.notice_test_fault',true);BEGIN
 IF NEW.registration_id=current_setting('vinpoker.reentry_probe_id')::uuid THEN
  IF mode='generation'THEN NEW.qr_payload:=jsonb_set(NEW.qr_payload,'{entry_no}','1'::jsonb);
  ELSIF mode='player'THEN NEW.player_id:=current_setting('vinpoker.notice_test_outsider')::uuid;
  ELSIF mode='tenant'THEN SELECT id INTO STRICT NEW.table_id FROM public.game_tables
    WHERE club_id='b2000000-0000-4000-8000-000000000043'ORDER BY id LIMIT 1;
  END IF;
 END IF;
 RETURN NEW;
END $fault$;
CREATE TRIGGER owned_test_reentry_receipt_fault BEFORE INSERT ON public.seat_draw_receipts
FOR EACH ROW EXECUTE FUNCTION pg_temp.notice_reentry_fault();
SELECT set_config('request.jwt.claim.sub',current_setting('vinpoker.notice_test_cashier'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('vinpoker.notice_test_cashier'))::text,true);
SET LOCAL ROLE authenticated;
DO $shift$ DECLARE response jsonb;BEGIN
 response:=public.cashier_open_shift_v1('a2000000-0000-4000-8000-000000000001',0);
 IF response->>'ok'IS DISTINCT FROM'true'THEN RAISE EXCEPTION 'receipt_fault_test_shift_not_open';END IF;
END $shift$;
RESET ROLE;
DO $faults$ DECLARE mode text;response jsonb;BEGIN
 FOREACH mode IN ARRAY ARRAY['generation','player','tenant']LOOP
  BEGIN
   PERFORM set_config('vinpoker.notice_test_fault',mode,true);
   EXECUTE 'SET LOCAL ROLE authenticated';
   response:=public.resolve_cashier_cash_buyin_intent_v1(jsonb_build_object(
    'actor_id',current_setting('vinpoker.notice_test_cashier'),'club_id','a2000000-0000-4000-8000-000000000001',
    'tournament_id','a3000000-0000-4000-8000-000000000001','registration_id',current_setting('vinpoker.reentry_probe_id'),
    'amount',6600000,'request_id','b9000000-0000-4000-8000-000000000044'),'record');
   EXECUTE 'RESET ROLE';
   IF response#>>'{result,payment_state}'IS DISTINCT FROM'paid'
    OR response#>>'{result,seating_state}'IS DISTINCT FROM'needs_review'
    OR EXISTS(SELECT 1 FROM public.tournament_entries WHERE registration_id=current_setting('vinpoker.reentry_probe_id')::uuid)
   THEN RAISE EXCEPTION 'bad_reentry_receipt_accepted: %',mode;END IF;
   RAISE EXCEPTION 'owned_test_rollback' USING ERRCODE='P0099';
  EXCEPTION WHEN SQLSTATE 'P0099'THEN NULL;
  END;
 END LOOP;
 PERFORM set_config('vinpoker.notice_test_fault','off',true);
 IF private.v04_registration_paid_v1(current_setting('vinpoker.reentry_probe_id')::uuid)<>0
  OR EXISTS(SELECT 1 FROM public.seat_draw_receipts WHERE registration_id=current_setting('vinpoker.reentry_probe_id')::uuid)
 THEN RAISE EXCEPTION 'bad_receipt_probe_money_or_receipt_leaked';END IF;
END $faults$;
SELECT jsonb_build_object('kind','paid_reentry_notice_negative_cases','unpaid_allocator_denied',true,
 'foreign_tenant_denied',true,'spoofed_actor_denied',true,'wrong_generation_denied',true,
 'foreign_player_denied',true,'foreign_physical_table_denied',true,'attempts_rolled_back',true);
