-- Disable clients first. Never silently reopen a blocked conversation.
-- With active blocks, keep the database guard and roll back the UI only.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.direct_messages,public.direct_chats,public.direct_blocks_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.direct_blocks_v1 WHERE blocked) THEN
    RAISE EXCEPTION 'active_direct_blocks_require_guard';
  END IF;
END $$;
DROP TRIGGER guard_direct_send_v1 ON public.direct_messages;
DROP FUNCTION public.guard_direct_send_v1();
DROP FUNCTION public.set_direct_block_v1(uuid,uuid,boolean,bigint);
DROP FUNCTION public.direct_block_v1(uuid,uuid);
-- Retain private revisions for review. Reconcile before any re-application.
ALTER TABLE public.direct_blocks_v1 RENAME TO direct_blocks_retired_4857;
COMMIT;
