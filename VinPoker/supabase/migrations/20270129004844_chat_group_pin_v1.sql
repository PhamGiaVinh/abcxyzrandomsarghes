-- Pending only. Verify deployment ledger, RLS and authenticated role grants before promotion.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004844')
 OR EXISTS (SELECT FROM unnest(ARRAY['chat_groups','chat_group_members','chat_group_messages']) t(name)
    WHERE NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public.'||name) AND relrowsecurity))
 THEN RAISE EXCEPTION 'pin_catalog'; END IF;
END $$;

CREATE TABLE public.chat_group_pins_v1 (
 group_id uuid PRIMARY KEY REFERENCES public.chat_groups(id) ON DELETE CASCADE,
 message_id uuid,
 revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE public.chat_group_pins_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_group_pins_v1 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT(group_id,message_id), UPDATE(message_id) ON public.chat_group_pins_v1 TO authenticated;

CREATE FUNCTION public.group_pin_access_v1(p_group uuid,p_edit boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS (
   SELECT FROM public.chat_groups g JOIN public.chat_group_members m ON m.group_id=g.id
    WHERE g.id=p_group AND g.deleted_at IS NULL AND m.user_id=auth.uid()
      AND (NOT p_edit OR g.created_by=auth.uid())
 )
$$;

CREATE POLICY pin_member ON public.chat_group_pins_v1 FOR SELECT TO authenticated
 USING (public.group_pin_access_v1(group_id,false));
CREATE POLICY pin_create ON public.chat_group_pins_v1 FOR INSERT TO authenticated
 WITH CHECK (public.group_pin_access_v1(group_id,true));
CREATE POLICY pin_replace ON public.chat_group_pins_v1 FOR UPDATE TO authenticated
 USING (public.group_pin_access_v1(group_id,true))
 WITH CHECK (public.group_pin_access_v1(group_id,true));

CREATE FUNCTION private.validate_group_pin_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.group_pin_access_v1(NEW.group_id,true) OR
    (NEW.message_id IS NOT NULL AND NOT EXISTS (
     SELECT FROM public.chat_group_messages m
      WHERE m.id=NEW.message_id AND m.group_id=NEW.group_id AND m.deleted_at IS NULL))
 THEN RAISE insufficient_privilege USING MESSAGE='pin_unavailable'; END IF;
 NEW.revision:=gen_random_uuid();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_group_pin_v1() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_group_pin BEFORE INSERT OR UPDATE ON public.chat_group_pins_v1
 FOR EACH ROW EXECUTE FUNCTION private.validate_group_pin_v1();

-- Resolve the current message under its own RLS, including when older than the loaded page.
CREATE FUNCTION public.read_group_pin_v1(p_group uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('actor',auth.uid(),'room',p_group,'revision',p.revision,
    'message',m.id,'content',m.content)
 FROM (SELECT 1) seed
 LEFT JOIN public.chat_group_pins_v1 p ON p.group_id=p_group
 LEFT JOIN public.chat_group_messages m ON m.id=p.message_id AND m.group_id=p_group AND m.deleted_at IS NULL
 WHERE public.group_pin_access_v1(p_group,false)
$$;

CREATE FUNCTION public.set_group_pin_v1(p_group uuid,p_message uuid,p_expected uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.group_pin_access_v1(p_group,true) THEN
   RAISE insufficient_privilege USING MESSAGE='pin_unavailable';
 END IF;
 IF p_expected IS NULL THEN
   INSERT INTO public.chat_group_pins_v1(group_id,message_id) VALUES(p_group,p_message)
    ON CONFLICT(group_id) DO NOTHING;
 ELSE
   UPDATE public.chat_group_pins_v1 SET message_id=p_message WHERE group_id=p_group AND revision=p_expected;
 END IF;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.read_group_pin_v1(uuid), public.set_group_pin_v1(uuid,uuid,uuid),
 public.group_pin_access_v1(uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_group_pin_v1(uuid), public.set_group_pin_v1(uuid,uuid,uuid),
 public.group_pin_access_v1(uuid,boolean) TO authenticated;
COMMIT;
