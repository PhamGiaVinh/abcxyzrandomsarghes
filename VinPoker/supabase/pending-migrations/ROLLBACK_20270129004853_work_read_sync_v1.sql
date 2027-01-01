-- Pending after 4835. Stop work chat clients before rollback. Keep all read cursors.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF
 NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.work_seen_v1(uuid,text,bigint)'::regprocedure
   AND prosecdef AND provolatile='v'
   AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')='554de561904468eeabe3d19fb56b05c7e0024678d8da421ca43cede1a21a60e2'
   AND has_function_privilege('authenticated',oid,'EXECUTE')
   AND NOT has_function_privilege('anon',oid,'EXECUTE'))
 OR NOT EXISTS(SELECT FROM pg_policy p JOIN pg_class c ON p.polrelid=c.oid
   WHERE c.oid='public.work_chat_signal_v1'::regclass AND c.relrowsecurity
   AND p.polname='own_signal' AND p.polpermissive AND p.polcmd='r')
 THEN RAISE EXCEPTION 'work_signal_catalog_drift'; END IF;
END $$;
DROP POLICY active_work_signal_v1 ON public.work_chat_signal_v1;
DROP FUNCTION private.work_signal_member_v1(uuid);
CREATE OR REPLACE FUNCTION public.work_seen_v1(p_club uuid,p_key text,p_seq bigint) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); r text;n bigint;
BEGIN
 SELECT room INTO r FROM private.work_rooms_v1(p_club,a) WHERE key=p_key;
 IF r IS NULL OR NOT EXISTS(SELECT FROM private.work_message_v1 WHERE club_id=p_club AND room=r AND seq=p_seq)
 THEN RAISE insufficient_privilege; END IF;
 INSERT INTO private.work_read_v1 AS m(club_id,room,actor,seen) VALUES(p_club,r,a,p_seq)
 ON CONFLICT(club_id,room,actor) DO UPDATE SET seen=excluded.seen WHERE m.seen<excluded.seen RETURNING seen INTO n;
 IF FOUND THEN
  UPDATE public.work_chat_signal_v1 SET nonce=gen_random_uuid() WHERE club_id=p_club AND actor=a;
 ELSE
  SELECT seen INTO n FROM private.work_read_v1 WHERE club_id=p_club AND room=r AND actor=a;
 END IF;
 RETURN n;
END $$;
COMMIT;
