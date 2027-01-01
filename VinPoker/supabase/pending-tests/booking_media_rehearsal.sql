-- Included only inside booking_support_image_v1.sql with local fixture actors.
-- No committed relinks, real Storage writes, or changes to migration files.
BEGIN;
ALTER TABLE storage.objects ADD COLUMN owner_id text;
CREATE TEMP TABLE media_case AS
 SELECT u(108) AS message, u(1) AS club, u(51) AS chat, u(61) AS sender,
   u(61)::text||'/'||u(51)::text||'/'||u(81)::text||'.png' AS source,
   fixture_path(61,51,82) AS target, '2026-01-01T12:00:00Z'::timestamptz AS stamp;
INSERT INTO storage.objects(bucket_id,name,owner_id)
 SELECT 'chat-uploads',source,sender::text FROM media_case
 UNION ALL SELECT 'chat-private-v1',target,sender::text FROM media_case;
INSERT INTO chat_messages(id,chat_id,sender_id,kind,content,created_at)
 SELECT message,chat,sender,'image','https://fixture.invalid/storage/v1/object/public/chat-uploads/'||source,stamp
 FROM media_case;

-- Model the compare-and-set after byte verification and paused writers.
CREATE FUNCTION pg_temp.try_relink() RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.chat_messages m SET content='private-chat:v1:'||c.target
 FROM media_case c JOIN public.booking_chats b ON b.id=c.chat AND b.club_id=c.club
 JOIN public.tournaments t ON t.id=b.tournament_id AND t.club_id=c.club
 JOIN storage.objects old ON old.bucket_id='chat-uploads' AND old.name=c.source AND old.owner_id=c.sender::text
 JOIN storage.objects copy ON copy.bucket_id='chat-private-v1' AND copy.name=c.target AND copy.owner_id=c.sender::text
 JOIN storage.buckets bucket ON bucket.id=copy.bucket_id AND NOT bucket.public
 WHERE m.id=c.message AND m.chat_id=c.chat AND m.sender_id=c.sender AND m.created_at=c.stamp
   AND m.kind='image' AND m.content='https://fixture.invalid/storage/v1/object/public/chat-uploads/'||c.source
   AND starts_with(c.source,c.sender::text||'/'||c.chat::text||'/')
   AND starts_with(c.target,c.sender::text||'/booking/'||c.chat::text||'/')
   AND NOT EXISTS (SELECT FROM public.chat_messages other WHERE other.id<>c.message
     AND other.content IN (m.content,'private-chat:v1:'||c.target));
 RETURN FOUND;
END $$;
DO $$ BEGIN
 UPDATE media_case SET club=u(2);
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'wrong club'; END IF;
 UPDATE media_case SET club=u(1);
 UPDATE storage.objects SET owner_id=u(62)::text WHERE name=fixture_path(61,51,82);
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'wrong owner'; END IF;
 UPDATE storage.objects SET owner_id=u(61)::text WHERE name=fixture_path(61,51,82);
 UPDATE chat_messages SET content='changed' WHERE id=u(108);
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'stale reference'; END IF;
 UPDATE chat_messages SET content='https://fixture.invalid/storage/v1/object/public/chat-uploads/'||c.source
 FROM media_case c WHERE id=c.message;
 INSERT INTO chat_messages(id,chat_id,sender_id,kind,content)
 SELECT u(109),chat_id,sender_id,kind,content FROM chat_messages WHERE id=u(108);
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'shared source'; END IF;
 UPDATE chat_messages SET content='private-chat:v1:'||fixture_path(61,51,82) WHERE id=u(109);
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'target collision'; END IF;
 UPDATE chat_messages SET content='unrelated' WHERE id=u(109);
 IF NOT pg_temp.try_relink() THEN RAISE EXCEPTION 'copy rejected'; END IF;
 IF pg_temp.try_relink() THEN RAISE EXCEPTION 'repeat changed history'; END IF;
 IF NOT EXISTS (SELECT FROM chat_messages m JOIN media_case c ON m.id=c.message
   WHERE m.created_at=c.stamp AND m.sender_id=c.sender AND m.chat_id=c.chat
   AND m.kind='image' AND m.content='private-chat:v1:'||c.target)
 THEN RAISE EXCEPTION 'lost history'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF booking_support_image_v1(u(41),u(1),u(51),u(108)) IS DISTINCT FROM fixture_path(61,51,82)
 OR NOT EXISTS (SELECT FROM storage.objects WHERE name=fixture_path(61,51,82))
 THEN RAISE EXCEPTION 'authorized support lost image'; END IF;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000011';
SELECT set_booking_agent_v1(u(1),u(31),u(41),false);
SET LOCAL test.actor='00000000-0000-4000-8000-000000000041';
DO $$ BEGIN
 IF EXISTS (SELECT FROM storage.objects WHERE name=fixture_path(61,51,82)) THEN RAISE EXCEPTION 'revoked'; END IF;
 BEGIN PERFORM booking_support_image_v1(u(41),u(1),u(51),u(108)); RAISE EXCEPTION 'revoked lookup';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000061';
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM storage.objects WHERE name=fixture_path(61,51,82))
 THEN RAISE EXCEPTION 'player lost image'; END IF;
END $$;
ROLLBACK;
DO $$ BEGIN
 IF EXISTS (SELECT FROM chat_messages WHERE id=u(108)) OR EXISTS (SELECT FROM storage.objects WHERE name=fixture_path(61,51,82))
 THEN RAISE EXCEPTION 'fixture rollback'; END IF;
END $$;
\echo PASS-booking-media-rehearsal
