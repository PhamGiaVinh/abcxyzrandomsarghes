-- Pending only. Personal DM and community groups, no booking or employee channels.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004854')
 OR to_regclass('public.chat_reports_v1') IS NOT NULL
 OR EXISTS(SELECT FROM pg_publication WHERE puballtables)
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='report_chat_message_v1')
 OR EXISTS(SELECT FROM unnest(ARRAY['direct_chats','direct_messages','chat_groups',
    'chat_group_members','chat_group_messages']) t(name) WHERE NOT EXISTS(
    SELECT FROM pg_class WHERE oid=to_regclass('public.'||name) AND relrowsecurity))
 THEN RAISE EXCEPTION 'chat_reports_catalog'; END IF;
END $$;

-- No copied messages, names, attachment paths, URLs or free text. No client read grants.
CREATE TABLE public.chat_reports_v1(
 reporter uuid NOT NULL DEFAULT auth.uid(), space text NOT NULL CHECK(space IN ('dm','group')),
 thread uuid NOT NULL, message uuid NOT NULL, reported_user uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('spam','harassment','fraud','privacy','other')),
 reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(reporter,space,thread,message), CHECK(reporter<>reported_user)
);
ALTER TABLE public.chat_reports_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_reports_v1 FROM PUBLIC,anon,authenticated;
GRANT INSERT(space,thread,message,reason) ON public.chat_reports_v1 TO authenticated;
CREATE POLICY report_own_v1 ON public.chat_reports_v1 FOR INSERT TO authenticated
 WITH CHECK(reporter=(SELECT auth.uid()) AND reported_user<>reporter);

-- Resolve the sender under the caller's SELECT policies even for direct REST inserts.
-- Visibility as administrator alone does not qualify as participation.
CREATE FUNCTION private.chat_report_source_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); target uuid;
BEGIN
 IF a IS NULL OR NEW.reporter IS DISTINCT FROM a THEN RAISE insufficient_privilege; END IF;
 IF NEW.space='dm' THEN
   SELECT m.sender_id INTO target FROM public.direct_messages m
   JOIN public.direct_chats c ON c.id=m.chat_id
   WHERE m.id=NEW.message AND c.id=NEW.thread
     AND a IN (c.user_a,c.user_b) AND m.sender_id IN (c.user_a,c.user_b);
 ELSIF NEW.space='group' THEN
   SELECT m.sender_id INTO target FROM public.chat_group_messages m
   JOIN public.chat_groups g ON g.id=m.group_id
   JOIN public.chat_group_members b ON b.group_id=g.id AND b.user_id=a
   WHERE m.id=NEW.message AND g.id=NEW.thread AND g.deleted_at IS NULL AND m.deleted_at IS NULL;
 END IF;
 IF target IS NULL OR target=a THEN
   RAISE insufficient_privilege USING MESSAGE='chat_report_unavailable';
 END IF;
 NEW.reported_user:=target;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.chat_report_source_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER resolve_chat_report_v1 BEFORE INSERT ON public.chat_reports_v1
 FOR EACH ROW EXECUTE FUNCTION private.chat_report_source_v1();

CREATE FUNCTION public.report_chat_message_v1(p_actor uuid,p_space text,p_thread uuid,p_message uuid,p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_actor THEN RAISE insufficient_privilege; END IF;
 INSERT INTO public.chat_reports_v1(space,thread,message,reason)
 VALUES(p_space,p_thread,p_message,p_reason) ON CONFLICT DO NOTHING;
 RETURN CASE WHEN FOUND THEN 'received' ELSE 'already_reported' END;
END $$;
REVOKE ALL ON FUNCTION public.report_chat_message_v1(uuid,text,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.report_chat_message_v1(uuid,text,uuid,uuid,text) TO authenticated;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_publication_tables WHERE schemaname='public' AND tablename='chat_reports_v1')
 OR has_any_column_privilege('authenticated','public.chat_reports_v1','SELECT')
 OR has_any_column_privilege('anon','public.chat_reports_v1','INSERT,SELECT')
 THEN RAISE EXCEPTION 'chat_report_exposure'; END IF;
END $$;
COMMIT;
