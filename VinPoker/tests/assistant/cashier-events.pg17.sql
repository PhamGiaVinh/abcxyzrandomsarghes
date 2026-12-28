\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'vp_ai_00' OR current_user <> 'vp_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR inet_server_port() <> 56483 OR current_setting('server_version_num')::int / 10000 <> 17
    OR EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_net')
  THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;
\i supabase/pending-tests/cashier_tour_disposable_baseline.sql
\i supabase/migrations/20270115000003_cashier_tour_money_v1.sql
\i tests/assistant/event-ledger.sql

INSERT INTO auth.users(id) VALUES
 ('91000000-0000-4000-8000-000000000001'),
 ('91000000-0000-4000-8000-000000000002'),
 ('91000000-0000-4000-8000-000000000003');
INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','AI TEST A','HCM','approved'),
 ('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','AI TEST B','HCM','approved');
INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,
 service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
SELECT gen_random_uuid(),id,'Same Name','registering','registering',now()+interval '1 day',
 1000000,100000,0,true,1,0 FROM public.clubs WHERE name LIKE 'AI TEST %';
INSERT INTO public.cashier_tour_settings(club_id,enabled)
SELECT id,true FROM public.clubs WHERE name LIKE 'AI TEST %';

DO $$
DECLARE
 t record; reg jsonb; result jsonb; rid uuid; req uuid;
 player uuid := '91000000-0000-4000-8000-000000000003';
BEGIN
 FOR t IN SELECT c.id, c.owner_id, x.id AS tour FROM public.clubs c
   JOIN public.tournaments x ON x.club_id=c.id WHERE c.name LIKE 'AI TEST %'
 LOOP
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  PERFORM set_config('request.jwt.claim.sub','',true);
  reg := public.cashier_create_app_registration_v1(t.tour,player);
  rid := (reg->>'registration_id')::uuid;
  IF rid IS NULL OR (reg->>'total_pay')::bigint IS DISTINCT FROM 1000000 THEN
    RAISE EXCEPTION 'initial registration failed %',reg->>'error'; END IF;
  result := public.cashier_create_app_registration_v1(t.tour,player);
  IF (result->>'registration_id')::uuid IS DISTINCT FROM rid OR
    (result->>'already_registered')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'duplicate registration'; END IF;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claim.sub',(SELECT owner_id::text FROM public.clubs
    WHERE name LIKE 'AI TEST %' AND id<>t.id),true);
  req := gen_random_uuid();
  result := public.cashier_record_cash_buyin_v1(rid,400000,req);
  IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'wrong club accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',t.owner_id::text,true);
  PERFORM public.cashier_open_shift_v1(t.id,0);
  result := public.cashier_record_cash_buyin_v1(rid,400000,req);
  IF result->>'payment_state' IS DISTINCT FROM 'partial' THEN RAISE EXCEPTION 'partial failed %',result; END IF;
  result := public.cashier_record_cash_buyin_v1(rid,400000,req);
  IF (result->>'already_recorded')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'retry failed'; END IF;
  result := public.cashier_record_cash_buyin_v1(rid,600000,gen_random_uuid());
  IF result->>'seating_state' IS DISTINCT FROM 'waiting' THEN RAISE EXCEPTION 'expected waiting %',result; END IF;
 END LOOP;
END $$;
SELECT 'Cashier fixture completed';
