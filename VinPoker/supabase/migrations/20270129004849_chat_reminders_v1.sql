-- Personal reminder only. No writes to shared inboxes or read cursors.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004849')
 OR to_regclass('public.chat_reminder_marks_v1') IS NOT NULL
 OR EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
            AND proname IN ('chat_reminder_scope_v1','chat_reminders_v1'))
 OR EXISTS (SELECT FROM unnest(ARRAY['direct_chats','chat_group_members','chat_groups','booking_chats']) AS names(tab)
            WHERE NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public.'||tab) AND relrowsecurity))
 THEN RAISE EXCEPTION 'chat_reminder_catalog'; END IF;
END $$;

-- An old group membership must never resurface after leaving and rejoining.
CREATE FUNCTION public.chat_reminder_scope_v1(p_space text,p_thread uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE p_space
 WHEN 'dm' THEN (SELECT 'epoch'::timestamptz FROM public.direct_chats
                 WHERE id=p_thread AND auth.uid() IN (user_a,user_b))
 WHEN 'group' THEN (SELECT m.joined_at FROM public.chat_group_members m JOIN public.chat_groups g ON g.id=m.group_id
                    WHERE m.group_id=p_thread AND m.user_id=auth.uid() AND g.deleted_at IS NULL)
 WHEN 'booking' THEN (SELECT 'epoch'::timestamptz FROM public.booking_chats
                      WHERE id=p_thread AND player_id=auth.uid())
 END
$$;
REVOKE ALL ON FUNCTION public.chat_reminder_scope_v1(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chat_reminder_scope_v1(text,uuid) TO authenticated;

CREATE TABLE public.chat_reminder_marks_v1(
 actor uuid NOT NULL, space text NOT NULL CHECK(space IN ('dm','group','booking')),
 thread uuid NOT NULL, membership timestamptz NOT NULL,
 PRIMARY KEY(actor,space,thread,membership)
);
ALTER TABLE public.chat_reminder_marks_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_reminder_marks_v1 FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,DELETE ON public.chat_reminder_marks_v1 TO authenticated;
CREATE POLICY own_active ON public.chat_reminder_marks_v1 FOR ALL TO authenticated
 USING (actor=(SELECT auth.uid()) AND membership=public.chat_reminder_scope_v1(space,thread))
 WITH CHECK (actor=(SELECT auth.uid()) AND membership=public.chat_reminder_scope_v1(space,thread));

CREATE FUNCTION public.chat_reminders_v1(p_actor uuid,p_space text DEFAULT NULL,p_thread uuid DEFAULT NULL,p_mark boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE scope_at timestamptz;
BEGIN
 IF p_actor IS NULL OR p_actor IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION 'actor_required' USING ERRCODE='42501';
 END IF;
 IF num_nonnulls(p_space,p_thread,p_mark)>0 THEN
   scope_at:=public.chat_reminder_scope_v1(p_space,p_thread);
   IF scope_at IS NULL OR p_mark IS NULL THEN RAISE EXCEPTION 'scope_required' USING ERRCODE='42501'; END IF;
   IF p_mark THEN
     INSERT INTO public.chat_reminder_marks_v1 VALUES(p_actor,p_space,p_thread,scope_at) ON CONFLICT DO NOTHING;
   ELSE
     DELETE FROM public.chat_reminder_marks_v1 WHERE actor=p_actor AND space=p_space AND thread=p_thread AND membership=scope_at;
   END IF;
 END IF;
 RETURN (SELECT coalesce(jsonb_agg(space||':'||thread::text),'[]'::jsonb) FROM public.chat_reminder_marks_v1 WHERE actor=p_actor);
END $$;
REVOKE ALL ON FUNCTION public.chat_reminders_v1(uuid,text,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chat_reminders_v1(uuid,text,uuid,boolean) TO authenticated;
COMMIT;
