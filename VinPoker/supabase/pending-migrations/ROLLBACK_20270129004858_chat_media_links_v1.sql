-- Emergency containment only. Pause media clients and signing before rollback.
-- Policy 207 alone would reveal unlinked uploads. Keep DM and group objects
-- inaccessible until a corrected read policy is reviewed. Do not delete any bytes.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
ALTER POLICY chat_media_linked_v1 ON storage.objects
 USING (bucket_id<>'chat-private-v1' OR split_part(name,'/',2) NOT IN ('dm','groups'));
ALTER POLICY chat_media_linked_v1 ON storage.objects RENAME TO chat_media_quarantine_4858;
CREATE POLICY chat_media_quarantine_insert_4858 ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (bucket_id<>'chat-private-v1' OR split_part(name,'/',2) NOT IN ('dm','groups'));
DROP FUNCTION private.chat_media_linked_v1(text);
-- Retain the immutable-link guard while metadata is quarantined. Review both
-- quarantine policies and this trigger before restoring normal access.
COMMIT;
