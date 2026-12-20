BEGIN;
SET LOCAL statement_timeout='10s';
DO $test$
DECLARE i private.v04_intents_v1%rowtype; actor uuid; a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); ref text:='VINQ'||upper(substr(md5(a::text),1,12)); old_count int; old_slots int; result jsonb; retry jsonb; expired boolean:=false; amount bigint; account text:='9991939001';
BEGIN
 IF current_database()<>'vinpoker_test_v04_n322' OR exists(select from public.sepay_system_settings) THEN RAISE EXCEPTION 'fixture mismatch';END IF;
 select x.* into strict i from private.v04_intents_v1 x join public.tournaments t on t.id=x.tournament_id join private.v04_settings_v1 s on s.club_id=t.club_id and s.enabled where t.free_rake_enabled and t.free_rake_used<t.free_rake_slots and t.status='active' and public.cashier_tour_active_v1(t.club_id) and not public.is_tournament_registration_closed(t.id) limit 1;
 select owner_id into strict actor from public.clubs where id=i.club_id;
 select free_rake_used into old_slots from public.tournaments where id=i.tournament_id;
 select count(*) into old_count from public.tournament_registrations where tournament_id=i.tournament_id;
 insert into public.sepay_system_settings(id,system_actor_id,auto_confirm_enabled) values(true,actor,true);
 insert into public.platform_bank_accounts(bank_name,account_number,account_holder,club_id,is_active) values('TEST',account,'TEST',i.club_id,true);
 amount:=(i.quote->>'discounted_total')::bigint;
 insert into private.v04_intents_v1(id,club_id,tournament_id,player_id,request_id,reference_code,quote,quote_hash,created_at,expires_at)
 values(a,i.club_id,i.tournament_id,p,gen_random_uuid(),ref,i.quote,i.quote_hash,now()-interval '2 hours',case when expired then now()-interval '1 hour' else now()+interval '1 hour' end);
 insert into private.v04_quote_acceptance_v1(intent_id,player_id,quote_hash,request_id,accepted_at) values(a,p,i.quote_hash,gen_random_uuid(),now()-interval '90 minutes');
 insert into public.bank_transactions(id,provider,provider_txn_id,account_number,club_id,amount,transfer_type,content,api_verified_at,api_verified_source)
 values(b,'sepay','TEST1939'||b::text,account,i.club_id,amount,'in',ref,now(),'TEST');
 -- The bank row and receiving account must agree before V2 is invoked.
 UPDATE public.bank_transactions SET club_id=(
   SELECT id FROM public.clubs WHERE id<>i.club_id LIMIT 1
 ) WHERE id=b;
 IF NOT EXISTS(SELECT FROM public.bank_transactions WHERE id=b AND club_id<>i.club_id)
 THEN RAISE EXCEPTION 'second test club required'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 result:=public.sepay_route_verified_bank_v1(b,true);
 RESET ROLE;
 IF result IS DISTINCT FROM '{"handled":true,"legacy_routing_allowed":false,"outcome":"pending_review"}'::jsonb
    OR EXISTS(SELECT FROM public.cashier_buyin_movements WHERE bank_transaction_id=b)
    OR EXISTS(SELECT FROM private.v04_commits_v1 WHERE intent_id=a)
    OR NOT EXISTS(SELECT FROM public.bank_transactions WHERE id=b AND club_id<>i.club_id AND status='unmatched')
 THEN RAISE EXCEPTION 'conflicting club was not held'; END IF;
 -- Positive control ensures an unavailable V2 router cannot satisfy this test.
 UPDATE public.bank_transactions SET club_id=i.club_id WHERE id=b;
 SET LOCAL ROLE service_role;
 retry:=public.sepay_route_verified_bank_v1(b,true);
 RESET ROLE;
 IF retry->>'outcome' IS DISTINCT FROM 'paid_waiting_seat'
    OR (SELECT count(*) FROM public.cashier_buyin_movements WHERE bank_transaction_id=b AND club_id=i.club_id)<>1
 THEN RAISE EXCEPTION 'matching club control failed'; END IF;
END $test$;
ROLLBACK;
