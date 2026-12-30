-- Pending. Requires private bucket 207 and actor guards 200. Ship readers first.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004832')
 OR NOT EXISTS (SELECT FROM storage.buckets WHERE id='chat-private-v1' AND public=false AND file_size_limit=10485760)
 OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='chat_messages'
   AND policyname='booking_human_message_actor_v1' AND permissive='RESTRICTIVE' AND cmd='INSERT')
 OR EXISTS (SELECT FROM pg_class WHERE oid IN ('storage.objects'::regclass,'public.booking_chats'::regclass,
   'public.chat_messages'::regclass) AND NOT relrowsecurity)
 THEN RAISE EXCEPTION 'booking_media_catalog_drift'; END IF;
END $$;

-- Current participant RLS must allow both the chat and its exact message on reads.
CREATE FUNCTION private.booking_media_allowed_v1(object_path text, uploading boolean)
RETURNS boolean LANGUAGE plpgsql STABLE STRICT SECURITY INVOKER SET search_path='' AS $$
DECLARE
 parts text[]:=string_to_array(object_path,'/');
 uuid_pattern constant text:='^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
BEGIN
 IF auth.uid() IS NULL OR cardinality(parts)<>4 OR parts[2]<>'booking'
 OR parts[1]!~uuid_pattern OR parts[3]!~uuid_pattern
 OR parts[4]!~'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpg|png)$'
 THEN RETURN false; END IF;
 IF uploading AND parts[1]<>auth.uid()::text THEN RETURN false; END IF;
 RETURN EXISTS (
   SELECT FROM public.booking_chats b JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=b.club_id
   WHERE b.id=parts[3]::uuid AND CASE WHEN uploading THEN b.status='open' AND t.deleted_at IS NULL
   ELSE EXISTS (SELECT FROM public.chat_messages m WHERE m.chat_id=b.id AND m.sender_id=parts[1]::uuid
    AND m.kind='image' AND m.content='private-chat:v1:'||object_path) END
 );
END $$;
REVOKE ALL ON FUNCTION private.booking_media_allowed_v1(text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.booking_media_allowed_v1(text,boolean) TO authenticated;
CREATE POLICY booking_media_read_v1 ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='chat-private-v1' AND private.booking_media_allowed_v1(name,false));
CREATE POLICY booking_media_upload_v1 ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='chat-private-v1' AND private.booking_media_allowed_v1(name,true));

-- Reject old public image messages at cutover. Does not rewrite historical rows.
CREATE POLICY booking_media_message_v1 ON public.chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(kind<>'image' OR (
  starts_with(content,'private-chat:v1:'||sender_id::text||'/booking/'||chat_id::text||'/')
  AND private.booking_media_allowed_v1(substr(content,length('private-chat:v1:')+1),true)));
COMMIT;
