\set ON_ERROR_STOP on
\ir chat_reports_v1.sql
CREATE TYPE public.app_role AS ENUM ('player','club_admin','super_admin','cashier');
CREATE TABLE public.user_roles(id uuid PRIMARY KEY,user_id uuid NOT NULL,role public.app_role NOT NULL,UNIQUE(user_id,role));
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
INSERT INTO public.user_roles VALUES(u(50),u(5),'super_admin'),(u(60),u(6),'club_admin'),(u(70),u(7),'cashier');
\ir ../pending-migrations/20270129004855_chat_moderation_v1.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 BEGIN PERFORM chat_report_page_v1(u(6)); RAISE EXCEPTION 'role alone'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM set_chat_moderator_v1(u(5),u(6),true); RAISE EXCEPTION 'spoof'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000005';
DO $$ BEGIN
 IF jsonb_array_length(chat_report_page_v1(u(5)))<>3 THEN RAISE EXCEPTION 'super'; END IF;
 BEGIN PERFORM set_chat_moderator_v1(u(5),u(7),true); RAISE EXCEPTION 'cashier'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_chat_moderator_v1(u(5),u(6),true);
 PERFORM set_chat_moderator_v1(u(5),u(6),true);
END $$;
SET test.actor='00000000-0000-4000-8000-000000000006';
DO $$ DECLARE page jsonb:=chat_report_page_v1(u(6)); BEGIN
 IF jsonb_array_length(page)<>3 OR (page->0) ?| ARRAY['thread','reporter','content','attachment_url']
 OR jsonb_array_length(chat_report_page_v1(u(6),(page->0->>'reported_at')::timestamptz,(page->0->>'receipt')::uuid))<>2
 THEN RAISE EXCEPTION 'scope or paging'; END IF;
 BEGIN PERFORM * FROM chat_reports_v1; RAISE EXCEPTION 'table read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM set_chat_moderator_v1(u(6),u(7),true); RAISE EXCEPTION 'delegate'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.user_roles SET role='player' WHERE id=u(60);
UPDATE public.user_roles SET role='club_admin' WHERE id=u(60);
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM chat_report_page_v1(u(6)); RAISE EXCEPTION 'role revival'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000005';
SELECT set_chat_moderator_v1(u(5),u(6),true);
SELECT set_chat_moderator_v1(u(5),u(6),false);
SET test.actor='00000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 BEGIN PERFORM chat_report_page_v1(u(6)); RAISE EXCEPTION 'revocation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
-- Set -v race_windows=1 from VinPoker to run the Windows two-session fixture.
\if :{?race_windows}
\! pwsh.exe -NoProfile -File supabase/pending-tests/chat_moderation_race_v1.ps1
\if :SHELL_ERROR
 DO $$ BEGIN RAISE EXCEPTION 'race failed'; END $$;
\endif
\endif
\ir ../pending-migrations/ROLLBACK_20270129004855_chat_moderation_v1.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM private.retired_chat_moderators_4855)<>2 OR (SELECT count(receipt) FROM chat_reports_v1)<>3
 OR to_regprocedure('public.chat_report_page_v1(uuid,timestamptz,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
\echo PASS super, explicit moderator, replay, cursor, actor, revocation, role loss, rollback
