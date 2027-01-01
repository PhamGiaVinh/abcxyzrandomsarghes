-- Apply after retirement guards. Limit draft mutations, preserve actor-bound readback.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004861')
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.club_accountants'::regclass AND tgname='payroll_accountant_retire_v1' AND tgenabled IN ('O','A'))
 OR NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.clubs'::regclass AND tgname='payroll_owner_retire_v1' AND tgenabled IN ('O','A'))
 OR has_function_privilege('authenticated','public.save_payroll_period(uuid,integer,integer,date,date,jsonb,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.save_payroll_period(uuid,integer,integer,date,date,jsonb,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'draft_catalog_drift'; END IF;
END $$;
CREATE TABLE private.draft_guards_4861(signature text PRIMARY KEY,original text NOT NULL,installed text NOT NULL);
REVOKE ALL ON private.draft_guards_4861 FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE r record; f regprocedure; src text; dst text;
 guard constant text:=$g$
 PERFORM FROM public.club_accountants WHERE club_id=p_club_id AND user_id=auth.uid() FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
$g$;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.save_payroll_period_secure(uuid,integer,integer,date,date,jsonb)','b126c8216ad7f409d0e3cbfc097a964f',true),
 ('public.save_payroll_period_v2(uuid,integer,integer,date,date,jsonb,uuid)','2e310a941a29febb5cb42f5b6a99dd02',false),
 ('public.cancel_unresolved_payroll_save_v2(uuid,uuid,integer,integer)','426531fb44b6055ce9228abd1fb07dbf',false)
 ) v(signature,digest,direct) LOOP
  f:=r.signature::regprocedure;
  SELECT pg_get_functiondef(oid) INTO STRICT src FROM pg_proc WHERE oid=f AND prosecdef
   AND proowner='postgres'::regrole AND md5(replace(prosrc,chr(13),''))=r.digest;
  IF r.direct THEN
   dst:=replace(src,'BEGIN','BEGIN'||guard);
  ELSE
   -- Deny before taking the request mutex and recheck membership after it.
   dst:=replace(src,'THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;','THEN RAISE insufficient_privilege;END IF;');
   IF dst=src THEN RAISE EXCEPTION 'draft_actor_drift'; END IF;
   dst:=replace(dst,'SELECT * INTO receipt',guard||' SELECT * INTO receipt');
  END IF;
  IF strpos(dst,guard)=0 THEN RAISE EXCEPTION 'draft_guard_drift'; END IF;
  EXECUTE dst;
  INSERT INTO private.draft_guards_4861 VALUES(r.signature,src,pg_get_functiondef(f));
 END LOOP;
END $patch$;
COMMIT;
