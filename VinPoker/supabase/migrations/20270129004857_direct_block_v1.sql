-- Pending. Direct player conversations only. Preserve history and independent choices.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='25s';

CREATE TABLE public.direct_blocks_v1 (
  chat_id uuid NOT NULL REFERENCES public.direct_chats(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  blocked boolean NOT NULL,
  revision bigint NOT NULL CHECK (revision>0),
  PRIMARY KEY(chat_id,actor_id)
);
ALTER TABLE public.direct_blocks_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.direct_blocks_v1 FROM PUBLIC,anon,authenticated;

-- Depend on the existing participant guard instead of installing another update trigger.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.direct_chats'::regclass
    AND tgname='direct_chat_client_update_guard_v1' AND tgenabled IN ('O','A')
    AND tgfoid='public._direct_chat_client_update_guard_v1()'::regprocedure) THEN
    RAISE EXCEPTION 'direct_participant_guard_required';
  END IF;
END $$;

CREATE FUNCTION public.direct_block_v1(p_actor uuid,p_chat uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF p_actor IS NULL OR auth.uid() IS DISTINCT FROM p_actor THEN
    RAISE insufficient_privilege USING MESSAGE='direct_unavailable';
  END IF;
  SELECT jsonb_build_object('blocked',coalesce(b.blocked,false),'revision',coalesce(b.revision,0))
    INTO result FROM public.direct_chats c
    LEFT JOIN public.direct_blocks_v1 b ON b.chat_id=c.id AND b.actor_id=p_actor
    WHERE c.id=p_chat AND p_actor IN (c.user_a,c.user_b);
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='direct_unavailable'; END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.direct_block_v1(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.direct_block_v1(uuid,uuid) TO authenticated;

CREATE FUNCTION public.set_direct_block_v1(p_actor uuid,p_chat uuid,p_blocked boolean,p_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE state jsonb;
BEGIN
  IF p_actor IS NULL OR auth.uid() IS DISTINCT FROM p_actor OR p_blocked IS NULL OR p_revision IS NULL THEN
    RAISE insufficient_privilege USING MESSAGE='direct_unavailable';
  END IF;
  PERFORM 1 FROM public.direct_chats c WHERE c.id=p_chat AND p_actor IN (c.user_a,c.user_b) FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='direct_unavailable'; END IF;
  state:=public.direct_block_v1(p_actor,p_chat);
  IF (state->>'blocked')::boolean=p_blocked THEN RETURN state; END IF;
  IF (state->>'revision')::bigint<>p_revision THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='direct_refresh_required';
  END IF;
  INSERT INTO public.direct_blocks_v1(chat_id,actor_id,blocked,revision)
    VALUES(p_chat,p_actor,p_blocked,p_revision+1)
    ON CONFLICT(chat_id,actor_id) DO UPDATE SET blocked=excluded.blocked,revision=excluded.revision;
  RETURN jsonb_build_object('blocked',p_blocked,'revision',p_revision+1);
END $$;
REVOKE ALL ON FUNCTION public.set_direct_block_v1(uuid,uuid,boolean,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_direct_block_v1(uuid,uuid,boolean,bigint) TO authenticated;

-- Serialize with the block RPC before the normal last-message bump. The second
-- statement must see any block committed while waiting for the conversation.
CREATE FUNCTION public.guard_direct_send_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'direct_send_requires_read_committed';
  END IF;
  PERFORM 1 FROM public.direct_chats c
    WHERE c.id=NEW.chat_id AND NEW.sender_id IN (c.user_a,c.user_b) FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.direct_blocks_v1 WHERE chat_id=NEW.chat_id AND blocked) THEN
    RAISE insufficient_privilege USING MESSAGE='direct_unavailable';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_direct_send_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_direct_send_v1 BEFORE INSERT ON public.direct_messages
FOR EACH ROW EXECUTE FUNCTION public.guard_direct_send_v1();
COMMIT;
