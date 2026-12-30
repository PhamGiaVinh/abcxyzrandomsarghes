\set ON_ERROR_STOP on
-- After chat_reports_v1.sql and the concurrent replay check.
DO $$ BEGIN
 IF current_database()<>'test_chat_reports'
 OR (SELECT count(*) FROM public.chat_reports_v1)<>4
 OR (SELECT count(*) FROM public.chat_reports_v1 WHERE message=u(24) AND reporter=u(1)
      AND reason='privacy' AND reported_user=u(2))<>1
 THEN RAISE EXCEPTION 'expected exactly one race receipt'; END IF;
END $$;
\ir ../pending-migrations/ROLLBACK_20270129004854_chat_reports_v1.sql
DO $$ BEGIN
 IF to_regprocedure('public.report_chat_message_v1(uuid,text,uuid,uuid,text)') IS NOT NULL
 OR to_regclass('public.chat_reports_v1') IS NOT NULL
 OR has_any_column_privilege('authenticated','private.chat_reports_retired_4854','INSERT,SELECT,UPDATE')
 OR (SELECT count(*) FROM private.chat_reports_retired_4854)<>4
 OR (SELECT count(*) FROM public.direct_messages)<>5 OR (SELECT count(*) FROM public.chat_group_messages)<>3
 THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
\echo PASS one concurrent receipt, retained history and rollback
