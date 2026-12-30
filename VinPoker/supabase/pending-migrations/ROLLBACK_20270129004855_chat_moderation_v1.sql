-- Stop moderation clients and revoke active delegations before rollback.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE private.chat_moderators_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM private.chat_moderators_v1 WHERE retired_at IS NULL)
 THEN RAISE EXCEPTION 'revoke_chat_moderators_first'; END IF;
END $$;
DROP FUNCTION public.chat_report_page_v1(uuid,timestamptz,uuid),public.set_chat_moderator_v1(uuid,uuid,boolean);
DROP TRIGGER retire_chat_moderator_v1 ON public.user_roles;
DROP FUNCTION private.retire_chat_moderator_v1();
ALTER TABLE private.chat_moderators_v1 RENAME TO retired_chat_moderators_4855;
DROP INDEX public.chat_reports_page_v1;
-- Keep receipt identifiers on the original reports. Do not reapply over retained data.
COMMIT;
