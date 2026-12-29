-- Disable new uploads first. Keep the reader if private messages have already shipped.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP POLICY booking_media_message_v1 ON public.chat_messages;
DROP POLICY booking_media_upload_v1 ON storage.objects;
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM public.chat_messages WHERE kind='image' AND starts_with(content,'private-chat:v1:')) THEN
  DROP POLICY booking_media_read_v1 ON storage.objects;
  DROP FUNCTION private.booking_media_allowed_v1(text,boolean);
 END IF;
END $$;
COMMIT;
