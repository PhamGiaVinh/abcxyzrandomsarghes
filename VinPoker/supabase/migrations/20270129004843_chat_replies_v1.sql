-- Pending only. Approve the exact ledger slot and verify production policies first.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$
BEGIN
  IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004843')
    OR EXISTS (SELECT FROM unnest(ARRAY['direct_messages','chat_group_messages','chat_messages']) t(name)
               WHERE NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public.'||name) AND relrowsecurity))
    THEN RAISE EXCEPTION 'reply_catalog'; END IF;
END $$;

ALTER TABLE public.direct_messages ADD COLUMN reply_to_id uuid;
ALTER TABLE public.chat_group_messages ADD COLUMN reply_to_id uuid;
ALTER TABLE public.chat_messages ADD COLUMN reply_to_id uuid;

-- Each parent is looked up using the sender's SELECT policies. No copied text,
-- private object reference, cross-room foreign key or changes to existing grants.
CREATE FUNCTION private.check_chat_reply_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog
AS $$
DECLARE allowed boolean;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.reply_to_id IS DISTINCT FROM OLD.reply_to_id
       OR (to_jsonb(NEW)->TG_ARGV[0]) IS DISTINCT FROM (to_jsonb(OLD)->TG_ARGV[0])
       THEN RAISE insufficient_privilege USING MESSAGE='immutable_message_scope'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.reply_to_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.sender_id IS DISTINCT FROM auth.uid() OR auth.uid() IS NULL OR NEW.id=NEW.reply_to_id
    THEN RAISE insufficient_privilege USING MESSAGE='reply_unavailable'; END IF;

  CASE TG_TABLE_NAME
    WHEN 'direct_messages' THEN
      SELECT EXISTS(SELECT FROM public.direct_messages m
        WHERE m.id=NEW.reply_to_id AND m.chat_id=NEW.chat_id) INTO allowed;
    WHEN 'chat_group_messages' THEN
      SELECT EXISTS(SELECT FROM public.chat_group_messages m
        WHERE m.id=NEW.reply_to_id AND m.group_id=NEW.group_id AND m.deleted_at IS NULL) INTO allowed;
    WHEN 'chat_messages' THEN
      SELECT EXISTS(SELECT FROM public.chat_messages m
        WHERE m.id=NEW.reply_to_id AND m.chat_id=NEW.chat_id) INTO allowed;
    ELSE RAISE insufficient_privilege USING MESSAGE='reply_unavailable';
  END CASE;
  IF NOT allowed THEN RAISE insufficient_privilege USING MESSAGE='reply_unavailable'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.check_chat_reply_v1() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER direct_reply_scope_v1 BEFORE INSERT OR UPDATE OF id,chat_id,reply_to_id ON public.direct_messages
  FOR EACH ROW EXECUTE FUNCTION private.check_chat_reply_v1('chat_id');
CREATE TRIGGER group_reply_scope_v1 BEFORE INSERT OR UPDATE OF id,group_id,reply_to_id ON public.chat_group_messages
  FOR EACH ROW EXECUTE FUNCTION private.check_chat_reply_v1('group_id');
CREATE TRIGGER booking_reply_scope_v1 BEFORE INSERT OR UPDATE OF id,chat_id,reply_to_id ON public.chat_messages
  FOR EACH ROW EXECUTE FUNCTION private.check_chat_reply_v1('chat_id');
COMMIT;
