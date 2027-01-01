\set ON_ERROR_STOP on
-- Only after chat_media_links_v1.sql and its race test.
DO $$ BEGIN
 IF current_database()<>'test_media_links' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;
SET ROLE postgres;
INSERT INTO chat_group_members VALUES(u(20),u(2));
UPDATE chat_groups SET deleted_at=now() WHERE id=u(20);
SET ROLE authenticated;
SELECT set_config('test.actor',u(2)::text,false);
DO $$ BEGIN
 IF EXISTS(SELECT FROM storage.objects WHERE name LIKE '%.pdf') THEN RAISE EXCEPTION 'closed group'; END IF;
END $$;
SET ROLE postgres;
UPDATE chat_groups SET deleted_at=NULL WHERE id=u(20);
\ir ../pending-migrations/ROLLBACK_20270129004858_chat_media_links_v1.sql
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects)<>2 OR EXISTS(SELECT FROM storage.objects WHERE split_part(name,'/',2) IN ('dm','groups'))
 THEN RAISE EXCEPTION 'rollback isolation'; END IF;
 PERFORM set_config('test.actor',u(1)::text,true);
 BEGIN
  INSERT INTO storage.objects VALUES('chat-private-v1',path('dm',10,'another.png'));
  RAISE EXCEPTION 'upload during quarantine';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM storage.objects)<>7 THEN RAISE EXCEPTION 'objects lost'; END IF;
END $$;
