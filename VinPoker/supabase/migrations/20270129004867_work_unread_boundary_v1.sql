-- After 4865. Both page versions share the authorized work room query. No cursor writes.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004867') OR
 NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.work_page_v1(uuid,text,bigint)'::regprocedure
   AND prosecdef AND provolatile='s'
   AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')='0917e9f276d3ff61ecb92e57a93433256aff2e022056b21d0a38816c7ed7d402'
   AND has_function_privilege('authenticated',oid,'EXECUTE')
   AND NOT has_function_privilege('anon',oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'work_page_catalog_drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.work_page_v1(p_club uuid,p_key text,p_before bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();r text; boundary bigint;
BEGIN
 SELECT room INTO r FROM private.work_rooms_v1(p_club,a) WHERE key=p_key;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 -- Same snapshot as the messages. The inbox count may already be stale.
 SELECT m.seq INTO boundary FROM private.work_message_v1 m
 WHERE m.club_id=p_club AND m.room=r AND m.sender<>a
 AND m.seq>coalesce((SELECT mark.seen FROM private.work_read_v1 mark
                     WHERE mark.club_id=p_club AND mark.room=r AND mark.actor=a),0)
 ORDER BY m.seq LIMIT 1;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY seq),'[]') FROM (
  SELECT m.seq,boundary AS first_unread,m.body,m.sent_at,m.sender=a AS mine,CASE WHEN m.sender=a THEN m.request END AS request,
   (SELECT min(full_name) FROM private.work_roster_v1 WHERE club_id=p_club AND user_id=m.sender) AS name
  FROM private.work_message_v1 m WHERE m.club_id=p_club AND m.room=r AND (p_before IS NULL OR m.seq<p_before)
  ORDER BY m.seq DESC LIMIT 60) page);
END $$;
COMMIT;
