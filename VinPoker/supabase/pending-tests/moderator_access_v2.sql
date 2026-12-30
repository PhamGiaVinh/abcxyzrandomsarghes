\set ON_ERROR_STOP on
\ir chat_reports_v1.sql
CREATE TYPE public.app_role AS ENUM ('player','club_admin','super_admin','cashier');
CREATE TABLE public.user_roles(id uuid PRIMARY KEY,user_id uuid NOT NULL,role public.app_role NOT NULL,UNIQUE(user_id,role));
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
INSERT INTO public.user_roles VALUES(u(50),u(5),'super_admin'),(u(60),u(6),'club_admin'),(u(70),u(7),'cashier');
\ir ../pending-migrations/20270129004855_chat_moderation_v1.sql
\ir ../pending-migrations/20270129004856_moderator_access_v2.sql
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000006';
DO $$ BEGIN
 BEGIN PERFORM moderator_access_v2(u(6),u(5)); RAISE EXCEPTION 'ordinary admin'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM moderator_access_v2(u(5),u(6)); RAISE EXCEPTION 'actor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000005';
DO $$ DECLARE a jsonb:=moderator_access_v2(u(5),u(6)); b jsonb; c jsonb; BEGIN
 BEGIN PERFORM set_chat_moderator_v1(u(5),u(6),true); RAISE EXCEPTION 'legacy'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM moderator_access_v2(u(5),u(7)); RAISE EXCEPTION 'cashier'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 b:=set_chat_moderator_v2(u(5),u(6),true,(a->>'revision')::uuid);
 IF NOT (b->>'enabled')::boolean OR a=b THEN RAISE EXCEPTION 'grant'; END IF;
 BEGIN PERFORM set_chat_moderator_v2(u(5),u(6),true,(a->>'revision')::uuid); RAISE EXCEPTION 'retry'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 c:=set_chat_moderator_v2(u(5),u(6),false,(b->>'revision')::uuid);
 IF (c->>'enabled')::boolean OR a=c THEN RAISE EXCEPTION 'revoke'; END IF;
 BEGIN PERFORM set_chat_moderator_v2(u(5),u(6),true,(a->>'revision')::uuid); RAISE EXCEPTION 'ABA'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END $$;
SELECT moderator_access_v2(u(5),u(6))->>'revision' AS oldrev \gset
RESET ROLE;
UPDATE public.user_roles SET role='player' WHERE id=u(60);
UPDATE public.user_roles SET role='club_admin' WHERE id=u(60);
SET ROLE authenticated;
SELECT set_config('test.prior', :'oldrev',false);
DO $$ BEGIN
 BEGIN PERFORM set_chat_moderator_v2(u(5),u(6),true,current_setting('test.prior')::uuid); RAISE EXCEPTION 'reappointment'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END $$;
RESET ROLE;
\if :{?race_windows}
\! pwsh.exe -NoProfile -File supabase/pending-tests/moderator_access_race_v2.ps1
\if :SHELL_ERROR
 DO $$ BEGIN RAISE EXCEPTION 'race failed'; END $$;
\endif
\endif
\ir ../pending-migrations/ROLLBACK_20270129004856_moderator_access_v2.sql
DO $$ BEGIN
 IF NOT has_function_privilege('authenticated','public.set_chat_moderator_v1(uuid,uuid,boolean)','EXECUTE')
 OR to_regprocedure('public.moderator_access_v2(uuid,uuid)') IS NOT NULL OR (SELECT count(*) FROM private.chat_moderators_v1)<1
 THEN RAISE EXCEPTION 'rollback'; END IF;
END $$;
\echo PASS moderator access, replay, stale, rollback
