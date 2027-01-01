-- Stale identities and stale task versions need user intervention, not transaction retries.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
CREATE TABLE private.task_conflicts_4869(signature text PRIMARY KEY, original text NOT NULL, installed text NOT NULL);
REVOKE ALL ON private.task_conflicts_4869 FROM PUBLIC,anon,authenticated;
DO $patch$
DECLARE r record; src text; needle text; dst text;
BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004869')
 THEN RAISE EXCEPTION 'task_conflict_version'; END IF;
 FOR r IN SELECT * FROM (VALUES
  ('private.task_recipient_v2(uuid,uuid,uuid,text)',true),
  ('public.club_task_create_v2(uuid,uuid,uuid,text,text,uuid,timestamptz,text,uuid,boolean,text,bigint)',true),
  ('public.club_task_act_v2(uuid,uuid,int,text,uuid,uuid,uuid,text,text)',true),
  ('public.club_task_act_v1(uuid,uuid,int,text,uuid,uuid,text)',false)
 ) AS targets(sig,recipient) LOOP
  SELECT pg_get_functiondef(oid) INTO STRICT src FROM pg_proc
   WHERE oid=r.sig::regprocedure AND proowner='postgres'::regrole AND prosecdef;
  needle:=CASE WHEN r.recipient THEN $s$RAISE serialization_failure USING MESSAGE='task_recipient_changed';$s$
               ELSE 'RAISE serialization_failure;' END;
  IF length(src)-length(replace(src,needle,''))<>length(needle)
  THEN RAISE EXCEPTION 'task_conflict_drift %',r.sig; END IF;
  dst:=replace(src,needle,format($s$RAISE SQLSTATE 'PGRST' USING
   MESSAGE='{"code":"40001","message":"%s","details":null,"hint":null}',
   DETAIL='{"status":409,"headers":{}}';$s$,
   CASE WHEN r.recipient THEN 'task_recipient_changed' ELSE 'task_revision_changed' END));
  EXECUTE dst;
  INSERT INTO private.task_conflicts_4869 VALUES(r.sig,src,pg_get_functiondef(r.sig::regprocedure));
 END LOOP;
END $patch$;
COMMIT;
