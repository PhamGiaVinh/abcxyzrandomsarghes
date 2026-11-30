\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'vinpoker_ops_manual_bank_20261130'
 OR current_setting('data_directory')<>'/tmp/vinpoker-l02-closed-20261126.eX6eAP'
 OR current_setting('port')<>'5548'
 OR EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_net') THEN
  RAISE EXCEPTION 'isolated manual-bank fixture required';
 END IF;
 ASSERT to_regprocedure('public.resolve_cashier_manual_bank_intent_v1(jsonb,text)') IS NOT NULL,
  'manual-bank public intent seam is missing';
 ASSERT to_regprocedure('public.get_cashier_manual_bank_workspace_v1(uuid,uuid,uuid)') IS NOT NULL,
  'manual-bank caller-bound reader is missing';
END $guard$;
CREATE TEMP TABLE manual_bank_retry_visits(registration_id uuid);
CREATE FUNCTION pg_temp.observe_manual_bank_retry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.id::text=current_setting('test.manual_bank_registration',true) THEN
  INSERT INTO pg_temp.manual_bank_retry_visits VALUES(NEW.id);
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER manual_bank_retry_observer AFTER UPDATE ON public.tournament_registrations
 FOR EACH ROW EXECUTE FUNCTION pg_temp.observe_manual_bank_retry();
DO $case$
DECLARE actor uuid:=gen_random_uuid();peer uuid:=gen_random_uuid();player uuid:=gen_random_uuid();club uuid:=gen_random_uuid();
 tour uuid;registration uuid;account uuid:=gen_random_uuid();bank uuid;request uuid:=gen_random_uuid();
 reference text;intent jsonb;r jsonb;saved jsonb;scope jsonb;link_intent jsonb;manual uuid;cashflow jsonb;remainder_kind text;duplicate_intent jsonb;bad_amount jsonb;refund uuid;
BEGIN
 INSERT INTO auth.users(id)VALUES(actor),(peer),(player);
 INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES(club,actor,'Pending bank TEST','TEST','approved');
 INSERT INTO public.club_cashiers(club_id,user_id)VALUES(club,actor),(club,peer);
 INSERT INTO public.club_dealer_controls(club_id,user_id)VALUES(club,actor);
 INSERT INTO public.cashier_tour_settings(club_id,enabled)VALUES(club,true);
 INSERT INTO public.platform_bank_accounts(id,club_id,bank_name,account_number,account_holder,is_active)
 VALUES(account,club,'LOCAL TEST BANK','TEST-'||account,'NO REAL ACCOUNT',true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.create_tournament_with_levels_v1(club,jsonb_build_object('name','Pending bank100k TEST',
 'start_time',now()+interval '1 hour','buy_in',80000,'rake_amount',20000,'service_fee_amount',0,
 'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
 '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),actor);
 ASSERT r->>'ok'='true',r::text;tour:=(r->>'tournament_id')::uuid;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 r:=public.cashier_create_app_registration_v1(tour,player);
 ASSERT r->>'ok'='true' AND (r->>'total_pay')::bigint=100000,r::text;registration:=(r->>'registration_id')::uuid;
 SELECT reference_code INTO reference FROM public.tournament_registrations WHERE id=registration;
 intent:=jsonb_build_object('version',1,'operation','record','actor_id',actor,'club_id',club,
 'tournament_id',tour,'registration_id',registration,'bank_account_id',account,'bank_reference',upper('TEST-'||request::text),'amount',100000,'note',NULL,'request_id',request);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.resolve_cashier_manual_bank_intent_v1(intent,'read');ASSERT r->>'status'='unknown',r::text;
 r:=public.resolve_cashier_manual_bank_intent_v1(intent,'record');
 ASSERT r#>>'{result,error}'='manual_bank_disabled',r::text;
 BEGIN
  UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=true WHERE club_id=club;
  RAISE EXCEPTION 'authenticated must not activate manual-bank gate';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 PERFORM set_config('role','none',true);
 ASSERT NOT EXISTS(SELECT 1 FROM public.cashier_buyin_movements WHERE registration_id=registration);
 UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=true WHERE club_id=club;
 -- A rejected intent remains rejected. New intent follows the explicit gate change.
 request:=gen_random_uuid();intent:=jsonb_set(jsonb_set(intent,'{request_id}',to_jsonb(request)),'{bank_reference}',to_jsonb(upper('TEST-'||request::text)));
 PERFORM set_config('role','authenticated',true);
 saved:=public.resolve_cashier_manual_bank_intent_v1(intent,'record');
 ASSERT saved->>'status'='recorded' AND saved#>>'{result,reconciliation_state}'='pending',saved::text;
 manual:=(saved#>>'{result,manual_receipt_id}')::uuid;
 scope:=public.get_cashier_manual_bank_workspace_v1(club,NULL,registration);
 ASSERT scope->>'registration_id'=registration::text AND jsonb_array_length(scope->'receipts')=1,scope::text;
 ASSERT scope->>'pending_count'='1' AND scope->>'pending_amount'='100000',scope::text;
 BEGIN
  PERFORM public.get_cashier_manual_bank_workspace_v1(club,NULL,gen_random_uuid());
  RAISE EXCEPTION 'foreign registration reader must be denied';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 ASSERT public.resolve_cashier_manual_bank_intent_v1(intent,'record')=saved;
 ASSERT public.resolve_cashier_manual_bank_intent_v1(intent,'read')=saved;
 r:=public.resolve_cashier_manual_bank_intent_v1(jsonb_set(intent,'{amount}','99999'),'record');
 ASSERT r->>'error'='request_payload_conflict',r::text;
 cashflow:=public.cashier_cashflow_range_v1(club,now()-interval '1 day',now()+interval '1 day');
 ASSERT cashflow#>>'{cash_flow,bank_in}'='100000' AND cashflow#>>'{cash_flow,cash_in}'='0',cashflow::text;
 PERFORM set_config('role','none',true);
 ASSERT NOT EXISTS(SELECT 1 FROM public.bank_transactions WHERE account_number='TEST-'||account),
  'record must not fabricate a bank event';
 ASSERT (SELECT count(*)=1 AND sum(amount)=100000 AND sum(applied_amount)=100000 FROM public.cashier_buyin_movements WHERE registration_id=registration);
 -- Observe this registration's real paid-seat retry even while auto-confirm is OFF.
 PERFORM set_config('test.manual_bank_registration',registration::text,true);
 r:=public.cashier_retry_paid_seating_v1(false,500);
 ASSERT r->>'ok'='true' AND EXISTS(SELECT 1 FROM pg_temp.manual_bank_retry_visits WHERE registration_id=registration),r::text;
 PERFORM set_config('role','authenticated',true);
 r:=public.floor_open_tournament_table_v3(tour,(SELECT id FROM public.game_tables WHERE club_id=club ORDER BY table_number LIMIT 1),'manual',gen_random_uuid());
 ASSERT r->>'ok'='true',r::text;
 PERFORM set_config('role','none',true);
 r:=public.cashier_retry_paid_seating_v1(false,500);
 ASSERT (SELECT count(*)=1 FROM public.tournament_entries WHERE registration_id=registration),r::text;
 ASSERT (SELECT count(*)=1 FROM public.seat_draw_receipts WHERE registration_id=registration AND status='issued');
 -- Independent API event arrives after the receipt has already committed logically.
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 PERFORM public.sepay_ingest_verified_transactions(jsonb_build_array(jsonb_build_object(
 'provider_txn_id','TEST-'||request,'account_number','TEST-'||account,'amount',100000,
 'transfer_type','in','content',reference,'occurred_at',clock_timestamp(),'raw_payload','{}'::jsonb)));
 SELECT id INTO bank FROM public.bank_transactions WHERE account_number='TEST-'||account;
 ASSERT bank IS NOT NULL;
 INSERT INTO public.sepay_system_settings(id,system_actor_id,auto_confirm_enabled)VALUES(true,actor,true)
 ON CONFLICT(id)DO UPDATE SET system_actor_id=excluded.system_actor_id,auto_confirm_enabled=true;
 r:=public.cashier_record_verified_bank_v1(bank,true);
 ASSERT r->>'handled'='true' AND r->>'outcome'='manual_receipt_requires_reconciliation',r::text;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 PERFORM set_config('role','none',true);
 UPDATE public.bank_transactions SET provider_txn_id='DIFFERENT-PHYSICAL-TRANSFER',txn_ref=NULL WHERE id=bank;
 PERFORM set_config('role','authenticated',true);
 scope:=public.get_cashier_manual_bank_workspace_v1(club,bank);
 ASSERT jsonb_array_length(scope->'matches')=0,'different physical bank reference must not match';
 PERFORM set_config('role','none',true);
 UPDATE public.bank_transactions SET provider_txn_id='TEST-'||request WHERE id=bank;
 UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=false WHERE club_id=club;
 PERFORM set_config('role','authenticated',true);
 scope:=public.get_cashier_manual_bank_workspace_v1(club,bank);
 ASSERT scope->>'club_id'=club::text AND jsonb_array_length(scope->'matches')=1,scope::text;
 ASSERT scope->>'can_record'='false' AND scope->>'can_reconcile'='true','HOLD must preserve qualified reconciliation';
 link_intent:=jsonb_build_object('version',1,'operation','reconcile','actor_id',actor,'club_id',club,
 'manual_receipt_id',manual,'bank_transaction_id',bank,'expected_token',scope#>>'{matches,0,expected_token}','request_id',gen_random_uuid());
 r:=public.resolve_cashier_manual_bank_intent_v1(link_intent,'record');
 ASSERT r->>'status'='recorded' AND r#>>'{result,reconciliation_state}'='reconciled',r::text;
 ASSERT public.resolve_cashier_manual_bank_intent_v1(link_intent,'record')=r;
 cashflow:=public.cashier_cashflow_range_v1(club,now()-interval '1 day',now()+interval '1 day');
 ASSERT cashflow#>>'{cash_flow,bank_in}'='100000' AND cashflow->>'unmatched_verified_bank'='0',cashflow::text;
 PERFORM set_config('role','none',true);
 ASSERT (SELECT count(*)=1 AND sum(amount)=100000 AND sum(applied_amount)=100000 FROM public.cashier_buyin_movements WHERE registration_id=registration);
 ASSERT (SELECT count(*)=1 FROM public.payment_settlements WHERE bank_transaction_id=bank);
 ASSERT (SELECT status='matched' FROM public.bank_transactions WHERE id=bank);
 ASSERT (SELECT count(*)=1 FROM public.tournament_entries WHERE registration_id=registration);
 ASSERT (SELECT count(*)=1 FROM public.seat_draw_receipts WHERE registration_id=registration AND status='issued');
 UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=true WHERE club_id=club;
 -- A reconciled PARTIAL bank receipt must not be mistaken for legacy payment.
 FOREACH remainder_kind IN ARRAY ARRAY['bank','cash'] LOOP
  player:=gen_random_uuid();INSERT INTO auth.users(id)VALUES(player);
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  r:=public.cashier_create_app_registration_v1(tour,player);ASSERT r->>'ok'='true',r::text;
  registration:=(r->>'registration_id')::uuid;
  SELECT reference_code INTO reference FROM public.tournament_registrations WHERE id=registration;
  request:=gen_random_uuid();intent:=jsonb_build_object('version',1,'operation','record','actor_id',actor,'club_id',club,
   'tournament_id',tour,'registration_id',registration,'bank_account_id',account,'bank_reference',upper('TEST-'||request::text),'amount',50000,'note',NULL,'request_id',request);
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);
  r:=public.resolve_cashier_manual_bank_intent_v1(intent,'record');
  ASSERT r->>'status'='recorded' AND r#>>'{result,payment_state}'='partial',r::text;
  manual:=(r#>>'{result,manual_receipt_id}')::uuid;
  PERFORM set_config('role','none',true);
  UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=false WHERE club_id=club;
  duplicate_intent:=jsonb_set(jsonb_set(intent,'{actor_id}',to_jsonb(peer)),'{request_id}',to_jsonb(gen_random_uuid()));
  PERFORM set_config('request.jwt.claim.sub',peer::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',peer,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);
  r:=public.resolve_cashier_manual_bank_intent_v1(duplicate_intent,'record');
  ASSERT r->>'status'='recorded' AND r#>>'{result,already_recorded}'='true'
   AND r#>>'{result,manual_receipt_id}'=manual::text,r::text;
  ASSERT public.resolve_cashier_manual_bank_intent_v1(duplicate_intent,'read')=r;
  PERFORM set_config('role','none',true);
  ASSERT(SELECT count(*)=1 AND min(actor_id::text)=actor::text FROM floor_private.cashier_manual_bank_receipts_v1 WHERE registration_id=registration);
  ASSERT(SELECT count(*)=1 AND sum(amount)=50000 FROM public.cashier_buyin_movements WHERE registration_id=registration);
  UPDATE public.cashier_tour_settings SET manual_bank_receipts_enabled=true WHERE club_id=club;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  PERFORM public.sepay_ingest_verified_transactions(jsonb_build_array(jsonb_build_object('provider_txn_id','TEST-'||request,
   'account_number','TEST-'||account,'amount',50000,'transfer_type','in','content',reference,'occurred_at',clock_timestamp(),'raw_payload','{}'::jsonb)));
  SELECT id INTO bank FROM public.bank_transactions WHERE provider_txn_id='TEST-'||request AND account_number='TEST-'||account;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);
  FOR bad_amount IN SELECT value FROM jsonb_array_elements('[0,-1,0.1,9007199254740992,null,true]') LOOP
   r:=public.resolve_cashier_manual_bank_intent_v1(jsonb_set(jsonb_set(intent,'{amount}',bad_amount),'{request_id}',to_jsonb(gen_random_uuid())),'record');
   ASSERT r->>'error'='invalid_intent',r::text;
  END LOOP;
  r:=public.resolve_cashier_manual_bank_intent_v1(intent,NULL);ASSERT r->>'error'='invalid_intent',r::text;
  scope:=public.get_cashier_manual_bank_workspace_v1(club,bank);
  link_intent:=jsonb_build_object('version',1,'operation','reconcile','actor_id',actor,'club_id',club,
   'manual_receipt_id',manual,'bank_transaction_id',bank,'expected_token',scope#>>'{matches,0,expected_token}','request_id',gen_random_uuid());
  r:=public.resolve_cashier_manual_bank_intent_v1(link_intent,'record');ASSERT r->>'status'='recorded',r::text;
  IF remainder_kind='bank' THEN
   intent:=jsonb_set(jsonb_set(intent,'{request_id}',to_jsonb(gen_random_uuid())),'{bank_reference}',to_jsonb(upper('TEST-'||gen_random_uuid()::text)));
   r:=public.resolve_cashier_manual_bank_intent_v1(intent,'record');ASSERT r->>'status'='recorded',r::text;
  ELSE
   r:=public.cashier_open_shift_v1(club,0);ASSERT r->>'ok'='true',r::text;
   r:=public.resolve_cashier_cash_buyin_intent_v1(jsonb_build_object('actor_id',actor,'club_id',club,
    'tournament_id',tour,'registration_id',registration,'amount',50000,'request_id',gen_random_uuid()),'record');
   ASSERT r->>'status'='recorded',r::text;
  END IF;
  PERFORM set_config('role','none',true);
  ASSERT(SELECT count(*)=2 AND sum(applied_amount)=100000 AND sum(amount)=100000 FROM public.cashier_buyin_movements WHERE registration_id=registration);
  ASSERT(SELECT count(*)=1 FROM public.tournament_entries WHERE registration_id=registration);
 END LOOP;
 -- Existing refund writer must accept this ledger before bank verification,
 -- and later reconciliation must not re-open or re-credit a refunded turn.
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.create_tournament_with_levels_v1(club,jsonb_build_object('name','Refund pending bank TEST',
 'start_time',now()+interval '2 hours','buy_in',80000,'rake_amount',20000,'service_fee_amount',0,
 'starting_stack',20000,'game_type','nlh','minutes_per_level',20,'late_reg_close_level',6),
 '[{"level_number":1,"small_blind":100,"big_blind":200,"ante":0,"duration_minutes":20,"is_break":false}]',gen_random_uuid(),actor);
 ASSERT r->>'ok'='true',r::text;tour:=(r->>'tournament_id')::uuid;
 PERFORM set_config('role','none',true);player:=gen_random_uuid();INSERT INTO auth.users(id)VALUES(player);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 r:=public.cashier_create_app_registration_v1(tour,player);ASSERT r->>'ok'='true',r::text;registration:=(r->>'registration_id')::uuid;
 SELECT reference_code INTO reference FROM public.tournament_registrations WHERE id=registration;
 request:=gen_random_uuid();intent:=jsonb_build_object('version',1,'operation','record','actor_id',actor,'club_id',club,
 'tournament_id',tour,'registration_id',registration,'bank_account_id',account,'bank_reference',upper('REFUND-'||request::text),'amount',100000,'note',NULL,'request_id',request);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 r:=public.resolve_cashier_manual_bank_intent_v1(intent,'record');ASSERT r->>'status'='recorded',r::text;manual:=(r#>>'{result,manual_receipt_id}')::uuid;
 r:=public.cashier_request_refund_v1(registration,'TEST actual refund before SePay');ASSERT r->>'ok'='true',r::text;refund:=(r->>'refund_id')::uuid;
 r:=public.cashier_complete_refund_v1(refund,0,100000,'TEST-REFUND-OUT','TEST synthetic bank refund evidence');ASSERT r->>'ok'='true',r::text;
 r:=public.cashier_complete_refund_v1(refund,0,100000,'TEST-REFUND-OUT','TEST synthetic bank refund evidence');ASSERT r->>'already_paid'='true',r::text;
 PERFORM set_config('role','none',true);
 ASSERT(SELECT status='cancelled' FROM public.tournament_registrations WHERE id=registration);
 ASSERT(SELECT count(*)=2 AND sum(amount)FILTER(WHERE direction='in')=100000 AND sum(amount)FILTER(WHERE direction='out')=100000 FROM public.cashier_buyin_movements WHERE registration_id=registration);
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 PERFORM public.sepay_ingest_verified_transactions(jsonb_build_array(jsonb_build_object('provider_txn_id',intent->>'bank_reference',
 'account_number','TEST-'||account,'amount',100000,'transfer_type','in','content',reference,'occurred_at',clock_timestamp(),'raw_payload','{}'::jsonb)));
 SELECT id INTO bank FROM public.bank_transactions WHERE provider_txn_id=intent->>'bank_reference';
 r:=public.cashier_record_verified_bank_v1(bank,true);ASSERT r->>'outcome'='manual_receipt_requires_reconciliation',r::text;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);
 scope:=public.get_cashier_manual_bank_workspace_v1(club,bank);ASSERT jsonb_array_length(scope->'matches')=1,scope::text;
 link_intent:=jsonb_build_object('version',1,'operation','reconcile','actor_id',actor,'club_id',club,
 'manual_receipt_id',manual,'bank_transaction_id',bank,'expected_token',scope#>>'{matches,0,expected_token}','request_id',gen_random_uuid());
 r:=public.resolve_cashier_manual_bank_intent_v1(link_intent,'record');ASSERT r->>'status'='recorded',r::text;
 PERFORM set_config('role','none',true);
 ASSERT(SELECT status='cancelled' FROM public.tournament_registrations WHERE id=registration);
 ASSERT(SELECT count(*)=2 FROM public.cashier_buyin_movements WHERE registration_id=registration);
 ASSERT NOT EXISTS(SELECT 1 FROM public.tournament_entries WHERE registration_id=registration);
 ASSERT(SELECT count(*)=1 FROM public.payment_settlements WHERE bank_transaction_id=bank);
END $case$;
SELECT 'PENDING_BANK_RECEIPT_BEFORE_EVENT_ONE100K_EXPLICIT_MATCH_NATIVE_PASS';
ROLLBACK;
