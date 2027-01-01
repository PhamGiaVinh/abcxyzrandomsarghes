-- Preserve the UTC instant and existing dispatch checks. Remove the optional display zone.
BEGIN;
DO $migration$
DECLARE fn constant regprocedure := 'public.assistant_reminder_authorize(uuid,bigint,uuid)'::regprocedure;
 body text; original text;
BEGIN
 PERFORM 'public.assistant_service_zone(uuid,bigint,bigint)'::regprocedure;
 SELECT replace(prosrc,chr(13),''),pg_get_functiondef(oid) INTO STRICT body,original
 FROM pg_proc WHERE oid=fn AND prosecdef AND prorettype='jsonb'::regtype;
 IF encode(sha256(convert_to(body,'UTF8')),'hex') <> 'e2b26b81238aff5032bdfe261ec5f35241b5bc82889c7bad166031ddea0b40c1'
   OR has_function_privilege('anon',fn,'EXECUTE')
   OR has_function_privilege('authenticated',fn,'EXECUTE')
   OR NOT has_function_privilege('service_role',fn,'EXECUTE')
 THEN RAISE EXCEPTION 'reminder authorization contract drift'; END IF;
 EXECUTE replace(original,$part$RETURN target || jsonb_build_object('zone',public.assistant_service_zone(p_club,p_bot,(target->>'chat')::bigint));$part$,
   $part$RETURN target;$part$);
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid=fn) IS DISTINCT FROM 'f518be91f588351931c527a044fe5692b9ff71f82be9c1ad11b7fc84b50d2c76'
 THEN RAISE EXCEPTION 'reminder projection drift'; END IF;
END $migration$;
COMMIT;
