-- Pending 4840. Requires both 4832 and 4833. Read-only for a current support grant.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004840')
 OR to_regprocedure('private.booking_access_v1(uuid,uuid)') IS NULL
 OR to_regprocedure('public.booking_support_thread_v1(uuid,uuid,uuid)') IS NULL
 OR NOT EXISTS(SELECT FROM storage.buckets WHERE id='chat-private-v1' AND NOT public AND file_size_limit=10485760)
 OR NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='booking_media_read_v1' AND cmd='SELECT')
 OR NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='public' AND tablename='chat_messages'
    AND policyname='booking_media_message_v1' AND cmd='INSERT' AND permissive='RESTRICTIVE')
 OR EXISTS (SELECT FROM pg_class WHERE oid IN ('storage.objects'::regclass,'public.booking_chats'::regclass,
    'public.chat_messages'::regclass) AND NOT relrowsecurity)
 THEN RAISE EXCEPTION 'booking_support_image_catalog'; END IF;
END $$;

-- Storage authorizes the actual object request independently from the preceding UI lookup.
CREATE FUNCTION private.booking_support_object_v1(object_path text)
RETURNS boolean LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); parts text[]:=string_to_array(object_path,'/');
 pattern constant text:='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
BEGIN
 IF a IS NULL OR cardinality(parts)<>4 OR parts[2]<>'booking'
    OR parts[1]!~pattern OR parts[3]!~pattern
    OR parts[4]!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpg|png)$'
 THEN RETURN false; END IF;
 RETURN EXISTS (
   SELECT FROM public.booking_chats b
   JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
   JOIN public.chat_messages m ON m.chat_id=b.id
   WHERE b.id=parts[3]::uuid AND b.status='open' AND b.player_id<>a AND t.deleted_at IS NULL
     AND private.booking_access_v1(b.club_id,a)
     AND m.sender_id=parts[1]::uuid AND m.kind='image'
     AND m.content='private-chat:v1:'||object_path
 );
END $$;
REVOKE ALL ON FUNCTION private.booking_support_object_v1(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.booking_support_object_v1(text) TO authenticated;
CREATE POLICY booking_support_object_read_v1 ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='chat-private-v1' AND private.booking_support_object_v1(name));

-- Do not include object references in queue previews, task descriptions or message bodies.
CREATE FUNCTION public.booking_support_image_v1(p_actor uuid,p_club uuid,p_chat uuid,p_message uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); path text;
BEGIN
 IF a IS NULL OR a IS DISTINCT FROM p_actor OR NOT private.booking_access_v1(p_club,a)
 THEN RAISE insufficient_privilege; END IF;
 SELECT substr(m.content,length('private-chat:v1:')+1) INTO path
 FROM public.chat_messages m JOIN public.booking_chats b ON b.id=m.chat_id
 WHERE m.id=p_message AND b.id=p_chat AND b.club_id=p_club AND m.kind='image'
   AND starts_with(m.content,'private-chat:v1:'||m.sender_id::text||'/booking/'||b.id::text||'/');
 IF path IS NULL OR NOT private.booking_support_object_v1(path) THEN RAISE insufficient_privilege; END IF;
 RETURN path;
END $$;
REVOKE ALL ON FUNCTION public.booking_support_image_v1(uuid,uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.booking_support_image_v1(uuid,uuid,uuid,uuid) TO authenticated;
COMMIT;
