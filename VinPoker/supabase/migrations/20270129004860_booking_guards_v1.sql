-- Keep the support queue, scoped RPCs and Storage policy in sync. Preserve history.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004860')
 OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='tournaments' AND column_name='deleted_at')
 OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='booking_chats' AND column_name='archived_at')
 THEN RAISE EXCEPTION 'booking_guard_catalog'; END IF;
END $$;
CREATE TABLE private.booking_guards_4860(signature text PRIMARY KEY,original text NOT NULL,installed text NOT NULL);
REVOKE ALL ON private.booking_guards_4860 FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE r record; f regprocedure; src text; dst text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.booking_support_queue_v1(uuid)', $s$b.status='open'$s$, ' AND b.archived_at IS NULL AND t.deleted_at IS NULL'),
 ('public.booking_support_thread_v1(uuid,uuid,uuid)', $s$b.status='open'$s$, ' AND b.archived_at IS NULL AND t.deleted_at IS NULL'),
 ('private.booking_support_object_v1(text)', $s$b.status='open'$s$, ' AND b.archived_at IS NULL'),
 ('public.booking_unread_counts_v1(uuid)', $s$b.status='open' AND b.archived_at IS NULL$s$, ' AND t.deleted_at IS NULL'),
 ('private.booking_media_allowed_v1(text,boolean)', $s$WHEN uploading THEN b.status='open'$s$, ' AND b.archived_at IS NULL'),
 ('private.booking_guest_reply_v1()', $s$status='open' FOR UPDATE;$s$,
  $s$ AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM FROM public.tournaments t WHERE t.id=b.tournament_id AND t.club_id=b.club_id AND t.deleted_at IS NULL FOR SHARE;$s$),
 -- Recheck both rows after waits and keep them stable for the write.
 ('public.booking_support_act_v1(uuid,uuid,bigint,text,uuid,uuid,text)', $s$c.status='open' FOR UPDATE OF c$s$, ' AND c.archived_at IS NULL AND t.deleted_at IS NULL FOR UPDATE OF c FOR SHARE OF t'),
 ('public.booking_mark_seen_v1(uuid,uuid,uuid,uuid[])', $s$b.status='open'$s$, ' AND b.archived_at IS NULL AND t.deleted_at IS NULL'),
 ('public.club_task_create_v1(uuid,uuid,text,uuid,uuid,timestamptz,text)', $s$b.status='open'$s$, ' AND b.archived_at IS NULL AND r.deleted_at IS NULL FOR SHARE OF b,r')
 ) v(signature,needle,suffix) LOOP
  f:=r.signature::regprocedure;
  SELECT pg_get_functiondef(oid) INTO STRICT src FROM pg_proc WHERE oid=f AND prosecdef=(r.signature<>'private.booking_media_allowed_v1(text,boolean)') AND proowner='postgres'::regrole;
  IF (length(src)-length(replace(src,r.needle,'')))/length(r.needle)<>1
  OR (r.signature LIKE '%booking_mark_seen%' AND strpos(src,'FOR SHARE OF b;')=0)
  OR (r.signature LIKE '%booking_support_object%' AND strpos(src,'t.deleted_at IS NULL')=0)
  THEN RAISE EXCEPTION 'booking_predicate_drift %',f; END IF;
  dst:=replace(src,r.needle,replace(replace(r.needle,' FOR UPDATE OF c',''),' FOR UPDATE;','')||r.suffix);
  IF r.signature LIKE '%booking_mark_seen%' THEN dst:=replace(dst,'FOR SHARE OF b;','FOR SHARE OF b,t;'); END IF;
  EXECUTE dst;
  INSERT INTO private.booking_guards_4860 VALUES(r.signature,src,pg_get_functiondef(f));
 END LOOP;
END $patch$;
COMMIT;
