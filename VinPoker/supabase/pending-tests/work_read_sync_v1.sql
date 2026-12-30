\set ON_ERROR_STOP on
-- Fresh disposable PG17 socket only. Requires wal_level=logical for the companion race test.
DO $$ BEGIN
 IF current_database()<>'test_work_sync' OR to_regclass('public.clubs') IS NOT NULL
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
\ir task_recipient_v2.sql
\ir ../pending-migrations/20270129004853_work_read_sync_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.work_send_v1(u(1),'notice','A second',u(900));
SET test.actor='00000000-0000-4000-8000-000000000012';
SELECT public.work_send_v1(u(2),'notice','Other club',u(901));
RESET ROLE;
-- Join both clubs after the announcements, so there is no signal row for this actor yet.
INSERT INTO public.staff VALUES(u(80),u(81),u(1),'New','active',null,'service'),
 (u(82),u(81),u(2),'New','active',null,'service');
SELECT seq AS b FROM private.work_message_v1 WHERE request=u(901) \gset
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000081';
SELECT public.work_seen_v1(u(2),'notice',:b);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.work_chat_signal_v1)<>1
 OR NOT EXISTS(SELECT FROM public.work_chat_signal_v1 WHERE actor=u(81) AND club_id=u(2))
 THEN RAISE EXCEPTION 'first read did not signal'; END IF;
 IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) r
   WHERE r->>'key'='notice' AND r->>'unread'='2') THEN RAISE EXCEPTION 'club scope'; END IF;
END $$;
RESET ROLE;
UPDATE public.staff SET status='inactive' WHERE id=u(82);
SET ROLE authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT FROM public.work_chat_signal_v1) THEN RAISE EXCEPTION 'retired staff signal'; END IF;
 BEGIN PERFORM public.work_inbox_v1(u(2)); RAISE EXCEPTION 'retired staff'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
\echo PASS first signal and removal
