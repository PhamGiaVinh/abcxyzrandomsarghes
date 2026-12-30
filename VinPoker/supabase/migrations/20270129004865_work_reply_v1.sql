-- Depends on 4835. Only message IDs are persisted. Never copy a quoted body into a reply.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004865')
 OR to_regclass('private.work_reply_v1') IS NOT NULL
 OR EXISTS(
  SELECT FROM (VALUES
   ('public.work_send_v1(uuid,text,text,uuid)'::regprocedure,'ef968a5877990911872f87719f608549c6d6514c25be50bfd8404c1b4e35d150'),
   ('public.work_page_v1(uuid,text,bigint)'::regprocedure,'0917e9f276d3ff61ecb92e57a93433256aff2e022056b21d0a38816c7ed7d402'),
   ('private.work_rooms_v1(uuid,uuid)'::regprocedure,'3069033823895f4d061ad99542dc572a6c103fd5e636d680f4f83d86f1c28061')
  ) AS expected(fn,digest) JOIN pg_proc p ON p.oid=expected.fn
  WHERE encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')<>expected.digest
 )
 THEN RAISE EXCEPTION 'work_reply_catalog_drift'; END IF;
END $$;
CREATE TABLE private.work_reply_v1(
 message_seq bigint PRIMARY KEY REFERENCES private.work_message_v1(seq),
 source_seq bigint NOT NULL REFERENCES private.work_message_v1(seq),
 CHECK(source_seq<message_seq)
);
CREATE INDEX work_reply_source_v1 ON private.work_reply_v1(source_seq);
ALTER TABLE private.work_reply_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.work_reply_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.work_reply_v1(p_club uuid,p_key text,p_body text,p_request uuid,p_source bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); r text; n bigint; prior bigint;
BEGIN
 SELECT room INTO r FROM private.work_rooms_v1(p_club,a) WHERE key=p_key AND writable;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 -- Same lock as work_send_v1. Revalidate room and source after waiting.
 PERFORM pg_advisory_xact_lock(hashtextextended('work:'||p_club::text,0));
 IF NOT EXISTS(
  SELECT FROM private.work_rooms_v1(p_club,a) x JOIN private.work_message_v1 m
  ON m.club_id=p_club AND m.room=x.room AND m.seq=p_source
  WHERE x.key=p_key AND x.room=r AND x.writable
 ) THEN RAISE insufficient_privilege; END IF;
 SELECT seq INTO prior FROM private.work_message_v1 WHERE sender=a AND request=p_request;
 IF FOUND AND NOT EXISTS(SELECT FROM private.work_reply_v1 WHERE message_seq=prior AND source_seq=p_source)
 THEN RAISE invalid_parameter_value; END IF;
 -- Delegate body validation, exact replay, authorization and signal delivery to the original writer.
 n:=public.work_send_v1(p_club,p_key,p_body,p_request);
 IF prior IS NULL THEN
  INSERT INTO private.work_reply_v1(message_seq,source_seq) VALUES(n,p_source);
 END IF;
 RETURN n;
END $$;

CREATE FUNCTION public.work_page_v2(p_club uuid,p_key text,p_before bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); page jsonb;
BEGIN
 page:=public.work_page_v1(p_club,p_key,p_before);
 RETURN (
  SELECT coalesce(jsonb_agg(item||jsonb_build_object('reply',
   CASE WHEN src.seq IS NOT NULL THEN jsonb_build_object(
    'seq',src.seq,'body',left(src.body,160),'mine',src.sender=a,
    'name',(SELECT min(full_name) FROM private.work_roster_v1 WHERE club_id=p_club AND user_id=src.sender)
   ) END) ORDER BY position_in_page),'[]'::jsonb)
  FROM jsonb_array_elements(page) WITH ORDINALITY AS rows(item,position_in_page)
  LEFT JOIN private.work_reply_v1 link ON link.message_seq=(item->>'seq')::bigint
  LEFT JOIN private.work_message_v1 msg ON msg.seq=link.message_seq AND msg.club_id=p_club
  LEFT JOIN private.work_message_v1 src ON src.seq=link.source_seq AND src.club_id=p_club AND src.room=msg.room
 );
END $$;
REVOKE ALL ON FUNCTION public.work_reply_v1(uuid,text,text,uuid,bigint),public.work_page_v2(uuid,text,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.work_reply_v1(uuid,text,text,uuid,bigint),public.work_page_v2(uuid,text,bigint) TO authenticated;
COMMIT;
