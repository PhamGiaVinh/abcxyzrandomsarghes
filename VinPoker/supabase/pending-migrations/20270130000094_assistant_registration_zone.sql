-- Project the bound club timezone alongside the existing list and quote.
-- Leave terms, expiration instants, confirmation RPCs and grants unchanged.
BEGIN;
DO $migration$
DECLARE item record; body text; original text;
 needle constant text := $part$jsonb_build_object('id',$part$;
 replacement constant text := $part$jsonb_build_object('zone',(SELECT nullif(btrim(to_jsonb(cs)->>'timezone'),'') FROM public.club_settings cs WHERE cs.club_id=p_club),'id',$part$;
BEGIN
 FOR item IN SELECT * FROM (VALUES
   ('public.assistant_register_quote(uuid,bigint,bigint,uuid,bigint,bigint)'::regprocedure,
    '033f9d9f99523069dae5f58f0496e1c06da405c58ed104f7d6074c8ead0b68ac',
    'd16655f61fc3e88bdb2f25428663e7f84d2b0e6f70c11fa810844a6aff9d74d3'),
   ('public.assistant_register_options(uuid,bigint,bigint,bigint)'::regprocedure,
    '2bc5ae73f175b7f6668dd81b64605f8caba20ed58e2abc881fff0ed15b9dcb4d',
    '8b8d5d637ac0f682ca448481d5ae0ec156e1ad1493d2a929959705efeffc2d06'),
   ('public.assistant_reentry_quote(uuid,bigint,bigint,uuid,bigint,bigint)'::regprocedure,
    '0b9d929999c062a7091a44f971ef231154483089bc18a705e608af5881b2d9a3',
    '35e15fc5adf7030b3606db1b54795e02e88cb02e2943dc60e0ecff32e1936d48'),
   ('public.assistant_reentry_options(uuid,bigint,bigint,bigint)'::regprocedure,
    '980fc43b60dc2f5ddd271d433dd5dbf01987b665d5659aa7c4eabff630ea4a21',
    '2ecd00a86cc044db12d7dce3f6a2b7d235e6cd6a266428e8279922b5481f734e')
 ) AS targets(fn,expected,after_hash) LOOP
   SELECT replace(prosrc,chr(13),''), pg_get_functiondef(oid) INTO STRICT body,original
   FROM pg_proc WHERE oid=item.fn AND prosecdef AND prorettype='jsonb'::regtype;
   IF encode(sha256(convert_to(body,'UTF8')),'hex') <> item.expected
     OR has_function_privilege('anon',item.fn,'EXECUTE')
     OR has_function_privilege('authenticated',item.fn,'EXECUTE')
     OR NOT has_function_privilege('service_role',item.fn,'EXECUTE')
   THEN RAISE EXCEPTION 'registration contract drift %',item.fn; END IF;
   EXECUTE replace(original,needle,replacement);
   IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
       FROM pg_proc WHERE oid=item.fn) IS DISTINCT FROM item.after_hash
   THEN RAISE EXCEPTION 'registration projection drift %',item.fn; END IF;
 END LOOP;
END $migration$;
COMMIT;
