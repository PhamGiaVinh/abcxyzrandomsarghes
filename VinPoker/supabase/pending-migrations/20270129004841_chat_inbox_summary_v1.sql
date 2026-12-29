-- No new visibility grants. All joins and message reads run under the caller's RLS.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
  IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004841')
    OR to_regprocedure('public.chat_inbox_summary_v1(boolean)') IS NOT NULL
    OR EXISTS (
      SELECT FROM unnest(ARRAY['direct_chats','direct_messages','chat_group_members','chat_groups',
                              'chat_group_messages','booking_chats','chat_messages']) AS names(tab)
      WHERE NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public.'||tab) AND relrowsecurity)
    ) THEN RAISE EXCEPTION 'chat_inbox_catalog'; END IF;
END $$;

CREATE FUNCTION public.chat_inbox_summary_v1(p_previews boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid := auth.uid(); result jsonb;
BEGIN
  IF a IS NULL THEN RAISE EXCEPTION 'auth_required' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('actor',a,'threads',coalesce(jsonb_agg(to_jsonb(summary)),'[]'::jsonb))
  INTO result FROM (
    SELECT 'dm' AS space, d.id AS id,
      (SELECT count(*) FROM public.direct_messages m
        WHERE m.chat_id=d.id AND m.sender_id IS DISTINCT FROM a
          AND m.created_at > coalesce(CASE WHEN d.user_a=a THEN d.user_a_last_read_at ELSE d.user_b_last_read_at END, '-infinity'::timestamptz)) AS unread,
      CASE WHEN p_previews THEN (
        SELECT jsonb_build_object('created_at',m.created_at,'sender_id',m.sender_id,
          'kind',m.kind,
          'content',CASE WHEN m.kind IN ('text','system') THEN left(m.content,160) ELSE '' END)
        FROM public.direct_messages m
        WHERE m.chat_id=d.id
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) END AS latest
    FROM public.direct_chats d
    WHERE a IN (d.user_a,d.user_b)
    UNION ALL
    SELECT 'group' AS space, g.group_id AS id,
      (SELECT count(*) FROM public.chat_group_messages m
        WHERE m.group_id=g.group_id AND m.deleted_at IS NULL AND m.sender_id IS DISTINCT FROM a
          AND m.created_at > coalesce(greatest(g.last_read_at,g.joined_at), '-infinity'::timestamptz)) AS unread,
      CASE WHEN p_previews THEN (
        SELECT jsonb_build_object('created_at',m.created_at,'sender_id',m.sender_id,
          'kind',CASE WHEN m.attachment_url IS NOT NULL THEN 'attachment' ELSE 'text' END,
          'content',left(coalesce(m.content,''),160))
        FROM public.chat_group_messages m
        WHERE m.group_id=g.group_id AND m.deleted_at IS NULL
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) END AS latest
    FROM public.chat_group_members g JOIN public.chat_groups c ON c.id=g.group_id
    WHERE g.user_id=a AND c.deleted_at IS NULL
    UNION ALL
    SELECT 'booking' AS space, b.id AS id,
      CASE WHEN b.archived_at IS NOT NULL OR b.status='closed' THEN 0 ELSE
      (SELECT count(*) FROM public.chat_messages m
        WHERE m.chat_id=b.id AND m.sender_id IS DISTINCT FROM a
          AND m.created_at > coalesce(CASE WHEN b.player_id=a THEN b.player_last_read_at ELSE b.club_last_read_at END, '-infinity'::timestamptz)) END AS unread,
      CASE WHEN p_previews THEN (
        SELECT jsonb_build_object('created_at',m.created_at,'sender_id',m.sender_id,
          'kind',m.kind,
          'content',CASE WHEN m.kind IN ('text','system') THEN left(m.content,160) ELSE '' END)
        FROM public.chat_messages m
        WHERE m.chat_id=b.id
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) END AS latest
    FROM public.booking_chats b
    WHERE true
  ) summary WHERE p_previews OR summary.unread > 0;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.chat_inbox_summary_v1(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_inbox_summary_v1(boolean) TO authenticated;
COMMIT;
