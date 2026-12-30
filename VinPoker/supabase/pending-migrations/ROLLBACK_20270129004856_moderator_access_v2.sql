-- Stop v2 clients first. Preserve the underlying 4855 delegation history and active grants.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION public.set_chat_moderator_v2(uuid,uuid,boolean,uuid),public.moderator_access_v2(uuid,uuid);
DROP TRIGGER sync_moderator_revision_v2 ON public.user_roles;
DROP FUNCTION private.sync_moderator_revision_v2();
DROP TABLE private.moderator_revisions_v2;
GRANT EXECUTE ON FUNCTION public.set_chat_moderator_v1(uuid,uuid,boolean) TO authenticated;
COMMIT;
