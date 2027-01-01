-- Disable bookingSupportImages first. Preserve participant readers, private bytes and all history.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP POLICY booking_support_object_read_v1 ON storage.objects;
DROP FUNCTION public.booking_support_image_v1(uuid,uuid,uuid,uuid);
DROP FUNCTION private.booking_support_object_v1(text);
COMMIT;
