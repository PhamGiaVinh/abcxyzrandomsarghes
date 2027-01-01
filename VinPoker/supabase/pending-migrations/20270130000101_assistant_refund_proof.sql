-- Require Cashier payment evidence at the buy close. No updates to receipts or payouts.
BEGIN;
DO $migration$
DECLARE fn constant regprocedure:='public.assistant_tour_funding(uuid,date,integer,uuid)'::regprocedure;
 body text; original text;
BEGIN
 SELECT replace(prosrc,chr(13),''),pg_get_functiondef(oid) INTO STRICT body,original
 FROM pg_proc WHERE oid=fn AND prosecdef AND prorettype='jsonb'::regtype;
 IF encode(sha256(convert_to(body,'UTF8')),'hex')<>'dd6068221187bf4143e1ac38097d396103053654fcc0c5b6acbbd77274703990'
   OR has_function_privilege('anon',fn,'EXECUTE')
   OR has_function_privilege('service_role',fn,'EXECUTE')
   OR NOT has_function_privilege('authenticated',fn,'EXECUTE')
 THEN RAISE EXCEPTION 'funding contract drift'; END IF;
 EXECUTE replace(original,$part$f.status='paid'$part$,$part$f.status='paid' AND f.paid_by IS NOT NULL AND f.requested_at>=r.cashier_paid_at AND f.paid_at BETWEEN f.requested_at AND captured$part$);
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid=fn) IS DISTINCT FROM 'eab63f87631174215792de7315bc90d8f83629cb47904a6771b48e2604efa79b'
 THEN RAISE EXCEPTION 'funding proof drift'; END IF;
END $migration$;
COMMIT;
