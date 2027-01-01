-- Depends on 4834. Private messages never enter the replication publication.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004835')
 OR to_regclass('private.task_people_v1') IS NULL
 OR NOT EXISTS(SELECT FROM pg_publication WHERE pubname='supabase_realtime' AND NOT puballtables)
 THEN RAISE EXCEPTION 'work_chat_catalog'; END IF;
END $$;
CREATE TABLE private.work_message_v1(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,club_id uuid NOT NULL,room text NOT NULL,
 sender uuid NOT NULL,request uuid NOT NULL,body text NOT NULL,sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(sender,request)
);
CREATE INDEX work_room_v1 ON private.work_message_v1(club_id,room,seq);
CREATE TABLE private.work_read_v1(
 club_id uuid,room text,actor uuid,seen bigint NOT NULL,PRIMARY KEY(club_id,room,actor)
);
ALTER TABLE private.work_message_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.work_read_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.work_message_v1,private.work_read_v1 FROM PUBLIC,anon,authenticated;
CREATE TABLE public.work_chat_signal_v1(
 club_id uuid,actor uuid,nonce uuid NOT NULL DEFAULT gen_random_uuid(),PRIMARY KEY(club_id,actor)
);
ALTER TABLE public.work_chat_signal_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_chat_signal_v1 FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.work_chat_signal_v1 TO authenticated;
CREATE POLICY own_signal ON public.work_chat_signal_v1 FOR SELECT TO authenticated USING(actor=(SELECT auth.uid()));
ALTER PUBLICATION supabase_realtime ADD TABLE public.work_chat_signal_v1;

CREATE VIEW private.work_roster_v1 AS
 SELECT club_id,user_id,dept,full_name FROM private.task_people_v1
 UNION ALL SELECT id,owner_id,'owner',name FROM public.clubs WHERE owner_id IS NOT NULL;
REVOKE ALL ON private.work_roster_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.work_rooms_v1(c uuid,a uuid)
RETURNS TABLE(key text,room text,label text,writable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH members AS MATERIALIZED (SELECT * FROM private.work_roster_v1 WHERE club_id=c),
 me AS (SELECT * FROM members WHERE user_id=a)
 SELECT 'notice','notice','notice',EXISTS(SELECT FROM me WHERE dept='owner') WHERE EXISTS(SELECT FROM me)
 UNION ALL
 SELECT DISTINCT 'dept:'||m.dept,'dept:'||m.dept,m.dept,true FROM members m
 WHERE m.dept<>'owner' AND EXISTS(SELECT FROM me WHERE dept IN ('owner',m.dept))
 UNION ALL
 SELECT 'dm:'||m.user_id,'pair:'||least(a,m.user_id)||':'||greatest(a,m.user_id),min(m.full_name),true
 FROM members m WHERE m.user_id<>a AND EXISTS(SELECT FROM me) GROUP BY m.user_id
$$;
REVOKE ALL ON FUNCTION private.work_rooms_v1(uuid,uuid) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.work_inbox_v1(p_club uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();v jsonb;
BEGIN
 SELECT jsonb_agg(jsonb_build_object('key',r.key,'label',r.label,'writable',r.writable,
   'canAssign',EXISTS(SELECT FROM private.task_people_v1 u WHERE u.club_id=p_club AND private.task_manager_v1(p_club,u.dept,a)),
   'last',latest.body,'at',latest.sent_at,'unread',(SELECT count(*) FROM private.work_message_v1 m
     WHERE m.club_id=p_club AND m.room=r.room AND m.sender<>a AND m.seq>coalesce(mark.seen,0)))
   ORDER BY latest.seq DESC NULLS LAST,r.key)
 INTO v FROM private.work_rooms_v1(p_club,a) r
 LEFT JOIN private.work_read_v1 mark ON mark.club_id=p_club AND mark.room=r.room AND mark.actor=a
 LEFT JOIN LATERAL (SELECT seq,left(body,100) body,sent_at FROM private.work_message_v1
   WHERE club_id=p_club AND room=r.room ORDER BY seq DESC LIMIT 1) latest ON true;
 IF v IS NULL THEN RAISE insufficient_privilege; END IF;
 RETURN v;
END $$;

CREATE FUNCTION public.work_page_v1(p_club uuid,p_key text,p_before bigint DEFAULT NULL) RETURNS jsonb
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
CREATE FUNCTION public.work_send_v1(p_club uuid,p_key text,p_body text,p_request uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); r text; prior private.work_message_v1%ROWTYPE; n bigint;
BEGIN
 IF p_request IS NULL OR coalesce(length(p_body),0) NOT BETWEEN 1 AND 4000 OR p_body !~ '[^[:space:]]' THEN RAISE invalid_parameter_value; END IF;
 SELECT room INTO r FROM private.work_rooms_v1(p_club,a) WHERE key=p_key AND writable;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('work:'||p_club::text,0));
 IF NOT EXISTS(SELECT FROM private.work_rooms_v1(p_club,a) WHERE room=r AND writable) THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO prior FROM private.work_message_v1 WHERE sender=a AND request=p_request;
 IF FOUND THEN
  IF (prior.club_id,prior.room,prior.body) IS DISTINCT FROM (p_club,r,p_body) THEN RAISE invalid_parameter_value; END IF;
  RETURN prior.seq;
 END IF;
 INSERT INTO private.work_message_v1(club_id,room,sender,request,body) VALUES(p_club,r,a,p_request,p_body) RETURNING seq INTO n;
 INSERT INTO public.work_chat_signal_v1(club_id,actor)
  SELECT DISTINCT p_club,user_id FROM private.work_roster_v1 WHERE club_id=p_club AND
   (r='notice' OR (left(r,5)='dept:' AND (dept='owner' OR 'dept:'||dept=r))
    OR (left(r,5)='pair:' AND (user_id=a OR 'dm:'||user_id=p_key)))
  ORDER BY user_id ON CONFLICT(club_id,actor) DO UPDATE SET nonce=gen_random_uuid();
 RETURN n;
END $$;
CREATE FUNCTION public.work_seen_v1(p_club uuid,p_key text,p_seq bigint) RETURNS bigint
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
CREATE TABLE private.work_task_source_v1(
 task uuid PRIMARY KEY REFERENCES private.club_task_v1(id),seq bigint NOT NULL REFERENCES private.work_message_v1(seq)
);
ALTER TABLE private.work_task_source_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.work_task_source_v1 FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.work_task_v1(p_club uuid,p_key text,p_seq bigint,p_member uuid,p_description text,
 p_request uuid,p_due timestamptz,p_priority text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid;
BEGIN
 IF NOT EXISTS(SELECT FROM private.work_rooms_v1(p_club,auth.uid()) r JOIN private.work_message_v1 m
  ON m.club_id=p_club AND m.room=r.room WHERE r.key=p_key AND m.seq=p_seq) THEN RAISE insufficient_privilege; END IF;
 t:=public.club_task_create_v1(p_club,p_member,p_description,p_request,NULL,p_due,p_priority);
 INSERT INTO private.work_task_source_v1 VALUES(t,p_seq) ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT FROM private.work_task_source_v1 WHERE task=t AND seq=p_seq) THEN RAISE invalid_parameter_value; END IF;
 RETURN t;
END $$;
REVOKE ALL ON FUNCTION public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text),public.work_inbox_v1(uuid),public.work_page_v1(uuid,text,bigint),public.work_send_v1(uuid,text,text,uuid),public.work_seen_v1(uuid,text,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.work_task_v1(uuid,text,bigint,uuid,text,uuid,timestamptz,text),public.work_inbox_v1(uuid),public.work_page_v1(uuid,text,bigint),public.work_send_v1(uuid,text,text,uuid),public.work_seen_v1(uuid,text,bigint) TO authenticated;
COMMIT;
