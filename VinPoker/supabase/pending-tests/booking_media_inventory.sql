-- Standalone aggregate preflight for a privileged read-only operator, never a browser.
-- Set vbacker.booking_media_origin to the verified HTTPS origin (no path) in this session.
-- Metadata matches are candidates only. Verify bytes, hash, other consumers and backups before moving any object.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF coalesce(current_setting('vbacker.booking_media_origin',true),'') !~ '^https://[a-z0-9.-]+$'
 OR row_security_active('public.chat_messages'::regclass)
 OR row_security_active('public.booking_chats'::regclass)
 OR row_security_active('storage.objects'::regclass)
 THEN RAISE EXCEPTION 'incomplete_booking_inventory_scope'; END IF;
END $$;
WITH config AS (
 SELECT current_setting('vbacker.booking_media_origin')||'/storage/v1/object/public/chat-uploads/' AS old_prefix,
   'private-chat:v1:'::text AS new_prefix
), messages AS (
 SELECT m.chat_id, m.sender_id, b.id IS NOT NULL AS has_parent,
        count(*) OVER (PARTITION BY m.content) AS copies,
        CASE WHEN starts_with(m.content,c.old_prefix) THEN 'chat-uploads'
             WHEN starts_with(m.content,c.new_prefix) THEN 'chat-private-v1' END AS bucket,
        CASE WHEN starts_with(m.content,c.old_prefix) THEN substr(m.content,length(c.old_prefix)+1)
             WHEN starts_with(m.content,c.new_prefix) THEN substr(m.content,length(c.new_prefix)+1) END AS path
 FROM public.chat_messages m CROSS JOIN config c LEFT JOIN public.booking_chats b ON b.id=m.chat_id
 WHERE m.kind='image'
), classified AS (
 SELECT CASE
  WHEN m.bucket IS NULL THEN 'unrecognized_or_external'
  WHEN NOT m.has_parent OR m.sender_id IS NULL THEN 'missing_identity'
  WHEN m.copies>1 THEN 'shared_reference'
  WHEN NOT starts_with(m.path,m.sender_id::text||
    CASE WHEN m.bucket='chat-uploads' THEN '/' ELSE '/booking/' END||m.chat_id::text||'/')
    OR (m.path !~ '^[0-9a-f-]+/(booking/)?[0-9a-f-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpg|png)$'
        AND NOT (m.bucket='chat-uploads' AND m.path ~ '^[0-9a-f-]+/[0-9a-f-]+/[1-9][0-9]{12}[.](jpg|png)$'))
    THEN 'unverified_path'
  WHEN o.name IS NULL THEN 'missing_object'
  WHEN o.owner_id IS DISTINCT FROM m.sender_id::text THEN 'unverified_owner'
  WHEN m.bucket='chat-private-v1' THEN 'private_metadata_match'
  ELSE 'legacy_candidate'
 END AS category
 FROM messages m LEFT JOIN storage.objects o ON o.bucket_id=m.bucket AND o.name=m.path
), totals AS (SELECT category,count(*) AS n FROM classified GROUP BY category)
SELECT coalesce(jsonb_object_agg(category,n),'{}'::jsonb) AS booking_media_counts FROM totals;
COMMIT;
