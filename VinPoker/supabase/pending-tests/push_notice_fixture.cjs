// Generate a new isolated PG17 fixture using the actual outbox schema and formatter.
const fs=require('node:fs');
const src=fs.readFileSync('supabase/migrations/20261103040730_notification_push_outbox_actual_predecessor_v1.sql','utf8');
const ddl=src.slice(src.indexOf('CREATE TABLE private.notification_push_outbox_v1'),src.indexOf('CREATE OR REPLACE FUNCTION public.fn_dispatch_push()'));
if(!ddl.includes('CREATE FUNCTION private.notification_push_payload_v1')) throw Error('outbox drift');
console.log(String.raw`
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'test_notice118' OR to_regclass('public.notifications') IS NOT NULL
 THEN RAISE EXCEPTION 'isolated database only'; END IF; END $$;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.actor')::uuid $$;
CREATE FUNCTION public.u(n int) RETURNS uuid LANGUAGE sql AS $$SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE TABLE public.notifications(id uuid PRIMARY KEY,user_id uuid,type text,title text,body text,data jsonb,is_read boolean DEFAULT false);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.notifications FOR SELECT TO authenticated USING(user_id=auth.uid());
GRANT SELECT ON public.notifications TO authenticated;
GRANT USAGE ON SCHEMA auth TO authenticated;
`,ddl,String.raw`
INSERT INTO public.notifications SELECT u(i),u(1),'chat_message','test','message',jsonb_build_object('group_id',u(3)) FROM generate_series(100,202) i;
INSERT INTO private.notification_push_outbox_v1(id,notification_id,payload,state,attempts,provider_id)
 SELECT u(9),n.id,private.notification_push_payload_v1(n),'provider_accepted',1,u(10) FROM public.notifications n WHERE id=u(100);
\i supabase/migrations/20270129004862_push_notice_id_v1.sql
SET test.actor='00000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
DO $$ BEGIN
 IF has_function_privilege('anon','public.push_notice_id_v1(uuid)','EXECUTE') OR
 EXISTS(SELECT FROM (SELECT id FROM notifications ORDER BY id DESC LIMIT 100) x WHERE id=u(100))
 OR (SELECT id FROM notifications WHERE id=push_notice_id_v1(u(9))) IS DISTINCT FROM u(100)
 OR push_notice_id_v1(u(77)) IS NOT NULL THEN RAISE EXCEPTION 'resolution'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000002';
DO $$ BEGIN IF push_notice_id_v1(u(9)) IS NOT NULL THEN RAISE EXCEPTION 'wrong recipient'; END IF; END $$;
RESET ROLE;
UPDATE public.notifications SET user_id=u(2) WHERE id=u(100);
DO $$ BEGIN IF push_notice_id_v1(u(9)) IS NOT NULL THEN RAISE EXCEPTION 'recipient changed'; END IF; END $$;
SET test.actor='00000000-0000-4000-8000-000000000001';
UPDATE public.notifications SET user_id=u(1),body='edited' WHERE id=u(100);
DO $$ BEGIN IF push_notice_id_v1(u(9)) IS NOT NULL THEN RAISE EXCEPTION 'changed'; END IF; END $$;
UPDATE public.notifications SET body='message' WHERE id=u(100);
UPDATE private.notification_push_outbox_v1 SET state='processing',lease_token=u(33),lease_expires_at=now()+interval '1 minute';
DO $$ BEGIN IF push_notice_id_v1(u(9)) IS DISTINCT FROM u(100) OR EXISTS(SELECT FROM notifications WHERE is_read)
 THEN RAISE EXCEPTION 'before ack or auto read'; END IF; END $$;
UPDATE private.notification_push_outbox_v1 SET state='needs_attention';
DO $$ BEGIN IF push_notice_id_v1(u(9)) IS NOT NULL THEN RAISE EXCEPTION 'retired'; END IF; END $$;
\i supabase/pending-migrations/ROLLBACK_20270129004862_push_notice_id_v1.sql
DO $$ BEGIN IF to_regprocedure('public.push_notice_id_v1(uuid)') IS NOT NULL OR (SELECT count(*) FROM public.notifications)<>103
 OR (SELECT count(*) FROM private.notification_push_outbox_v1)<>1 THEN RAISE EXCEPTION 'rollback'; END IF; END $$;
\echo PASS own older notification, wrong actor, reassignment, edit, early open, retired, no mark, rollback
`);