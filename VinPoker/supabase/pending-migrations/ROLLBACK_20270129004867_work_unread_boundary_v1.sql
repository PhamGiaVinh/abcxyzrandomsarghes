-- Restore the original page before rolling back 4865. No cursor writes.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.work_page_v1(uuid,text,bigint)'::regprocedure
   AND prosecdef AND provolatile='s'
   AND encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')='fbfb5d1d61c5db6accca37b7966cd80d833f2e3fc0a1bdf54672c7a91896a511'
   AND has_function_privilege('authenticated',oid,'EXECUTE')
   AND NOT has_function_privilege('anon',oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'work_page_catalog_drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.work_page_v1(p_club uuid,p_key text,p_before bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();r text;
BEGIN
 SELECT room INTO r FROM private.work_rooms_v1(p_club,a) WHERE key=p_key;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(page) ORDER BY seq),'[]') FROM (
  SELECT m.seq,m.body,m.sent_at,m.sender=a AS mine,CASE WHEN m.sender=a THEN m.request END AS request,
   (SELECT min(full_name) FROM private.work_roster_v1 WHERE club_id=p_club AND user_id=m.sender) AS name
  FROM private.work_message_v1 m WHERE m.club_id=p_club AND m.room=r AND (p_before IS NULL OR m.seq<p_before)
  ORDER BY m.seq DESC LIMIT 60) page);
END $$;
COMMIT;
