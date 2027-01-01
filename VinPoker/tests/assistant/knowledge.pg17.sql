\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 'vp_ai_00' OR current_user <> 'vp_fixture'
    OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR inet_server_port() <> 56483 OR current_setting('server_version_num')::int / 10000 <> 17
    OR EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_net')
  THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;
\i supabase/pending-tests/cashier_tour_disposable_baseline.sql
-- Match 20260505200127 soft deletion omitted from the Cashier fixture.
ALTER TABLE public.tournaments ADD COLUMN deleted_at timestamptz;
\i supabase/pending-migrations/20270129000001_assistant_public_knowledge.sql
\i supabase/pending-migrations/20270129000002_assistant_faq_visibility.sql
INSERT INTO auth.users(id) VALUES ('91000000-0000-4000-8000-000000000001');
INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','AI TEST A','HCM','approved'),
 ('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001','AI TEST B','HCM','approved');
SET ROLE authenticated;
SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','hours','vi',0,
 'policy',ARRAY['Giờ?'],'12:00',now()+interval '1 day');
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF has_table_privilege(current_user,'public.assistant_faq_versions','INSERT') OR
 has_function_privilege('anon','public.assistant_read_faq(uuid)','EXECUTE') OR
 has_function_privilege(current_user,'public.assistant_read_faq(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'grant leak'; END IF;
 BEGIN
 PERFORM public.assistant_publish_faq(a,'hours','vi',0,'policy',ARRAY['Q'],'A',now()+interval '1 day');
 RAISE EXCEPTION 'stale revision accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000003',true);
 BEGIN
 PERFORM public.assistant_publish_faq(a,'hours','vi',1,'policy',ARRAY['Q'],'A',now()+interval '1 day');
 RAISE EXCEPTION 'wrong owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET ROLE service_role;
DO $$ BEGIN
 IF public.assistant_read_faq('92000000-0000-4000-8000-000000000001')->0->>'answer' IS DISTINCT FROM '12:00'
 OR public.assistant_read_faq('92000000-0000-4000-8000-000000000002') IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'scope'; END IF;
END $$;
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','hours','vi',1,
 'withdraw',NULL,NULL,NULL);
SET ROLE service_role;
DO $$ BEGIN
 IF public.assistant_read_faq('92000000-0000-4000-8000-000000000001') IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'resurrection'; END IF;
END $$;
SELECT 'PASS owner, grants, stale revision, tenant, withdrawal';

RESET ROLE;
-- Model tournament_status from 20260422080820 for this disposable DB only.
ALTER TABLE public.tournaments DROP CONSTRAINT tournaments_status_check;
ALTER TABLE public.tournaments ADD CHECK (status IN ('scheduled','live','finished','cancelled'));
INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status) VALUES
('93000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','Test','2099-01-01 12:00Z',100,'scheduled');
SET ROLE authenticated;
SELECT public.assistant_publish_faq('92000000-0000-4000-8000-000000000001','start','vi',0,
 'schedule',ARRAY['Start?'],'12:00 UTC',now()+interval '1 day',
 '93000000-0000-4000-8000-000000000001','2099-01-01 12:00Z');
RESET ROLE;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 IF public.assistant_read_faq(a)->0->'schedule'->>'id' IS DISTINCT FROM '93000000-0000-4000-8000-000000000001'
 THEN RAISE EXCEPTION 'schedule missing'; END IF;
 UPDATE public.clubs SET status='pending' WHERE id=a;
 IF public.assistant_read_faq(a)<>'[]'::jsonb THEN RAISE EXCEPTION 'unapproved club visible'; END IF;
 UPDATE public.clubs SET status='approved' WHERE id=a;
 UPDATE public.tournaments SET status='cancelled' WHERE club_id=a;
 IF public.assistant_read_faq(a)<>'[]'::jsonb THEN RAISE EXCEPTION 'cancelled visible'; END IF;
END $$;
SELECT 'PASS schedule binding, club suspension, cancellation';
