-- Requires 4836-39 and 4850. Keep legacy direct payment scope owner-only.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004859')
 OR to_regprocedure('private.require_pt_payment_4838(uuid,boolean)') IS NULL
 THEN RAISE EXCEPTION 'pt_guard_catalog'; END IF;
END $$;
CREATE TABLE private.pt_guards_4859(signature text PRIMARY KEY, original text NOT NULL, installed text NOT NULL);
REVOKE ALL ON private.pt_guards_4859 FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE r record; f regprocedure; src text; dst text; needle text; pos int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.pay_staff_pt_balance(uuid,text,text,text,text)','v_staff'),
 ('public.pay_part_time_balance(uuid,text,text,text,text)','v_dealer'),
 ('private.staff_pt_cash_4839(uuid,text,text,text,text)','v_staff'),
 ('private.require_payroll_v1(uuid,uuid,text)','require'),
 ('public.payroll_actions_v1(uuid,uuid)','actions')
 ) v(signature,kind) LOOP
  f:=r.signature::regprocedure;
  SELECT pg_get_functiondef(oid) INTO STRICT src FROM pg_proc WHERE oid=f AND prosecdef AND proowner='postgres'::regrole;
  IF r.kind='require' THEN
   -- Bind the writer to the membership row it just locked. Keep owner reads intact.
   needle:='PERFORM FROM public.club_accountants WHERE club_id=c AND user_id=a FOR SHARE;';
   dst:=replace(src,needle,needle||E'\n IF cap=''submit'' AND NOT FOUND THEN RAISE insufficient_privilege; END IF;');
  ELSIF r.kind='actions' THEN
   dst:=replace(src,'''submit'',true,','''submit'',EXISTS(SELECT FROM public.club_accountants WHERE club_id=p_club AND user_id=a),');
  ELSE
   needle:='public.has_role(v_actor, ''super_admin''::app_role)';
   IF (length(src)-length(replace(src,needle,'')))/length(needle)<>2 OR src ILIKE '%club_cashiers%' OR src ILIKE '%club_admin%'
   THEN RAISE EXCEPTION 'pt_authority_drift %',f; END IF;
   -- Check before locking and again after the last wait, including receipt retries.
   -- Keep the narrower original predicates, removing the global role shortcut.
   dst:=replace(replace(src,chr(13)||chr(10),chr(10)),needle,'false');
   needle:='if not ('||chr(10)||'    false';
   IF (length(dst)-length(replace(dst,needle,'')))/length(needle)<>2 THEN RAISE EXCEPTION 'pt_lock_drift %',f; END IF;
   pos:=strpos(dst,needle);
   dst:=left(dst,pos-1)||format('perform private.require_pt_payment_4838(%s.club_id,false);',r.kind)||E'\n  '||
        needle||replace(substr(dst,pos+length(needle)),needle,format('perform private.require_pt_payment_4838(%s.club_id,true);',r.kind)||E'\n  '||needle);
  END IF;
  IF src=dst THEN RAISE EXCEPTION 'pt_guard_drift %',f; END IF;
  EXECUTE dst;
  INSERT INTO private.pt_guards_4859 VALUES(r.signature,src,pg_get_functiondef(f));
 END LOOP;
END $patch$;
-- All tenders, including future writers. No destructive void of paid originals.
CREATE FUNCTION private.pt_receipt_guard_4859() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.voided_at IS DISTINCT FROM OLD.voided_at THEN RAISE insufficient_privilege; END IF;
 ELSIF NEW.voided_at IS NOT NULL OR NEW.paid_by IS DISTINCT FROM private.require_pt_payment_4838(NEW.club_id,true) THEN
  RAISE insufficient_privilege;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.pt_receipt_guard_4859() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER pt_receipt_guard_4859 BEFORE INSERT OR UPDATE OF voided_at ON public.staff_pt_wage_payments
 FOR EACH ROW EXECUTE FUNCTION private.pt_receipt_guard_4859();
CREATE TRIGGER pt_receipt_guard_4859 BEFORE INSERT OR UPDATE OF voided_at ON public.dealer_pt_wage_payments
 FOR EACH ROW EXECUTE FUNCTION private.pt_receipt_guard_4859();
COMMIT;
