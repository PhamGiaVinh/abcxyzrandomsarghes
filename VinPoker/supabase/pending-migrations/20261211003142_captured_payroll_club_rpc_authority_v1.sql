-- Exact captured LF successor to immutable363; only nine parent fingerprints differ.
-- All22 overload/owner/ACL checks, storage locks and complete replacement bodies remain intact.
-- Additional fresh LF preflight refuses CRLF, unknown metadata and repeated installation.
-- Record actual20261211003142; no fabricated original363 receipt.
-- Recovery: rollback before commit or reviewed forward containment; preserve financial history
-- and scoped access. Never restore global-club-admin payroll authority.
-- E05 payroll club/stage authority. Pending only; no production authorization.
-- Prerequisite: R02 payroll_period_table_authority_v1, exact qualified schema.
-- No financial rows, formulas, stored receipts or existing function ACLs change.
-- ROLLBACK: transaction failure restores all definitions. After commit forward-fix;
-- restoring global-club-admin access would reopen cross-club payroll writes.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
DO $captured_lf$ DECLARE r record;p record;BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_payroll_rpc_parent_drift' USING ERRCODE='55000';END IF;
 FOR r IN SELECT*FROM(VALUES
 ('public._is_payroll_accountant(uuid)','3a946715a41228b468dd0354e16e19ad','{postgres=X/postgres,service_role=X/postgres}'),
('public.assert_payroll_actor(uuid)','91141f1660b516425463b1b8c761bdfe','{postgres=X/postgres,service_role=X/postgres}'),
('public.mark_payroll_paid_secure(uuid,text,timestamp with time zone,text)','05f16d2fd8e9fe763f0279a5cea27ef3','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.prepare_payroll_payment_secure(uuid,text,text)','fff5c140ac6d910d165b182a95d118b7','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.reconcile_payroll_payment_secure(uuid,text,text)','f760fa380c8cd06ef845634ee4faec4e','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.save_payroll_period_secure(uuid,integer,integer,date,date,jsonb)','8e5e8838efac7454c625c7184a1a1561','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.transition_payroll_status(uuid,text,text,uuid,text)','5442ad8c7eedcc6f039d74620223c4ec','{postgres=X/postgres,service_role=X/postgres}'),
('public.transition_payroll_status_secure(uuid,text,text,text)','0e6157ea73d2f0d35a31b2d8fda9b765','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
('public.is_club_accountant(uuid,uuid)','bb83d741e4334ec09910699342b24b79','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 )AS expected(signature,full_md5,acl)LOOP
 SELECT pg_get_functiondef(f.oid)AS definition,f.proowner::regrole::text AS owner,f.proacl::text AS acl INTO p FROM pg_proc f WHERE oid=to_regprocedure(r.signature);
 IF NOT FOUND OR p.owner<>'postgres'OR p.acl IS DISTINCT FROM r.acl OR md5(p.definition)IS DISTINCT FROM r.full_md5 THEN RAISE EXCEPTION 'captured_payroll_rpc_parent_drift' USING ERRCODE='55000';END IF;
 END LOOP;
END $captured_lf$;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.payroll_periods,public.dealer_payroll,public.payment_records IN ACCESS EXCLUSIVE MODE;
DO $storage$ DECLARE storage_fingerprint text; guard_fingerprint text; BEGIN
  SELECT pg_catalog.md5(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
 'table',c.relname,'owner',pg_catalog.pg_get_userbyid(c.relowner),'kind',c.relkind,
 'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
 'acl',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,'grantor',pg_catalog.pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantee::regrole::text,a.privilege_type,a.grantor::regrole::text) FROM pg_catalog.aclexplode(c.relacl) a),
 'columns',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),'notnull',a.attnotnull,'acl',a.attacl,'default',pg_catalog.pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name',k.conname,'definition',pg_catalog.pg_get_constraintdef(k.oid)) ORDER BY k.conname) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
 'triggers',(SELECT pg_catalog.jsonb_agg(pg_catalog.pg_get_triggerdef(t.oid) ORDER BY t.tgname) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal),
 'policies',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,'roles',ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r) END FROM pg_catalog.unnest(p.polroles) r ORDER BY 1),'using',pg_catalog.pg_get_expr(p.polqual,p.polrelid),'check',pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polname) FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid)
) ORDER BY c.relname)::text) INTO storage_fingerprint FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['dealer_payroll','payment_records','payroll_adjustments','payroll_audit_log','payroll_periods']);

IF storage_fingerprint IS DISTINCT FROM '9ca4fa649a02e7624c831305397ae7d2' THEN RAISE EXCEPTION 'payroll_rpc_storage_prerequisite_drift' USING ERRCODE='55000'; END IF;
 SELECT pg_catalog.md5(pg_catalog.jsonb_build_object('definition',pg_catalog.pg_get_functiondef(p.oid),'owner',pg_catalog.pg_get_userbyid(p.proowner),'acl',p.proacl::text,'security_definer',p.prosecdef,'config',p.proconfig)::text) INTO guard_fingerprint FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('floor_private.guard_payroll_adjustment_client_write_v1()');
 IF guard_fingerprint IS DISTINCT FROM '5a9f0ff8e9411a9998318d5d59a95bce' THEN RAISE EXCEPTION 'payroll_rpc_adjustment_guard_drift' USING ERRCODE='55000'; END IF;
END $storage$;

DO $guard$ DECLARE r record; p record; BEGIN
 IF (SELECT count(*) FROM pg_proc dependency JOIN pg_namespace n ON n.oid=dependency.pronamespace
   WHERE n.nspname='public' AND dependency.proname=ANY(ARRAY[E'_is_payroll_accountant',E'assert_payroll_actor',E'mark_payroll_paid',E'mark_payroll_paid_secure',E'prepare_payroll_payment',E'prepare_payroll_payment_secure',E'reconcile_payroll_payment',E'reconcile_payroll_payment_secure',E'save_payroll_period',E'save_payroll_period_secure',E'save_payroll_period_v2',E'transition_payroll_status',E'transition_payroll_status_secure',E'calculate_club_payroll',E'calculate_dealer_payroll',E'cancel_unresolved_payroll_save_v2',E'get_my_dealer_payroll',E'get_payroll_save_receipt_v2',E'is_club_accountant',E'is_club_admin',E'is_club_cashier',E'has_role'])) <> 22 THEN
  RAISE EXCEPTION 'payroll_rpc_overload_drift' USING ERRCODE='55000';
 END IF;
 FOR r IN SELECT * FROM (VALUES
(E'public._is_payroll_accountant(uuid)',E'3a946715a41228b468dd0354e16e19ad',E'3a946715a41228b468dd0354e16e19ad',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.assert_payroll_actor(uuid)',E'91141f1660b516425463b1b8c761bdfe',E'abb8b8453e03d440e55b9cc518c19624',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.mark_payroll_paid(uuid,uuid,text,timestamp with time zone,text)',E'658717bb2a681936955506eb12af16f2',E'990ee65d492d0e8c9ee6a999ee4e3804',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.mark_payroll_paid_secure(uuid,text,timestamp with time zone,text)',E'05f16d2fd8e9fe763f0279a5cea27ef3',E'05f16d2fd8e9fe763f0279a5cea27ef3',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.prepare_payroll_payment(uuid,uuid,text,text)',E'9af5937f04273ab7440913e2fe7e7fc5',E'277a6ba81c4feaf55cf3533b445af8ad',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.prepare_payroll_payment_secure(uuid,text,text)',E'fff5c140ac6d910d165b182a95d118b7',E'fff5c140ac6d910d165b182a95d118b7',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.reconcile_payroll_payment(uuid,uuid,text,text)',E'f0e97613dafce0893b657bb231ee0553',E'1fed6e731bb4fbddb14ac6df941507f2',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.reconcile_payroll_payment_secure(uuid,text,text)',E'f760fa380c8cd06ef845634ee4faec4e',E'f760fa380c8cd06ef845634ee4faec4e',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.save_payroll_period(uuid,integer,integer,date,date,jsonb,uuid)',E'd45568680b0804d9d8eab040ff80463e',E'd67570545253eeec4717ecb4a3d67fc4',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.save_payroll_period_secure(uuid,integer,integer,date,date,jsonb)',E'8e5e8838efac7454c625c7184a1a1561',E'8e5e8838efac7454c625c7184a1a1561',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.save_payroll_period_v2(uuid,integer,integer,date,date,jsonb,uuid)',E'587ac30861f6b79f1e803de7a00528f5',E'769c3be17a974c601af4689bdddad243',E'{postgres=X/postgres,authenticated=X/postgres}',E'postgres'),
(E'public.transition_payroll_status(uuid,text,text,uuid,text)',E'5442ad8c7eedcc6f039d74620223c4ec',E'5442ad8c7eedcc6f039d74620223c4ec',E'{postgres=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.transition_payroll_status_secure(uuid,text,text,text)',E'0e6157ea73d2f0d35a31b2d8fda9b765',E'a184bec05c61fdd60bc67bd3e8fd8629',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.calculate_club_payroll(uuid,date,date)',E'1ad7b735621731f1b99f45938045e61c',E'1115b7a84bf70886770d8395c146ed44',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.calculate_dealer_payroll(uuid,date,date,integer)',E'39b420017474f618ab7134d55a31f38d',E'39b420017474f618ab7134d55a31f38d',E'{postgres=X/postgres}',E'postgres'),
(E'public.cancel_unresolved_payroll_save_v2(uuid,uuid,integer,integer)',E'59a2a7f0e583b01824cf1a48afdc3ae7',E'c46648787744b2933f78d7221eb896e8',E'{postgres=X/postgres,authenticated=X/postgres}',E'postgres'),
(E'public.get_my_dealer_payroll(uuid,integer,integer)',E'45a70f6c4a5d5e61b964ebc2b528292b',E'45a70f6c4a5d5e61b964ebc2b528292b',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.get_payroll_save_receipt_v2(uuid,uuid)',E'a41837424de141b3ffba827dad3ed1ca',E'a41837424de141b3ffba827dad3ed1ca',E'{postgres=X/postgres,authenticated=X/postgres}',E'postgres'),
(E'public.is_club_accountant(uuid,uuid)',E'bb83d741e4334ec09910699342b24b79',E'bb83d741e4334ec09910699342b24b79',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.is_club_admin(uuid,uuid)',E'4ff34cf067c878cf6c3f114f20a95f4e',E'4ff34cf067c878cf6c3f114f20a95f4e',E'{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.is_club_cashier(uuid,uuid)',E'7e84bab5c7fbf01cf80bb3e0b8f17ef6',E'7e84bab5c7fbf01cf80bb3e0b8f17ef6',E'{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}',E'postgres'),
(E'public.has_role(uuid,app_role)',E'187a79a40c4f51499677e49b6aa4e456',E'187a79a40c4f51499677e49b6aa4e456',E'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres,anon=X/postgres}',E'postgres')
) AS expected(identity,baseline,candidate,acl,owner) LOOP
  SELECT pg_get_functiondef(f.oid) AS definition,f.proacl::text AS acl,pg_get_userbyid(f.proowner) AS owner INTO p
   FROM pg_proc f WHERE f.oid=to_regprocedure(r.identity);
  IF NOT FOUND OR md5(p.definition) NOT IN (r.baseline,r.candidate) OR p.acl IS DISTINCT FROM r.acl OR p.owner IS DISTINCT FROM r.owner THEN
   RAISE EXCEPTION 'payroll_rpc_catalog_drift: %',r.identity USING ERRCODE='55000';
  END IF;
 END LOOP;
END $guard$;

CREATE OR REPLACE FUNCTION public.assert_payroll_actor(p_club_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Payroll action requires an authenticated user';
  END IF;

  IF NOT (
    public.has_role(v_uid, 'super_admin'::public.app_role)
    OR public.is_club_cashier(v_uid, p_club_id)
  ) THEN
    RAISE EXCEPTION 'Actor is not authorized for payroll club %', p_club_id;
  END IF;

  RETURN v_uid;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.transition_payroll_status_secure(p_period_id uuid, p_expected_status text, p_new_status text, p_rejection_reason text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid;
  v_club_id uuid;
BEGIN
  SELECT club_id INTO v_club_id
  FROM public.payroll_periods
  WHERE id = p_period_id
  FOR UPDATE;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'Payroll period not found';
  END IF;

  -- Read authority after the period lock, including any wait for another writer.
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Payroll action requires an authenticated user';
  END IF;
  IF (p_expected_status = 'submitted' AND p_new_status IN ('approved','rejected'))
     OR (p_expected_status = 'approved' AND p_new_status = 'locked') THEN
    IF NOT (public.has_role(v_uid,'super_admin'::public.app_role)
      OR public.is_club_admin(v_uid,v_club_id)) THEN
      RAISE EXCEPTION 'payroll_approval_forbidden' USING ERRCODE='42501';
    END IF;
  ELSIF NOT public._is_payroll_accountant(v_club_id) THEN
    v_uid := public.assert_payroll_actor(v_club_id);
  END IF;

  IF NOT (
    (p_expected_status = 'draft' AND p_new_status = 'submitted')
    OR (p_expected_status = 'rejected' AND p_new_status IN ('draft', 'submitted'))
    OR (p_expected_status = 'submitted' AND p_new_status IN ('approved', 'rejected'))
    OR (p_expected_status = 'approved' AND p_new_status = 'locked')
  ) THEN
    RAISE EXCEPTION 'Invalid payroll transition: % -> %', p_expected_status, p_new_status;
  END IF;

  RETURN public.transition_payroll_status(
    p_period_id, p_expected_status, p_new_status, v_uid, p_rejection_reason
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.prepare_payroll_payment(p_period_id uuid, p_user_id uuid, p_payment_method text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_period RECORD;
  v_record_id UUID;
  v_total_net BIGINT;
  v_dealer_count INT;
BEGIN
  SELECT id, club_id, status INTO v_period
  FROM payroll_periods WHERE id = p_period_id FOR UPDATE;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'Payroll period not found';
  END IF;
  IF v_period.status != 'locked' THEN
    RAISE EXCEPTION 'Expected status locked, but current status is %', v_period.status;
  END IF;

  -- server-side authorization: club-linked cashier or admin
  IF NOT (
    public.has_role(p_user_id, 'super_admin'::public.app_role)
    OR public.is_club_cashier(p_user_id, v_period.club_id)
  ) THEN
    RAISE EXCEPTION 'Actor % is not authorized to prepare payment for this club', p_user_id;
  END IF;

  -- snapshot what is owed (server-computed stored rows only)
  SELECT COALESCE(SUM(net_pay_vnd), 0)::BIGINT, COUNT(*)::INT
  INTO v_total_net, v_dealer_count
  FROM dealer_payroll
  WHERE period_id = p_period_id AND status != 'excluded';

  BEGIN
    INSERT INTO payment_records (
      period_id, club_id, status, total_net_vnd, dealer_count,
      payment_method, note, prepared_by, prepared_at
    ) VALUES (
      p_period_id, v_period.club_id, 'prepared', v_total_net, v_dealer_count,
      p_payment_method, p_note, p_user_id, now()
    ) RETURNING id INTO v_record_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'A payment record already exists for this period (double-pay guard)';
  END;

  UPDATE payroll_periods
  SET status = 'payment_prepared',
      payment_prepared_by = p_user_id,
      payment_prepared_at = now(),
      updated_at = now()
  WHERE id = p_period_id;

  INSERT INTO payroll_audit_log (
    table_name, record_id, club_id, action, old_values, new_values, changed_by, reason
  ) VALUES (
    'payroll_periods', p_period_id, v_period.club_id, 'UPDATE',
    jsonb_build_object('status', 'locked'),
    jsonb_build_object('status', 'payment_prepared', 'payment_method', p_payment_method,
                       'total_net_vnd', v_total_net, 'dealer_count', v_dealer_count,
                       'payment_record_id', v_record_id),
    p_user_id, 'PL1 prepare payment'
  );

  RETURN v_record_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.mark_payroll_paid(p_period_id uuid, p_user_id uuid, p_payment_ref text, p_paid_at timestamp with time zone DEFAULT now(), p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_period RECORD;
  v_record RECORD;
BEGIN
  SELECT id, club_id, status INTO v_period
  FROM payroll_periods WHERE id = p_period_id FOR UPDATE;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'Payroll period not found';
  END IF;
  IF v_period.status != 'payment_prepared' THEN
    RAISE EXCEPTION 'Expected status payment_prepared, but current status is %', v_period.status;
  END IF;

  IF p_payment_ref IS NULL OR length(trim(p_payment_ref)) = 0 THEN
    RAISE EXCEPTION 'payment_ref is required to mark a payroll as paid';
  END IF;

  IF NOT (
    public.has_role(p_user_id, 'super_admin'::public.app_role)
    OR public.is_club_cashier(p_user_id, v_period.club_id)
  ) THEN
    RAISE EXCEPTION 'Actor % is not authorized to mark paid for this club', p_user_id;
  END IF;

  SELECT id, status INTO v_record
  FROM payment_records WHERE period_id = p_period_id FOR UPDATE;

  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'No payment record found for this period — run prepare first';
  END IF;
  IF v_record.status != 'prepared' THEN
    RAISE EXCEPTION 'Payment record is already %, cannot pay again (double-pay guard)', v_record.status;
  END IF;

  BEGIN
    UPDATE payment_records
    SET status = 'paid',
        payment_ref = p_payment_ref,
        paid_by = p_user_id,
        paid_at = COALESCE(p_paid_at, now()),
        note = COALESCE(p_note, note),
        updated_at = now()
    WHERE id = v_record.id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'payment_ref % already used for this club (duplicate payment reference)', p_payment_ref;
  END;

  UPDATE payroll_periods
  SET status = 'paid',
      paid_by = p_user_id,
      paid_at = COALESCE(p_paid_at, now()),
      updated_at = now()
  WHERE id = p_period_id;

  INSERT INTO payroll_audit_log (
    table_name, record_id, club_id, action, old_values, new_values, changed_by, reason
  ) VALUES (
    'payroll_periods', p_period_id, v_period.club_id, 'UPDATE',
    jsonb_build_object('status', 'payment_prepared'),
    jsonb_build_object('status', 'paid', 'payment_ref', p_payment_ref,
                       'payment_record_id', v_record.id),
    p_user_id, 'PL1 mark paid'
  );

  RETURN TRUE;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.reconcile_payroll_payment(p_period_id uuid, p_user_id uuid, p_reconciliation_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_period RECORD;
  v_record RECORD;
BEGIN
  SELECT id, club_id, status INTO v_period
  FROM payroll_periods WHERE id = p_period_id FOR UPDATE;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'Payroll period not found';
  END IF;
  IF v_period.status != 'paid' THEN
    RAISE EXCEPTION 'Expected status paid, but current status is %', v_period.status;
  END IF;

  -- reconcile is admin-only
  IF NOT (
    public.has_role(p_user_id, 'super_admin'::public.app_role)
    OR public.is_club_admin(p_user_id, v_period.club_id)
  ) THEN
    RAISE EXCEPTION 'Actor % is not authorized to reconcile (club_admin/super_admin only)', p_user_id;
  END IF;

  SELECT id, status, paid_by INTO v_record
  FROM payment_records WHERE period_id = p_period_id FOR UPDATE;

  IF v_record.id IS NULL OR v_record.status != 'paid' THEN
    RAISE EXCEPTION 'No paid payment record found for this period';
  END IF;

  -- role separation: the person who paid cannot reconcile their own payment
  IF v_record.paid_by = p_user_id THEN
    RAISE EXCEPTION 'Reconciler must be different from the payer (role separation)';
  END IF;

  UPDATE payment_records
  SET status = 'reconciled',
      reconciled_by = p_user_id,
      reconciled_at = now(),
      reconciliation_ref = p_reconciliation_ref,
      reconciliation_note = p_note,
      updated_at = now()
  WHERE id = v_record.id;

  UPDATE payroll_periods
  SET status = 'reconciled',
      reconciled_by = p_user_id,
      reconciled_at = now(),
      updated_at = now()
  WHERE id = p_period_id;

  INSERT INTO payroll_audit_log (
    table_name, record_id, club_id, action, old_values, new_values, changed_by, reason
  ) VALUES (
    'payroll_periods', p_period_id, v_period.club_id, 'UPDATE',
    jsonb_build_object('status', 'paid'),
    jsonb_build_object('status', 'reconciled', 'reconciliation_ref', p_reconciliation_ref,
                       'payment_record_id', v_record.id),
    p_user_id, 'PL1 reconcile payment'
  );

  RETURN TRUE;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.save_payroll_period(p_club_id uuid, p_year integer, p_month integer, p_start_date date, p_end_date date, p_payroll_rows jsonb, p_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_period_id UUID;
  v_row JSONB;
  v_calc JSONB;
  v_dealer_id UUID;
  v_client_gross BIGINT := 0;
  v_client_net BIGINT := 0;
  v_server_gross BIGINT := 0;
  v_server_net BIGINT := 0;
  v_rows_saved INT := 0;
  v_rows_skipped INT := 0;
  v_server jsonb; v_expected jsonb; v_client jsonb; v_server_rows jsonb:='[]'::jsonb;
  v_ids text[]:='{}'; v_id text; v_state text;
  v_keys text[]:=ARRAY['dealer_id','employment_type','monthly_salary_vnd','hourly_rate_vnd','ot_multiplier',
    'total_shifts','total_hours','regular_hours','ot_hours','base_salary_vnd','regular_pay_vnd','ot_pay_vnd',
    'gross_pay_vnd','total_adjustments_vnd','tips_amount_vnd','bhxh_deduction_vnd','bhyt_deduction_vnd',
    'bhtn_deduction_vnd','pit_deduction_vnd','net_pay_vnd','net_pay_after_tax_vnd'];
BEGIN
  IF auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'payroll_actor_mismatch' USING ERRCODE='42501';END IF;
  IF NOT public._is_payroll_accountant(p_club_id) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;
  IF p_year IS NULL OR p_month IS NULL OR p_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'payroll_period_invalid' USING ERRCODE='22023';END IF;
  IF p_start_date IS DISTINCT FROM make_date(p_year,p_month,1)
    OR p_end_date IS DISTINCT FROM (make_date(p_year,p_month,1)+interval '1 month - 1 day')::date THEN
    RAISE EXCEPTION 'payroll_period_dates_mismatch' USING ERRCODE='22023';END IF;
  IF p_payroll_rows IS NULL OR jsonb_typeof(p_payroll_rows)<>'array' THEN
    RAISE EXCEPTION 'payroll_rows_invalid' USING ERRCODE='22023';END IF;
  -- Serialize absent-period creation too; period row lock serializes transitions.
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll-save:'||p_club_id||':'||p_year||':'||p_month,0));
  SELECT status INTO v_state FROM public.payroll_periods
    WHERE club_id=p_club_id AND period_year=p_year AND period_month=p_month FOR UPDATE;
  IF FOUND AND (v_state IS NULL OR v_state NOT IN('draft','rejected')) THEN
    RAISE EXCEPTION 'payroll_period_not_editable' USING ERRCODE='22023';END IF;
  -- Stabilize existing dealer/config/attendance and saved-row inputs while taking
  -- the canonical snapshot. Preserve the calculator's formulas and saved branch.
  PERFORM id FROM public.dealers WHERE club_id=p_club_id ORDER BY id FOR UPDATE;
  PERFORM club_id FROM public.club_settings WHERE club_id=p_club_id FOR SHARE;
  PERFORM a.id FROM public.dealer_attendance a JOIN public.dealers d ON d.id=a.dealer_id
    WHERE d.club_id=p_club_id AND a.check_in_time < ((p_end_date+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
      AND (a.check_out_time IS NULL OR a.check_out_time >= (p_start_date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
    ORDER BY a.id FOR UPDATE OF a;
  PERFORM dp.id FROM public.dealer_payroll dp JOIN public.payroll_periods pp ON pp.id=dp.period_id
    WHERE pp.club_id=p_club_id AND pp.period_year=p_year AND pp.period_month=p_month ORDER BY dp.id FOR UPDATE OF dp;

  IF NOT COALESCE(public._is_payroll_accountant(p_club_id),false) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;
  -- Forward-only boundary: existing saved PT history remains untouched.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_payroll_rows) r
    JOIN public.dealers d ON d.id::text=(r->>'dealer_id') AND d.club_id=p_club_id
    WHERE d.employment_type='part_time' AND NOT EXISTS (
      SELECT 1 FROM public.dealer_payroll dp JOIN public.payroll_periods pp ON pp.id=dp.period_id
      WHERE dp.dealer_id=d.id AND dp.club_id=p_club_id AND pp.club_id=p_club_id
        AND pp.period_start=p_start_date AND pp.period_end=p_end_date
    )
  ) THEN RAISE EXCEPTION 'PT_NEW_PAYABLE_REQUIRES_ACTUAL_HOURS_LEDGER' USING ERRCODE='22023'; END IF;
  v_server:=public.calculate_club_payroll(p_club_id,p_start_date,p_end_date)->'dealers';
  IF v_server IS NULL OR jsonb_typeof(v_server)<>'object' THEN
    RAISE EXCEPTION 'payroll_source_unavailable' USING ERRCODE='22023';END IF;
  FOR v_id,v_expected IN SELECT key,value FROM jsonb_each(v_server) ORDER BY key LOOP
    IF jsonb_typeof(v_expected)<>'object' OR v_expected->>'dealer_id' IS DISTINCT FROM v_id OR v_expected ? 'error' THEN
      RAISE EXCEPTION 'payroll_source_incomplete' USING ERRCODE='22023';END IF;
  END LOOP;
  IF jsonb_array_length(p_payroll_rows)<>(SELECT count(*) FROM jsonb_object_keys(v_server)) THEN
    RAISE EXCEPTION 'payroll_roster_changed' USING ERRCODE='22023';END IF;
  FOR v_client IN SELECT value FROM jsonb_array_elements(p_payroll_rows) LOOP
    v_id:=v_client->>'dealer_id';
    IF v_id IS NULL OR v_id=ANY(v_ids) OR NOT v_server ? v_id THEN
      RAISE EXCEPTION 'payroll_dealer_identity_conflict' USING ERRCODE='22023';END IF;
    v_ids:=array_append(v_ids,v_id);v_expected:=v_server->v_id;
    IF EXISTS(SELECT 1 FROM unnest(v_keys) k WHERE COALESCE(v_client->k,'null'::jsonb) IS DISTINCT FROM COALESCE(v_expected->k,'null'::jsonb)) THEN
      RAISE EXCEPTION 'payroll_source_changed_refresh_required' USING ERRCODE='22023';END IF;
    v_server_rows:=v_server_rows||jsonb_build_array(v_expected);
  END LOOP;
  -- The existing writer consumes server rows, never the browser money snapshot.
  p_payroll_rows:=v_server_rows;
  PERFORM set_config('app.current_user_id', p_user_id::TEXT, TRUE);

  SELECT id INTO v_period_id
  FROM payroll_periods
  WHERE club_id = p_club_id AND period_year = p_year AND period_month = p_month
  FOR UPDATE;

  IF v_period_id IS NULL THEN
    INSERT INTO payroll_periods (club_id, period_year, period_month, period_start, period_end, status, calculated_by)
    VALUES (p_club_id, p_year, p_month, p_start_date, p_end_date, 'draft', p_user_id)
    RETURNING id INTO v_period_id;
  ELSE
    IF EXISTS (SELECT 1 FROM payroll_periods WHERE id = v_period_id AND status IN ('locked','payment_prepared','paid','reconciled')) THEN
      RAISE EXCEPTION 'Payroll period is locked or in payment lifecycle and cannot be modified. Period ID: %', v_period_id;
    END IF;
    UPDATE payroll_periods SET calculated_by = p_user_id, updated_at = now() WHERE id = v_period_id;
  END IF;

  -- B7: SERVER RECOMPUTE ON SAVE - client-supplied amounts are IGNORED.
  -- The payload only selects WHICH dealers to include (roster); every stored
  -- number comes from calculate_dealer_payroll() server-side at save instant.
  FOR v_row IN SELECT * FROM jsonb_array_elements(p_payroll_rows) LOOP
    v_dealer_id := (v_row->>'dealer_id')::UUID;

    -- roster guard: dealer must belong to this club and be active
    IF NOT EXISTS (
      SELECT 1 FROM dealers d
      WHERE d.id = v_dealer_id AND d.club_id = p_club_id AND d.status = 'active'
    ) THEN
      v_rows_skipped := v_rows_skipped + 1;
      CONTINUE;
    END IF;

    v_calc := calculate_dealer_payroll(v_dealer_id, p_start_date, p_end_date);
    IF v_calc ? 'error' THEN
      v_rows_skipped := v_rows_skipped + 1;
      CONTINUE;
    END IF;

    -- client-vs-server drift accounting for the audit trail
    v_client_gross := v_client_gross + COALESCE(NULLIF(v_row->>'gross_pay_vnd','')::NUMERIC, 0)::BIGINT;
    v_client_net   := v_client_net   + COALESCE(NULLIF(v_row->>'net_pay_vnd','')::NUMERIC, 0)::BIGINT;
    v_server_gross := v_server_gross + COALESCE((v_calc->>'gross_pay_vnd')::NUMERIC, 0)::BIGINT;
    v_server_net   := v_server_net   + COALESCE((v_calc->>'net_pay_vnd')::NUMERIC, 0)::BIGINT;

    INSERT INTO dealer_payroll (
      dealer_id, club_id, period_id, employment_type, monthly_salary_vnd,
      hourly_rate_vnd, ot_multiplier, total_shifts, total_hours, regular_hours,
      ot_hours, base_salary_vnd, regular_pay_vnd, ot_pay_vnd, gross_pay_vnd,
      total_adjustments_vnd, tips_amount_vnd, bhxh_deduction_vnd,
      bhyt_deduction_vnd, bhtn_deduction_vnd, pit_deduction_vnd,
      net_pay_vnd, net_pay_after_tax_vnd, status, calculated_by
    ) VALUES (
      v_dealer_id, p_club_id, v_period_id,
      v_calc->>'employment_type',
      (v_calc->>'monthly_salary_vnd')::NUMERIC,
      (v_calc->>'hourly_rate_vnd')::NUMERIC,
      (v_calc->>'ot_multiplier')::NUMERIC,
      (v_calc->>'total_shifts')::INT,
      (v_calc->>'total_hours')::NUMERIC,
      (v_calc->>'regular_hours')::NUMERIC,
      (v_calc->>'ot_hours')::NUMERIC,
      (v_calc->>'base_salary_vnd')::NUMERIC,
      (v_calc->>'regular_pay_vnd')::NUMERIC,
      (v_calc->>'ot_pay_vnd')::NUMERIC,
      (v_calc->>'gross_pay_vnd')::NUMERIC,
      (v_calc->>'total_adjustments_vnd')::NUMERIC,
      COALESCE((v_calc->>'tips_amount_vnd')::NUMERIC, 0)::BIGINT,
      COALESCE((v_calc->>'bhxh_deduction_vnd')::NUMERIC, 0)::BIGINT,
      COALESCE((v_calc->>'bhyt_deduction_vnd')::NUMERIC, 0)::BIGINT,
      COALESCE((v_calc->>'bhtn_deduction_vnd')::NUMERIC, 0)::BIGINT,
      COALESCE((v_calc->>'pit_deduction_vnd')::NUMERIC, 0)::BIGINT,
      (v_calc->>'net_pay_vnd')::NUMERIC,
      COALESCE((v_calc->>'net_pay_after_tax_vnd')::NUMERIC, (v_calc->>'net_pay_vnd')::NUMERIC)::BIGINT,
      'pending', p_user_id
    )
    ON CONFLICT (period_id, dealer_id) DO UPDATE SET
      employment_type = EXCLUDED.employment_type,
      monthly_salary_vnd = EXCLUDED.monthly_salary_vnd,
      hourly_rate_vnd = EXCLUDED.hourly_rate_vnd,
      ot_multiplier = EXCLUDED.ot_multiplier,
      total_shifts = EXCLUDED.total_shifts,
      total_hours = EXCLUDED.total_hours,
      regular_hours = EXCLUDED.regular_hours,
      ot_hours = EXCLUDED.ot_hours,
      base_salary_vnd = EXCLUDED.base_salary_vnd,
      regular_pay_vnd = EXCLUDED.regular_pay_vnd,
      ot_pay_vnd = EXCLUDED.ot_pay_vnd,
      gross_pay_vnd = EXCLUDED.gross_pay_vnd,
      total_adjustments_vnd = EXCLUDED.total_adjustments_vnd,
      tips_amount_vnd = EXCLUDED.tips_amount_vnd,
      bhxh_deduction_vnd = EXCLUDED.bhxh_deduction_vnd,
      bhyt_deduction_vnd = EXCLUDED.bhyt_deduction_vnd,
      bhtn_deduction_vnd = EXCLUDED.bhtn_deduction_vnd,
      pit_deduction_vnd = EXCLUDED.pit_deduction_vnd,
      net_pay_vnd = EXCLUDED.net_pay_vnd,
      net_pay_after_tax_vnd = EXCLUDED.net_pay_after_tax_vnd,
      status = EXCLUDED.status,
      calculated_by = EXCLUDED.calculated_by,
      updated_at = now();
    v_rows_saved := v_rows_saved + 1;
  END LOOP;

  -- Soft-delete: mark excluded instead of hard delete
  -- Preserves adjustments linked to excluded dealer rows
  UPDATE dealer_payroll
  SET status = 'excluded', updated_at = now()
  WHERE period_id = v_period_id
    AND dealer_id NOT IN (
      SELECT (elem->>'dealer_id')::UUID
      FROM jsonb_array_elements(p_payroll_rows) AS elem
    );

  -- B7: audit the save with client-vs-server drift evidence
  INSERT INTO payroll_audit_log (
    table_name, record_id, club_id, action, old_values, new_values, changed_by, reason
  ) VALUES (
    'payroll_periods', v_period_id, p_club_id, 'UPDATE',
    jsonb_build_object('client_gross_total', v_client_gross, 'client_net_total', v_client_net),
    jsonb_build_object('server_gross_total', v_server_gross, 'server_net_total', v_server_net,
                       'rows_saved', v_rows_saved, 'rows_skipped', v_rows_skipped),
    p_user_id, 'B7 server recompute on save'
  );

  RETURN v_period_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.save_payroll_period_v2(p_club_id uuid, p_year integer, p_month integer, p_start_date date, p_end_date date, p_payroll_rows jsonb, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();payload_hash text;receipt floor_private.payroll_save_receipts_v2%ROWTYPE;
 period uuid;response jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'payroll_auth_required' USING ERRCODE='42501';END IF;
 IF NOT COALESCE(public._is_payroll_accountant(p_club_id),false) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;
 IF p_request_id IS NULL THEN RAISE EXCEPTION 'payroll_request_required' USING ERRCODE='22023';END IF;
 payload_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(pg_catalog.jsonb_build_object(
   'club',p_club_id,'year',p_year,'month',p_month,'start',p_start_date,'end',p_end_date,'rows',p_payroll_rows)::text,'UTF8'),'sha256'),'hex');
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('payroll-save-receipt:'||actor||':'||p_request_id,0));
  IF NOT COALESCE(public._is_payroll_accountant(p_club_id),false) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;

 SELECT * INTO receipt FROM floor_private.payroll_save_receipts_v2 r WHERE r.actor_id=actor AND r.request_id=p_request_id;
 IF FOUND THEN
   IF receipt.club_id IS DISTINCT FROM p_club_id OR receipt.payload_hash IS DISTINCT FROM payload_hash THEN
     RAISE EXCEPTION 'payroll_request_payload_conflict' USING ERRCODE='22023';END IF;
   RETURN receipt.response;
 END IF;
 period:=public.save_payroll_period_secure(p_club_id,p_year,p_month,p_start_date,p_end_date,p_payroll_rows);
 response:=pg_catalog.jsonb_build_object('ok',true,'outcome','saved','requestId',p_request_id,
   'periodId',period,'clubId',p_club_id,'year',p_year,'month',p_month,'savedCount',pg_catalog.jsonb_array_length(p_payroll_rows));
 INSERT INTO floor_private.payroll_save_receipts_v2(actor_id,request_id,club_id,payload_hash,response)
 VALUES(actor,p_request_id,p_club_id,payload_hash,response);
 RETURN response;
END $function$
;

CREATE OR REPLACE FUNCTION public.cancel_unresolved_payroll_save_v2(p_request_id uuid, p_club_id uuid, p_year integer, p_month integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();receipt floor_private.payroll_save_receipts_v2%ROWTYPE;response jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'payroll_auth_required' USING ERRCODE='42501';END IF;
 IF NOT COALESCE(public._is_payroll_accountant(p_club_id),false) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;
 IF p_request_id IS NULL OR p_year IS NULL OR p_month IS NULL THEN RAISE EXCEPTION 'payroll_cancel_scope_required' USING ERRCODE='22023';END IF;
 PERFORM pg_catalog.make_date(p_year,p_month,1);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('payroll-save-receipt:'||actor||':'||p_request_id,0));
  IF NOT COALESCE(public._is_payroll_accountant(p_club_id),false) THEN PERFORM public.assert_payroll_actor(p_club_id);END IF;

 SELECT * INTO receipt FROM floor_private.payroll_save_receipts_v2 r WHERE r.actor_id=actor AND r.request_id=p_request_id;
 IF FOUND THEN
   IF receipt.club_id IS DISTINCT FROM p_club_id OR (receipt.response->>'year')::integer IS DISTINCT FROM p_year
      OR (receipt.response->>'month')::integer IS DISTINCT FROM p_month THEN
     RAISE EXCEPTION 'payroll_request_payload_conflict' USING ERRCODE='22023';END IF;
   RETURN receipt.response;
 END IF;
 response:=pg_catalog.jsonb_build_object('ok',true,'outcome','cancelled','requestId',p_request_id,
   'periodId',NULL,'clubId',p_club_id,'year',p_year,'month',p_month,'savedCount',0);
 -- A late original save sees a different hash and must reject before any write.
 INSERT INTO floor_private.payroll_save_receipts_v2(actor_id,request_id,club_id,payload_hash,response)
 VALUES(actor,p_request_id,p_club_id,'cancelled',response);
 RETURN response;
END $function$
;

CREATE OR REPLACE FUNCTION public.calculate_club_payroll(p_club_id uuid, p_start_date date, p_end_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dealer RECORD;
  v_results JSONB := '{}'::JSONB;
  v_payroll JSONB;
  v_period_id UUID;
  v_dealer_payroll RECORD;
  v_total_adjustments BIGINT;
BEGIN
  -- [ACCT-GATE] P0-6 security fix: previously NO authz — any authenticated user could
  -- read any club's payroll. Roles below = all legitimate consumers + accountant.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.has_role(auth.uid(), 'super_admin'::public.app_role)
    OR public.is_club_cashier(auth.uid(), p_club_id)
    OR public.is_club_accountant(auth.uid(), p_club_id)
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_period_id
  FROM payroll_periods
  WHERE club_id = p_club_id
    AND period_start = p_start_date
    AND period_end = p_end_date;

  IF FOUND THEN
    FOR v_dealer_payroll IN
      SELECT dp.*, d.full_name, d.standard_hours_per_shift, d.ot_multiplier AS dealer_ot_mult
      FROM dealer_payroll dp
      JOIN dealers d ON d.id = dp.dealer_id
      WHERE dp.period_id = v_period_id
        AND dp.club_id = p_club_id
        AND dp.status != 'excluded'
      ORDER BY d.full_name
    LOOP
      SELECT COALESCE(SUM(
        CASE adjustment_type
          WHEN 'BONUS' THEN amount_vnd
          WHEN 'PENALTY' THEN -amount_vnd
          WHEN 'DEDUCTION' THEN -amount_vnd
          WHEN 'ADVANCE' THEN -amount_vnd
          WHEN 'OTHER' THEN amount_vnd
          ELSE 0
        END
      ), 0)
      INTO v_total_adjustments
      FROM payroll_adjustments
      WHERE payroll_id = v_dealer_payroll.id;

      v_payroll := jsonb_build_object(
        'dealer_id', v_dealer_payroll.dealer_id,
        'full_name', v_dealer_payroll.full_name,
        'employment_type', v_dealer_payroll.employment_type,
        'monthly_salary_vnd', v_dealer_payroll.monthly_salary_vnd,
        'hourly_rate_vnd', v_dealer_payroll.hourly_rate_vnd,
        'standard_hours_per_shift', COALESCE(v_dealer_payroll.standard_hours_per_shift, 8),
        'ot_multiplier', COALESCE(v_dealer_payroll.dealer_ot_mult, 1.5),
        'total_shifts', COALESCE(v_dealer_payroll.total_shifts, 0),
        'total_hours', COALESCE(v_dealer_payroll.total_hours, 0),
        'regular_hours', COALESCE(v_dealer_payroll.regular_hours, 0),
        'ot_hours', COALESCE(v_dealer_payroll.ot_hours, 0),
        'base_salary_vnd', COALESCE(v_dealer_payroll.base_salary_vnd, 0),
        'regular_pay_vnd', COALESCE(v_dealer_payroll.regular_pay_vnd, 0),
        'ot_pay_vnd', COALESCE(v_dealer_payroll.ot_pay_vnd, 0),
        'gross_pay_vnd', COALESCE(v_dealer_payroll.gross_pay_vnd, 0),
        'total_adjustments_vnd', COALESCE(v_total_adjustments, 0),
        'tips_amount_vnd', COALESCE(v_dealer_payroll.tips_amount_vnd, 0),
        'bhxh_deduction_vnd', COALESCE(v_dealer_payroll.bhxh_deduction_vnd, 0),
        'bhyt_deduction_vnd', COALESCE(v_dealer_payroll.bhyt_deduction_vnd, 0),
        'bhtn_deduction_vnd', COALESCE(v_dealer_payroll.bhtn_deduction_vnd, 0),
        'pit_deduction_vnd', COALESCE(v_dealer_payroll.pit_deduction_vnd, 0),
        -- B5: saved-path net = stored after-tax + live adjustments (post-save adjustments stay visible; stored rows untouched)
        'net_pay_vnd', COALESCE(v_dealer_payroll.net_pay_after_tax_vnd, 0) + COALESCE(v_total_adjustments, 0),
        'net_pay_after_tax_vnd', COALESCE(v_dealer_payroll.net_pay_after_tax_vnd, 0),
        'shifts', '[]'::JSONB
      );

      v_results := v_results || jsonb_build_object(v_dealer_payroll.dealer_id::text, v_payroll);
    END LOOP;
  ELSE
    FOR v_dealer IN
      SELECT id FROM dealers
      WHERE club_id = p_club_id AND status = 'active' AND employment_type IS DISTINCT FROM 'part_time' /* PT new payable uses actual-hours ledger only; saved branch above remains final. */
      ORDER BY full_name
    LOOP
      v_payroll := calculate_dealer_payroll(v_dealer.id, p_start_date, p_end_date);
      v_results := v_results || jsonb_build_object(v_dealer.id::text, v_payroll);
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'club_id', p_club_id,
    'period_start', p_start_date,
    'period_end', p_end_date,
    'dealers', v_results
  );
END;
$function$
;
COMMIT;
