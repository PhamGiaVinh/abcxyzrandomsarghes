-- Pending. Keep policy 207 for membership and uploads. Do not change booking or legacy URLs.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004858')
 OR NOT EXISTS (SELECT FROM storage.buckets WHERE id='chat-private-v1' AND public=false)
 OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Private chat attachment read v1' AND cmd='SELECT')
 OR (SELECT count(*) FROM pg_class WHERE oid IN ('storage.objects'::regclass,'public.direct_messages'::regclass,
   'public.chat_groups'::regclass,'public.chat_group_messages'::regclass) AND relrowsecurity)<>4
 OR NOT has_function_privilege('authenticated','private.can_read_chat_attachment_v1(text)','EXECUTE')
 THEN RAISE EXCEPTION 'chat_media_link_catalog_drift'; END IF;
END $$;

-- Use the caller's message RLS. Uploaders need INSERT RETURNING before the message exists.
-- Other participants must have a matching, visible message before requesting a signed URL.
CREATE FUNCTION private.chat_media_linked_v1(object_path text) RETURNS boolean
LANGUAGE plpgsql STABLE STRICT SECURITY INVOKER SET search_path='' AS $$
DECLARE
 parts text[]:=string_to_array(object_path,'/');
 target uuid;
 uploader uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(private.can_read_chat_attachment_v1(object_path),false) THEN RETURN false; END IF;
 target:=parts[3]::uuid;
 uploader:=parts[1]::uuid;
 IF parts[2]='dm' THEN
   RETURN uploader=auth.uid() OR EXISTS (
     SELECT FROM public.direct_messages m WHERE m.chat_id=target AND m.sender_id=uploader
       AND m.kind='image' AND m.content='private-chat:v1:'||object_path
   );
 ELSIF parts[2]='groups' THEN
   RETURN EXISTS(SELECT FROM public.chat_groups g WHERE g.id=target AND g.deleted_at IS NULL)
     AND (uploader=auth.uid() OR EXISTS (
       SELECT FROM public.chat_group_messages m WHERE m.group_id=target AND m.sender_id=uploader
         AND m.deleted_at IS NULL AND m.attachment_url='private-chat:v1:'||object_path
     ));
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.chat_media_linked_v1(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.chat_media_linked_v1(text) TO authenticated;
CREATE POLICY chat_media_linked_v1 ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (CASE WHEN bucket_id='chat-private-v1' AND split_part(name,'/',2) IN ('dm','groups')
   THEN private.chat_media_linked_v1(name) ELSE true END);

-- Group creators may moderate messages. A moderation update must not publish a pending
-- object by changing an existing message's attachment, sender or room.
CREATE FUNCTION private.guard_group_media_link_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF (starts_with(OLD.attachment_url,'private-chat:v1:') OR starts_with(NEW.attachment_url,'private-chat:v1:'))
   AND ((OLD.group_id,OLD.sender_id,OLD.attachment_url) IS DISTINCT FROM (NEW.group_id,NEW.sender_id,NEW.attachment_url)
     OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)) THEN
   RAISE insufficient_privilege USING MESSAGE='group_media_link_immutable';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_group_media_link_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_group_media_link_v1 BEFORE UPDATE ON public.chat_group_messages
 FOR EACH ROW EXECUTE FUNCTION private.guard_group_media_link_v1();
COMMIT;
