-- Disable chatReplies first. Once used, retain the columns and guards; roll back UI only.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
LOCK TABLE public.direct_messages,public.chat_group_messages,public.chat_messages IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.direct_messages WHERE reply_to_id IS NOT NULL)
     OR EXISTS (SELECT FROM public.chat_group_messages WHERE reply_to_id IS NOT NULL)
     OR EXISTS (SELECT FROM public.chat_messages WHERE reply_to_id IS NOT NULL)
    THEN RAISE EXCEPTION 'replies_exist_keep_schema'; END IF;
END $$;
DROP TRIGGER direct_reply_scope_v1 ON public.direct_messages;
DROP TRIGGER group_reply_scope_v1 ON public.chat_group_messages;
DROP TRIGGER booking_reply_scope_v1 ON public.chat_messages;
DROP FUNCTION private.check_chat_reply_v1();
ALTER TABLE public.direct_messages DROP COLUMN reply_to_id;
ALTER TABLE public.chat_group_messages DROP COLUMN reply_to_id;
ALTER TABLE public.chat_messages DROP COLUMN reply_to_id;
COMMIT;
