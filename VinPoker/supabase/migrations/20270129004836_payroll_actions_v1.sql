-- Pending 4836, following payroll_workspace_scope_v1. No change to money or payment formulas.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004836')
 OR to_regprocedure('public.payroll_club_scope_v1(uuid,boolean)') IS NULL
 OR EXISTS(SELECT FROM unnest(ARRAY['public.transition_payroll_status(uuid,text,text,uuid,text)',
 'public.prepare_payroll_payment(uuid,uuid,text,text)','public.mark_payroll_paid(uuid,uuid,text,timestamptz,text)',
 'public.reconcile_payroll_payment(uuid,uuid,text,text)']) f
 WHERE has_function_privilege('authenticated',f,'EXECUTE') OR has_function_privilege('anon',f,'EXECUTE'))
 THEN RAISE EXCEPTION 'payroll_actions_catalog_drift'; END IF;
END $$;
CREATE TABLE private.payroll_delegation_v1(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, club_id uuid NOT NULL,
 accountant_id uuid NOT NULL,actor uuid NOT NULL,owner_id uuid NOT NULL,
 capability text NOT NULL CHECK(capability IN ('approve','pay','void')),
 enabled boolean NOT NULL,changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payroll_delegation_latest_v1 ON private.payroll_delegation_v1(club_id,accountant_id,capability,event_id DESC);
ALTER TABLE private.payroll_delegation_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.payroll_delegation_v1 FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.payroll_can_v1(c uuid,a uuid,cap text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT a IS NOT NULL AND cap IN ('submit','approve','pay','void','reconcile') AND EXISTS(
 SELECT FROM public.clubs k WHERE k.id=c AND (k.owner_id=a OR EXISTS(
  SELECT FROM public.club_accountants m WHERE m.club_id=c AND m.user_id=a AND
  (cap='submit' OR (SELECT g.enabled AND g.owner_id=k.owner_id AND g.actor=m.user_id
    FROM private.payroll_delegation_v1 g WHERE g.club_id=c AND g.accountant_id=m.id AND g.capability=cap
    ORDER BY g.event_id DESC LIMIT 1)))))
$$;
CREATE FUNCTION public.set_payroll_delegate_v1(p_club uuid,p_accountant uuid,p_actor uuid,p_action text,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();
BEGIN
 IF p_enabled IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','pay','void') THEN RAISE invalid_parameter_value; END IF;
 PERFORM FROM public.clubs WHERE id=p_club AND owner_id=a FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 PERFORM FROM public.club_accountants WHERE id=p_accountant AND club_id=p_club AND user_id=p_actor FOR UPDATE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 IF private.payroll_can_v1(p_club,p_actor,p_action) IS DISTINCT FROM p_enabled THEN
  INSERT INTO private.payroll_delegation_v1(club_id,accountant_id,actor,owner_id,capability,enabled)
  VALUES(p_club,p_accountant,p_actor,a,p_action,p_enabled);
 END IF;
 RETURN true;
END $$;
CREATE FUNCTION private.require_payroll_v1(c uuid,period uuid,cap text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); maker uuid; submitter uuid;
BEGIN
 IF private.payroll_can_v1(c,a,cap) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 IF period IS NOT NULL THEN
  SELECT calculated_by,submitted_by INTO maker,submitter FROM public.payroll_periods WHERE club_id=c AND id=period FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF cap='approve' AND (maker IS NULL OR submitter IS NULL OR a IN(maker,submitter)) THEN
   RAISE insufficient_privilege USING MESSAGE='payroll_separation_of_duties'; END IF;
 ELSIF cap<>'void' THEN RAISE insufficient_privilege;
 END IF;
 -- Lock the current owner and membership until the financial writer returns.
 PERFORM FROM public.clubs WHERE id=c FOR SHARE;
 PERFORM FROM public.club_accountants WHERE club_id=c AND user_id=a FOR SHARE;
 IF private.payroll_can_v1(c,a,cap) IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 RETURN a;
END $$;
CREATE FUNCTION public.payroll_actions_v1(p_club uuid,p_period uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid();owner boolean;independent boolean:=false;
BEGIN
 IF private.payroll_can_v1(p_club,a,'submit') IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 SELECT owner_id=a INTO owner FROM public.clubs WHERE id=p_club;
 IF p_period IS NOT NULL THEN
  SELECT calculated_by IS NOT NULL AND submitted_by IS NOT NULL AND a NOT IN(calculated_by,submitted_by)
  INTO independent FROM public.payroll_periods WHERE id=p_period AND club_id=p_club;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 END IF;
 RETURN jsonb_build_object('club',p_club,'period',p_period,'actor',a,'owner',owner,
 'submit',true,'approve',independent AND private.payroll_can_v1(p_club,a,'approve'),
 'pay',private.payroll_can_v1(p_club,a,'pay'),'void',private.payroll_can_v1(p_club,a,'void'),'reconcile',owner,
 'accounts',CASE WHEN owner THEN (SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'actor',m.user_id,'name',p.display_name,
  'approve',private.payroll_can_v1(p_club,m.user_id,'approve'),
  'pay',private.payroll_can_v1(p_club,m.user_id,'pay'),
  'void',private.payroll_can_v1(p_club,m.user_id,'void')) ORDER BY m.id),'[]')
  FROM public.club_accountants m LEFT JOIN public.profiles p ON p.user_id=m.user_id
  WHERE m.club_id=p_club AND m.user_id<>a) ELSE '[]'::jsonb END);
END $$;
REVOKE ALL ON FUNCTION private.payroll_can_v1(uuid,uuid,text),private.require_payroll_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean),public.payroll_actions_v1(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_payroll_delegate_v1(uuid,uuid,uuid,text,boolean),public.payroll_actions_v1(uuid,uuid) TO authenticated;

-- Retain exact reviewed definer wrappers, including the existing compare-and-swap graph and audit.
CREATE TABLE private.payroll_wrapper_backup_4836(signature text PRIMARY KEY,original text NOT NULL,installed text NOT NULL);
REVOKE ALL ON private.payroll_wrapper_backup_4836 FROM PUBLIC,anon,authenticated;
DO $patch$
DECLARE r record; old_body text; new_body text; target regprocedure;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.transition_payroll_status_secure(uuid,text,text,text)',1,
 'CASE WHEN p_expected_status IS NULL THEN NULL WHEN p_new_status IN (''draft'',''submitted'') THEN ''submit'' WHEN p_new_status IN (''approved'',''rejected'',''locked'') THEN ''approve'' END'),
 ('public.prepare_payroll_payment_secure(uuid,text,text)',1,'''pay'''),
 ('public.mark_payroll_paid_secure(uuid,text,timestamptz,text)',1,'''pay'''),
 ('public.reconcile_payroll_payment_secure(uuid,text,text)',1,'''reconcile'''),
 ('public.void_dealer_payroll_statement(uuid,text)',2,'''void''')
 ) v(signature,expected,cap) LOOP
  target:=r.signature::regprocedure;
  SELECT pg_get_functiondef(oid) INTO STRICT old_body FROM pg_proc WHERE oid=target AND prosecdef AND proowner='postgres'::regrole;
  IF r.expected=2 THEN
   IF old_body NOT LIKE '%PAYROLL_STATEMENT_ALREADY_PAID_OR_NOT_VOIDABLE%' THEN RAISE EXCEPTION 'statement_guard_drift'; END IF;
   new_body:=replace(old_body,'public._assert_dealer_payroll_statement_actor(v_statement.club_id)',
    'private.require_payroll_v1(v_statement.club_id,NULL,''void'')');
  ELSE
   new_body:=replace(old_body,'public.assert_payroll_actor(v_club_id)',
    'private.require_payroll_v1(v_club_id,p_period_id,'||r.cap||')');
  END IF;
  IF array_length(string_to_array(new_body,'private.require_payroll_v1('),1)<>r.expected+1
    OR new_body LIKE '%assert_payroll_actor(%' OR new_body LIKE '%_assert_dealer_payroll_statement_actor(%'
    OR new_body=old_body THEN RAISE EXCEPTION 'payroll_wrapper_drift %',r.signature; END IF;
  EXECUTE new_body;
  INSERT INTO private.payroll_wrapper_backup_4836 VALUES(r.signature,old_body,pg_get_functiondef(target));
 END LOOP;
END $patch$;
COMMIT;
