-- Only change the lookup projection. Preserve ownership, ACLs and the actor check.
DO $guard$
DECLARE
 target constant regprocedure := 'public.lookup_reception_registrations_v1(uuid,text)'::regprocedure;
 definition text;
BEGIN
 SELECT replace(pg_get_functiondef(oid),chr(13),'') INTO STRICT definition
 FROM pg_proc WHERE oid=target AND prosecdef
 AND md5(replace(prosrc,chr(13),''))='b187860ca9a5e99669a2e10df4410d3f';
 EXECUTE replace(replace(definition,
  $from$a.quote_hash=i.quote_hash)accepted,
   (i.expires_at <= statement_timestamp()) AS intent_expired$from$,
  $to$a.quote_hash=i.quote_hash)accepted$to$),
  $from$THEN 'registered' ELSE 'waiting' END,NULL::boolean,NULL::boolean$from$,
  $to$THEN 'registered' ELSE 'waiting' END,NULL::boolean$to$);
 IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND prosecdef
  AND md5(replace(prosrc,chr(13),''))='aa5fbbf7f1359032b096233093de28d4') THEN
  RAISE EXCEPTION 'Unexpected reception lookup definition';
 END IF;
END
$guard$;
