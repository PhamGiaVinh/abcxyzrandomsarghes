\set ON_ERROR_STOP on
-- Fresh local test_work_sync only. The first fixture checks the database and access removal.
\ir work_read_sync_v1.sql
\ir ../migrations/20270129004865_work_reply_v1.sql
\ir ../migrations/20270129004867_work_unread_boundary_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT count(public.work_send_v1(u(1),'notice','Shift '||i,u(20000+i))) FROM generate_series(1,123) i;
DO $$ BEGIN
 IF (public.work_page_v1(u(1),'notice')->0->'first_unread') IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'own posts'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000081';
DO $$ DECLARE p jsonb; older jsonb; oldest jsonb; head bigint; BEGIN
 p:=public.work_page_v2(u(1),'notice');
 older:=public.work_page_v1(u(1),'notice',(p->0->>'seq')::bigint);
 oldest:=public.work_page_v2(u(1),'notice',(older->0->>'seq')::bigint);
 head:=(oldest->0->>'seq')::bigint;
 IF jsonb_array_length(p)<>60 OR jsonb_array_length(oldest)<>5
 OR (p->0->>'first_unread')::bigint IS DISTINCT FROM head
 OR (older->0->>'first_unread')::bigint IS DISTINCT FROM head
 OR NOT EXISTS (SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) x
 WHERE x->>'key'='notice' AND x->>'unread'='125') THEN RAISE EXCEPTION 'start and no write'; END IF;
 PERFORM public.work_seen_v1(u(1),'notice',head);
 IF (public.work_page_v2(u(1),'notice')->0->>'first_unread')::bigint
 IS DISTINCT FROM (oldest->1->>'seq')::bigint THEN RAISE EXCEPTION 'next incoming'; END IF;
 PERFORM public.work_seen_v1(u(1),'notice',(p->-1->>'seq')::bigint);
 PERFORM public.work_seen_v1(u(1),'notice',head);
 IF public.work_page_v1(u(1),'notice')->0->'first_unread' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'older device rewind'; END IF;
 BEGIN PERFORM public.work_page_v2(u(2),'notice'); RAISE EXCEPTION 'inactive club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\ir ../pending-migrations/ROLLBACK_20270129004867_work_unread_boundary_v1.sql
SET ROLE authenticated;
DO $$ BEGIN
 IF public.work_page_v2(u(1),'notice')->0 ? 'first_unread'
 OR NOT EXISTS (SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) x
 WHERE x->>'key'='notice' AND x->>'unread'='0') THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
RESET ROLE;
\echo PASS first unread, 125 rows, stale device, isolation, rollback
