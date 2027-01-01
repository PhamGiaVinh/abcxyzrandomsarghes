-- Stop emitting new references first. Old links still open the feed.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.push_notice_id_v1(uuid);
COMMIT;
