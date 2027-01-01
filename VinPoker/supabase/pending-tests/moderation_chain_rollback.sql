\set ON_ERROR_STOP on
-- Disposable test_chat_reports only. The included fixture rolls back 4856.
-- Include race_windows to leave an active delegation after concurrent writes.
\ir moderator_access_v2.sql

-- Stop all clients and retire delegations before removing 4855.
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000005';
SELECT public.set_chat_moderator_v1(u(5),u(6),false);
SET test.actor='00000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 BEGIN
   PERFORM public.chat_report_page_v1(u(6));
   RAISE EXCEPTION 'revoked reader';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;

CREATE TEMP TABLE expected_reports AS TABLE public.chat_reports_v1;
CREATE TEMP TABLE expected_grants AS TABLE private.chat_moderators_v1;
DO $$ BEGIN
 IF (SELECT count(*) FROM expected_reports)<>3 OR NOT EXISTS(SELECT FROM expected_grants)
 OR EXISTS(SELECT FROM expected_grants WHERE retired_at IS NULL)
 THEN RAISE EXCEPTION 'incomplete rollback fixture'; END IF;
END $$;

\ir ../pending-migrations/ROLLBACK_20270129004855_chat_moderation_v1.sql
\ir ../pending-migrations/ROLLBACK_20270129004854_chat_reports_v1.sql

DO $$ DECLARE client text; BEGIN
 IF to_regprocedure('public.chat_report_page_v1(uuid,timestamptz,uuid)') IS NOT NULL
 OR to_regprocedure('public.set_chat_moderator_v1(uuid,uuid,boolean)') IS NOT NULL
 OR to_regprocedure('public.set_chat_moderator_v2(uuid,uuid,boolean,uuid)') IS NOT NULL
 OR to_regprocedure('public.report_chat_message_v1(uuid,text,uuid,uuid,text)') IS NOT NULL
 OR to_regclass('public.chat_reports_v1') IS NOT NULL
 OR EXISTS(TABLE expected_reports EXCEPT ALL TABLE private.chat_reports_retired_4854)
 OR EXISTS(TABLE private.chat_reports_retired_4854 EXCEPT ALL TABLE expected_reports)
 OR EXISTS(TABLE expected_grants EXCEPT ALL TABLE private.retired_chat_moderators_4855)
 OR EXISTS(TABLE private.retired_chat_moderators_4855 EXCEPT ALL TABLE expected_grants)
 THEN RAISE EXCEPTION 'moderation history or endpoint mismatch'; END IF;
 FOREACH client IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF has_any_column_privilege(client,'private.chat_reports_retired_4854','SELECT,INSERT,UPDATE')
   OR has_any_column_privilege(client,'private.retired_chat_moderators_4855','SELECT,INSERT,UPDATE')
   THEN RAISE EXCEPTION 'archived history available to %',client; END IF;
 END LOOP;
END $$;
\echo PASS full moderation rollback preserves exact receipts and delegation history
