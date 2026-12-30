-- Disable chatGroupPin first. Preserve all references and revisions once used.
BEGIN;
SET LOCAL lock_timeout='3s';
LOCK TABLE public.chat_group_pins_v1 IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM public.chat_group_pins_v1) THEN RAISE EXCEPTION 'pins_exist_keep_schema'; END IF;
END $$;
DROP FUNCTION public.set_group_pin_v1(uuid,uuid,uuid), public.read_group_pin_v1(uuid);
DROP TABLE public.chat_group_pins_v1;
DROP FUNCTION private.validate_group_pin_v1(), public.group_pin_access_v1(uuid,boolean);
COMMIT;
