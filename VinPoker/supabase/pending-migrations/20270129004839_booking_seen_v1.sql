-- Depends on 4833 and 4838. A shared club timestamp cannot identify individual readers.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004839')
 OR to_regclass('private.booking_seen_v1') IS NOT NULL
 OR to_regprocedure('public.booking_support_queue_v1(uuid)') IS NULL
 OR to_regprocedure('public.chat_inbox_summary_v1(boolean)') IS NULL
 OR to_regprocedure('private.booking_access_v1(uuid,uuid)') IS NULL
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.booking_chats'::regclass)
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.chat_messages'::regclass)
 THEN RAISE EXCEPTION 'booking_seen_catalog'; END IF;
END $$;

CREATE TABLE private.booking_seen_v1 (
 actor uuid NOT NULL, club_id uuid NOT NULL, chat_id uuid NOT NULL, message_id uuid NOT NULL,
 seen_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 PRIMARY KEY(actor,club_id,chat_id,message_id)
);
ALTER TABLE private.booking_seen_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.booking_seen_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.booking_mark_seen_v1(p_actor uuid,p_club uuid,p_chat uuid,p_messages uuid[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); guest uuid;
BEGIN
 IF a IS NULL OR p_actor IS DISTINCT FROM a OR cardinality(p_messages) IS NULL
   OR cardinality(p_messages) NOT BETWEEN 1 AND 60 THEN RAISE insufficient_privilege; END IF;
 SELECT b.player_id INTO guest FROM public.booking_chats b
 JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
 WHERE b.id=p_chat AND b.club_id=p_club AND b.status='open'
   AND (b.player_id=a OR private.booking_access_v1(b.club_id,a)) FOR SHARE OF b;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF EXISTS(SELECT FROM unnest(p_messages) x WHERE NOT EXISTS (
   SELECT FROM public.chat_messages m WHERE m.id=x AND m.chat_id=p_chat
   AND CASE WHEN guest=a THEN m.sender_id IS DISTINCT FROM a ELSE m.sender_id=guest END
 )) THEN RAISE insufficient_privilege; END IF;
 INSERT INTO private.booking_seen_v1(actor,club_id,chat_id,message_id)
 SELECT DISTINCT a,p_club,p_chat,x FROM unnest(p_messages) x ORDER BY x
 ON CONFLICT DO NOTHING;
 RETURN true;
END $$;

-- No message bodies. Operators count guest messages only. Never consult the shared club clock.
CREATE FUNCTION public.booking_unread_counts_v1(p_club uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(b.id,(
    SELECT count(*) FROM public.chat_messages m WHERE m.chat_id=b.id
    AND CASE WHEN b.player_id=auth.uid() THEN m.sender_id IS DISTINCT FROM auth.uid()
             ELSE m.sender_id=b.player_id END
    AND NOT EXISTS(SELECT FROM private.booking_seen_v1 s WHERE s.actor=auth.uid()
      AND s.club_id=b.club_id AND s.chat_id=b.id AND s.message_id=m.id)
  )), '{}'::jsonb)
 FROM public.booking_chats b JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
 WHERE auth.uid() IS NOT NULL AND (p_club IS NULL OR b.club_id=p_club)
   AND b.status='open' AND b.archived_at IS NULL
   AND (b.player_id=auth.uid() OR private.booking_access_v1(b.club_id,auth.uid()))
$$;

CREATE FUNCTION public.booking_support_queue_v2(p_club uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE q jsonb:=public.booking_support_queue_v1(p_club);
 counts jsonb:=public.booking_unread_counts_v1(p_club);
BEGIN
 RETURN jsonb_set(q,'{items}',(SELECT coalesce(jsonb_agg(
   item||jsonb_build_object('unread',coalesce((counts->>(item->>'id'))::bigint,0)) ORDER BY pos),'[]')
   FROM jsonb_array_elements(q->'items') WITH ORDINALITY AS x(item,pos)));
END $$;

-- Preserve caller RLS on the personal inbox. Delegated operators use the scoped support queue.
CREATE FUNCTION public.chat_inbox_summary_v2(p_previews boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE base jsonb:=public.chat_inbox_summary_v1(p_previews);
 counts jsonb:=public.booking_unread_counts_v1();
BEGIN
 RETURN jsonb_set(base,'{threads}',(
   WITH prior AS (SELECT value AS item FROM jsonb_array_elements(base->'threads')),
   items AS (
     SELECT item FROM prior WHERE item->>'space'<>'booking'
     UNION ALL
     SELECT item||jsonb_build_object('unread',coalesce((counts->>(item->>'id'))::bigint,0))
     FROM prior WHERE p_previews AND item->>'space'='booking'
     UNION ALL
     SELECT jsonb_build_object('space','booking','id',b.id,'latest',null,'unread',v.n::bigint)
     FROM jsonb_each_text(counts) AS v(id,n) JOIN public.booking_chats b ON b.id=v.id::uuid
     WHERE NOT coalesce(p_previews,false) AND v.n::bigint>0
   ) SELECT coalesce(jsonb_agg(item),'[]') FROM items
 ));
END $$;
REVOKE ALL ON FUNCTION public.booking_mark_seen_v1(uuid,uuid,uuid,uuid[]),
 public.booking_unread_counts_v1(uuid),public.booking_support_queue_v2(uuid),public.chat_inbox_summary_v2(boolean)
 FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_mark_seen_v1(uuid,uuid,uuid,uuid[]),
 public.booking_unread_counts_v1(uuid),public.booking_support_queue_v2(uuid),public.chat_inbox_summary_v2(boolean)
 TO authenticated;
COMMIT;
