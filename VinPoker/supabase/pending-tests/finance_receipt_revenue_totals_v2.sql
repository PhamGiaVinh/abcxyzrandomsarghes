-- Read-only report regression against the genuine ST waived buy-in, plus
-- explicitly synthetic legacy receipt rows in a rolled-back native fixture.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','2bb06de1-61a4-46f4-8aff-ba1dcffd4c72',true);
DO $waived$ DECLARE r jsonb; BEGIN
 r:=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');
 ASSERT(r#>>'{revenue,total}')::numeric=10000,'finance_waived_total_must_include_service';
 ASSERT(r#>>'{revenue,serviceFee}')::numeric=10000 AND(r#>>'{revenue,rake}')::numeric=0,'finance_waived_components';
 ASSERT(r->>'net')::numeric=10000,'finance_waived_net';
 ASSERT(r#>>'{trend,0,revenue}')::numeric=10000,'finance_waived_trend';
 ASSERT(r#>>'{perClub,0,revenue}')::numeric=10000 AND(r#>>'{perClub,0,net}')::numeric=10000,'finance_waived_perclub';
END $waived$;
RESET ROLE;
DO $nonwaived$
DECLARE tour uuid:=gen_random_uuid();reg uuid:=gen_random_uuid();r jsonb;
BEGIN
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,buy_in,rake_amount,service_fee_amount,start_time,free_rake_enabled)
 VALUES(tour,'ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe','TEST finance native nonwaived rollback','live','registering',500000,50000,10000,'2026-12-08 12:00:00+07',false);
 INSERT INTO public.tournament_registrations(id,club_id,tournament_id,player_id,buy_in,total_pay,reference_code,cashier_paid_at,price_snapshot)
 VALUES(reg,'ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe',tour,'b6ffc03f-bb7b-438c-b931-e76918b465f7',500000,560000,'TESTNATIVE'||replace(reg::text,'-',''),now(),
 jsonb_build_object('buy_in',500000,'rake',50000,'service_fee',10000,'platform_fee',0,'total_pay',560000));
 PERFORM set_config('request.jwt.claim.sub','2bb06de1-61a4-46f4-8aff-ba1dcffd4c72',true);
 r:=public.get_club_finance_summary_v2('2026-12-08','2026-12-08','ed0c245d-e35e-4b5a-a9c5-ea8dc52b07fe');
 ASSERT(r#>>'{revenue,total}')::numeric=70000,'finance_nonwaived_total';
 ASSERT(r#>>'{revenue,rake}')::numeric=50000 AND(r#>>'{revenue,serviceFee}')::numeric=20000,'finance_nonwaived_components';
 ASSERT(r#>>'{revenue,rakeUnclassified}')::numeric=50000,'finance_unclassified_not_guessed';
 ASSERT(r#>>'{revenue,rakeOnline}')::numeric=0 AND(r#>>'{revenue,rakeOffline}')::numeric=0 AND(r#>>'{revenue,rakeReentry}')::numeric=0,'finance_channel_not_invented';
 ASSERT(r->>'net')::numeric=70000 AND(r#>>'{trend,0,revenue}')::numeric=70000 AND(r#>>'{perClub,0,revenue}')::numeric=70000,'finance_nonwaived_rollups';
END $nonwaived$;
ROLLBACK;
