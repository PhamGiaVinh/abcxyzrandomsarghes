-- Pending after 4836, 4850 and 4864. Existing FT and PT amounts remain untouched.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004870')
 OR to_regprocedure('private.payroll_can_v1(uuid,uuid,text)') IS NULL
 OR to_regprocedure('floor_private.staff_salary_period_lock_v1(uuid,integer,integer)') IS NULL
 THEN RAISE EXCEPTION 'staff_month_catalog_drift'; END IF;
END $$;

-- The submitter can differ from the person who locked each individual salary.
CREATE FUNCTION private.staff_month_independent_v1(c uuid,y integer,m integer,a uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT a IS NOT NULL AND EXISTS (
  SELECT FROM public.staff_salary_periods p
  WHERE p.club_id=c AND p.period_year=y AND p.period_month=m
   AND p.prepared_by<>a AND p.submitted_by<>a
 ) AND EXISTS (
  SELECT FROM public.staff_salary_runs r WHERE r.club_id=c AND r.period_year=y AND r.period_month=m
   AND r.status<>'voided'
 ) AND NOT EXISTS (
  SELECT FROM public.staff_salary_runs r WHERE r.club_id=c AND r.period_year=y AND r.period_month=m
   AND r.status<>'voided' AND (r.locked_by IS NULL OR r.locked_by=a)
 );
$$;

CREATE FUNCTION private.staff_month_guard_v1(c uuid,y integer,m integer,cap text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 PERFORM FROM public.clubs WHERE id=c FOR SHARE;
 PERFORM FROM public.club_accountants WHERE club_id=c AND user_id=a FOR SHARE;
 IF private.payroll_can_v1(c,a,cap) IS NOT TRUE THEN RETURN false; END IF;
 IF cap='approve' THEN
  PERFORM FROM public.staff_salary_periods WHERE club_id=c AND period_year=y AND period_month=m FOR UPDATE;
  RETURN private.staff_month_independent_v1(c,y,m,a);
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION private.staff_month_guard_v1(uuid,integer,integer,text),
 private.staff_month_independent_v1(uuid,integer,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.staff_month_actions_v1(p_club uuid,p_year integer,p_month integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 IF private.payroll_can_v1(p_club,a,'submit') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('actor',a,'club_id',p_club,'year',p_year,'month',p_month,
  'approve',private.payroll_can_v1(p_club,a,'approve') AND private.staff_month_independent_v1(p_club,p_year,p_month,a),
  'pay',private.payroll_can_v1(p_club,a,'pay'));
END $$;
REVOKE ALL ON FUNCTION public.staff_month_actions_v1(uuid,integer,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.staff_month_actions_v1(uuid,integer,integer) TO authenticated;

CREATE TABLE private.staff_month_backup_4870(signature text PRIMARY KEY,original text NOT NULL,installed text NOT NULL);
ALTER TABLE private.staff_month_backup_4870 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.staff_month_backup_4870 FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE r record; f regprocedure; src text; body text; updated text; before_gate text; after_gate text; scope text;
BEGIN
 -- Pin the reviewed 306 and 308 bodies. Keep the original signatures, grants and all state transitions.
 FOR r IN SELECT * FROM (VALUES
  ('public.chot_staff_salary_month(uuid,integer,integer)','submit','bd1d2ecef920c1fa48c76310fb9cf4b14b403ba215a15338569d4eaa20657474'),
  ('public.submit_staff_salary_month(uuid,integer,integer,text)','submit','12c7f37bff92000355ebe255443fd873e65d01d5059985ef67058eafc28c5a46'),
  ('public.approve_staff_salary_month(uuid,integer,integer)','approve','56ace4e7386dadfa4b1a6bb1af6faddf5f6fa02ee65c60acfc2cff10ba688b58'),
  ('public.reject_staff_salary_month(uuid,integer,integer,text)','approve','361571c2c629fb84014d7a81cc946a98f707671300f0de96cd6043a1b2340a8c'),
  ('public.mark_staff_salary_paid(uuid,text,text)','pay','e505f98d9b18b06da237020c59620dc368f1a494927a5c566c752f16b9c3d21f')
 ) AS t(signature,cap,digest) LOOP
  f:=r.signature::regprocedure;
  SELECT pg_get_functiondef(oid),replace(prosrc,chr(13),'') INTO STRICT src,body
   FROM pg_proc WHERE oid=f AND prosecdef AND provolatile='v';
  IF encode(sha256(convert_to(body,'UTF8')),'hex')<>r.digest THEN
   RAISE EXCEPTION 'staff_month_unreviewed_body %',r.signature;
  END IF;
  scope:=CASE WHEN r.cap='pay' THEN 'v_run.club_id' ELSE 'p_club_id' END;
  IF r.cap='approve' THEN
   before_gate:='(public.has_role(v_uid, ''super_admin''::app_role) or public.is_club_owner(v_uid, p_club_id))';
   after_gate:='(public.has_role(v_uid,''super_admin''::app_role) OR public.is_club_owner(v_uid,p_club_id))';
  ELSE
   before_gate:='public._staff_salary_authorised(v_uid, '||scope||')';
   after_gate:='public._staff_salary_authorised(v_uid,'||scope||')';
  END IF;
  updated:=replace(src,before_gate,format('private.payroll_can_v1(%s,v_uid,%L) IS TRUE',scope,r.cap));
  updated:=replace(updated,after_gate,format('private.staff_month_guard_v1(%s,%L) IS TRUE',
   CASE WHEN r.cap='pay' THEN 'v_run.club_id,v_run.period_year,v_run.period_month' ELSE 'p_club_id,p_year,p_month' END,r.cap));
  updated:=replace(updated,'-- OWNER (or super_admin) only — the accountant cannot approve their own report.',
    '-- Require independent review after the period lock.');
  IF strpos(updated,'private.payroll_can_v1(')=0 OR strpos(updated,'private.staff_month_guard_v1(')=0
  THEN RAISE EXCEPTION 'staff_month_guard_missing'; END IF;
  EXECUTE updated;
  INSERT INTO private.staff_month_backup_4870 VALUES(r.signature,src,pg_get_functiondef(f));
 END LOOP;
END $patch$;
COMMIT;
