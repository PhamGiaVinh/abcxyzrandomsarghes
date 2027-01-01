-- CLI scaffold20261211060449. Full corrected421v2 plus full NULL statement-key guard.
-- Exact final64 LF capture: actor body is byte-proved equal to required CRLF.
-- Adapt ONLY actor raw hashes in both original parent/postimage guards (four uses).
-- Six whole-function metadata/overload pins. Original volatility/kind checks retained.
-- Original archived421 is NEVER applied or aliased. No old source/version rewrite.
-- CRITICAL pending; no managed apply/activation authorized. No payment backfill.
-- Recovery: retain all immutable payments/receipts/history, hold unsafe new payments
-- and use reviewed forward repair. Never restore vulnerable bodies or reset money.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.dealer_payroll_statements,public.dealer_pt_wage_payments,public.cashier_buyin_movements IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $admit$
DECLARE dependency record;
 pins constant jsonb:='[{"acl":["postgres=X/postgres"],"hash":"6af5ffda3907a646320ec0f42e6ce6f7","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.assert_pt_no_monthly_overlap_v1(uuid,jsonb)"},{"acl":["postgres=X/postgres"],"hash":"ad75492bb03fde091cc61519aa64f479","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.bind_pt_cash_drawer_v1()"},{"acl":["postgres=X/postgres"],"hash":"040d11e5df91cf181949b7d495771e08","owner":"postgres","config":["search_path=\"\""],"signature":"floor_private.record_pt_cash_movement_v1()"},{"acl":["postgres=X/postgres","service_role=X/postgres"],"hash":"149f00f08b378fbfb9ed3a576e01bae6","owner":"postgres","config":["search_path=public"],"signature":"public._assert_dealer_payroll_statement_actor(uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"548b3fc7137b00d5a7df4cdadd85f5f3","owner":"postgres","config":["search_path=public, extensions"],"signature":"public.finalize_part_time_payroll_statement(uuid,uuid,uuid,text,uuid)"},{"acl":["postgres=X/postgres","authenticated=X/postgres","service_role=X/postgres"],"hash":"716a1918d5afbcbe6b0ad46376ab43ff","owner":"postgres","config":["search_path=public"],"signature":"public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)"}]'::jsonb;
BEGIN
 IF current_user<>'postgres'THEN RAISE EXCEPTION 'captured_pt421_parent_drift';END IF;
 FOR dependency IN SELECT * FROM jsonb_to_recordset(pins)AS x(signature text,hash text,owner text,acl text[],config text[]) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(dependency.signature)AND p.proowner=dependency.owner::regrole AND p.proacl::text[]=dependency.acl AND p.proconfig IS NOT DISTINCT FROM dependency.config AND md5(replace(pg_get_functiondef(p.oid),chr(13),''))=dependency.hash)OR(SELECT count(*)FROM pg_proc p WHERE p.pronamespace=(SELECT pronamespace FROM pg_proc WHERE oid=to_regprocedure(dependency.signature))AND p.proname=(SELECT proname FROM pg_proc WHERE oid=to_regprocedure(dependency.signature)))<>1 THEN RAISE EXCEPTION 'captured_pt421_parent_drift';END IF;
 END LOOP;
END $admit$;
-- BEGIN EXACT PT421V2 INSTALLER
-- CLI scaffold20261208122113; unpromoted CRITICAL candidate after finance420.
-- Reuses prepared421 payment/trigger bodies byte-for-byte.
-- Adds volatility/kind to both exact metadata guards: current authority is not immutable.
-- No history, amounts, grants, owners or saved receipts are rewritten.
-- Recovery: atomic rollback before commit; afterwards hold new payments and forward repair.
-- Do not restore vulnerable bodies or delete committed financial facts.

SET LOCAL search_path TO public,pg_temp;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
-- Controlled apply excludes concurrent function/permission DDL.
DO $parent$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END COLLATE "C",pg_get_userbyid(a.grantor)COLLATE "C",a.privilege_type COLLATE "C",a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C")INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'),to_regprocedure('floor_private.record_pt_cash_movement_v1()'),to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"_assert_dealer_payroll_statement_actor(uuid)","source_md5":"f9d4ed9fc8c5ee5b8e0f07b92711c9ca","security_definer":true,"volatility":"s","kind":"f"},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=\"\""],"identity":"floor_private.record_pt_cash_movement_v1()","source_md5":"5b28d70db5fb28ba963ef9952f7e2330","security_definer":true,"volatility":"v","kind":"f"},{"acl":[{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)","source_md5":"aef6ec6ce2d1db9fe44ed43bf8bd4d08","security_definer":true,"volatility":"v","kind":"f"}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_pt_wait_v2_parent_catalog_drift';END IF;
END $parent$;

CREATE OR REPLACE FUNCTION floor_private.record_pt_cash_movement_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NEW.cashier_shift_id IS NOT NULL THEN
  INSERT INTO public.cashier_buyin_movements(club_id,shift_id,direction,method,purpose,amount,applied_amount,
   actor_id,idempotency_key,reason,dealer_pt_wage_payment_id)
  VALUES(NEW.club_id,NEW.cashier_shift_id,'out','cash','dealer_pt_wage',NEW.amount_vnd,NEW.amount_vnd,
   NEW.paid_by,'dealer-pt-wage:'||NEW.id::text,'PT wage payment from canonical receipt',NEW.id);
  PERFORM public._assert_dealer_payroll_statement_actor(NEW.club_id);
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.pay_finalized_part_time_payroll_statement(p_statement_id uuid, p_payment_method text, p_payment_reference text DEFAULT NULL::text, p_idempotency_key text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_statement public.dealer_payroll_statements%rowtype;
  v_settlement public.dealer_pt_wage_settlements%rowtype;
  v_payment public.dealer_pt_wage_payments%rowtype;
  v_actor uuid;
  v_lock_club uuid;
  v_lock_dealer uuid;
  v_key text;
  v_payment_id uuid;
  v_now timestamptz := now();
begin
  if p_statement_id is null then
    raise exception 'PAYROLL_STATEMENT_INVALID_REQUEST' using errcode = 'P0001';
  end if;

  select * into v_statement
  from public.dealer_payroll_statements
  where id = p_statement_id;
  if not found or v_statement.statement_kind <> 'part_time_settlement' then
    raise exception 'PT_FINALIZED_STATEMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  v_actor := public._assert_dealer_payroll_statement_actor(v_statement.club_id);
  -- Match finalization: policy, dealer, statement, settlement. Read context first,
  -- then bind it again under the statement lock and recheck the waiting actor.
  v_lock_club := v_statement.club_id;
  v_lock_dealer := v_statement.dealer_id;
  perform pg_advisory_xact_lock(hashtext('dealer_pt_wage_policy:' || v_lock_club::text));
  perform pg_advisory_xact_lock(hashtext('pt_wage:' || v_lock_dealer::text));
  select * into v_statement from public.dealer_payroll_statements
  where id = p_statement_id for update;
  if not found or v_statement.statement_kind <> 'part_time_settlement' then
    raise exception 'PT_FINALIZED_STATEMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_statement.club_id is distinct from v_lock_club
     or v_statement.dealer_id is distinct from v_lock_dealer then
    raise exception 'PAYROLL_STATEMENT_CONTEXT_CHANGED' using errcode = '55000';
  end if;
  v_actor := public._assert_dealer_payroll_statement_actor(v_statement.club_id);


  select * into v_settlement
  from public.dealer_pt_wage_settlements
  where statement_id = p_statement_id
  for update;
  if not found then
    raise exception 'PT_FINALIZED_SETTLEMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_settlement.status = 'paid' or v_statement.pt_wage_payment_id is not null then
    select * into v_payment
    from public.dealer_pt_wage_payments
    where id = coalesce(v_settlement.payment_id, v_statement.pt_wage_payment_id)
    limit 1;
    if not found then
      raise exception 'PT_FINALIZED_STATEMENT_PAYMENT_LINK_BROKEN' using errcode = 'P0001';
    end if;
    PERFORM public._assert_dealer_payroll_statement_actor(v_statement.club_id);
    return jsonb_build_object(
      'statement_id', p_statement_id, 'payment_id', v_payment.id,
      'amount_vnd', v_payment.amount_vnd, 'idempotent', true
    );
  end if;
  if v_statement.state not in ('finalized', 'pdf_rendered', 'delivery_failed', 'sent')
     or v_settlement.status <> 'finalized' then
    raise exception 'PT_FINALIZED_STATEMENT_NOT_PAYABLE' using errcode = 'P0001';
  end if;

  v_key := coalesce(nullif(btrim(p_idempotency_key), ''), gen_random_uuid()::text);
  if p_idempotency_key is not null and btrim(p_idempotency_key) <> '' then
    select * into v_payment
    from public.dealer_pt_wage_payments
    where dealer_id = v_statement.dealer_id and idempotency_key = v_key
    limit 1;
    if found then
      if v_payment.statement_id <> p_statement_id then
        raise exception 'PT_FINALIZED_STATEMENT_IDEMPOTENCY_CONFLICT' using errcode = 'P0001';
      end if;
      PERFORM public._assert_dealer_payroll_statement_actor(v_statement.club_id);
      return jsonb_build_object(
        'statement_id', p_statement_id, 'payment_id', v_payment.id,
        'amount_vnd', v_payment.amount_vnd, 'idempotent', true
      );
    end if;
  end if;

  -- Retain paid/idempotent replay above; block only a new duplicate cash liability.
  PERFORM floor_private.assert_pt_no_monthly_overlap_v1(v_statement.dealer_id,
    CASE WHEN jsonb_typeof(v_statement.source_snapshot->'rate_segments')='array' AND jsonb_array_length(v_statement.source_snapshot->'rate_segments')>0 THEN v_statement.source_snapshot->'rate_segments' ELSE
      jsonb_build_array(jsonb_build_object('segment_start',v_settlement.covered_from,'segment_end',v_settlement.covered_to)) END);
  insert into public.dealer_pt_wage_payments (
    dealer_id, club_id, amount_vnd, minutes_paid, hourly_rate_vnd_snapshot,
    covered_from, covered_to, paid_at, paid_by, created_by, payment_method,
    payment_reference, idempotency_key, note, accrual_policy_snapshot, statement_id
  ) values (
    v_settlement.dealer_id, v_settlement.club_id, v_settlement.amount_vnd,
    v_settlement.minutes_reserved, v_settlement.hourly_rate_vnd_snapshot,
    v_settlement.covered_from, v_settlement.covered_to, v_now, v_actor, v_actor,
    p_payment_method, p_payment_reference, v_key, p_note,
    v_settlement.accrual_policy_snapshot, p_statement_id
  ) returning id into v_payment_id;

  update public.dealer_pt_wage_settlements
  set status = 'paid', payment_id = v_payment_id
  where id = v_settlement.id;
  update public.dealer_payroll_statements
  set pt_wage_payment_id = v_payment_id
  where id = p_statement_id;

  insert into public.payroll_audit_log (table_name, record_id, club_id, action, new_values, changed_by, reason)
  values (
    'dealer_pt_wage_payments', v_payment_id, v_settlement.club_id, 'INSERT',
    jsonb_build_object('statement_id', p_statement_id, 'amount_vnd', v_settlement.amount_vnd, 'covered_from', v_settlement.covered_from, 'covered_to', v_settlement.covered_to),
    v_actor, 'PT wage payment from finalized immutable statement snapshot'
  );

  PERFORM public._assert_dealer_payroll_statement_actor(v_statement.club_id);
  return jsonb_build_object(
    'statement_id', p_statement_id, 'payment_id', v_payment_id,
    'amount_vnd', v_settlement.amount_vnd, 'idempotent', false
  );
end;
$function$;

DO $postimage$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END COLLATE "C",pg_get_userbyid(a.grantor)COLLATE "C",a.privilege_type COLLATE "C",a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C")INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'),to_regprocedure('floor_private.record_pt_cash_movement_v1()'),to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"_assert_dealer_payroll_statement_actor(uuid)","source_md5":"f9d4ed9fc8c5ee5b8e0f07b92711c9ca","security_definer":true,"volatility":"s","kind":"f"},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=\"\""],"identity":"floor_private.record_pt_cash_movement_v1()","source_md5":"6a3f842694bdd71c8be67204902259fe","security_definer":true,"volatility":"v","kind":"f"},{"acl":[{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)","source_md5":"300f5a00eddb532094168541ff544eed","security_definer":true,"volatility":"v","kind":"f"}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_pt_wait_v2_postimage_catalog_drift';END IF;
END $postimage$;
-- END EXACT PT421V2 INSTALLER
-- BEGIN EXACT PTKEYSCOPE INSTALLER
-- CLI scaffold20261208130444; unpromoted CRITICAL follow-up after PT authority v2.
-- A legacy payment with NULL statement_id cannot satisfy a different finalized obligation.
-- No saved payment, statement, amount, actor policy or grant is rewritten.
-- Controlled apply excludes concurrent function/permission DDL and PT work.
-- Recovery: atomic rollback before commit; afterwards retain facts and forward repair.
SET LOCAL search_path=public,pg_temp;
SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='30s';
LOCK TABLE public.dealer_payroll_statements,public.dealer_pt_wage_payments IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $parent$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END COLLATE "C",pg_get_userbyid(a.grantor)COLLATE "C",a.privilege_type COLLATE "C",a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C")INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'),to_regprocedure('floor_private.record_pt_cash_movement_v1()'),to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"_assert_dealer_payroll_statement_actor(uuid)","source_md5":"f9d4ed9fc8c5ee5b8e0f07b92711c9ca","security_definer":true,"volatility":"s","kind":"f"},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=\"\""],"identity":"floor_private.record_pt_cash_movement_v1()","source_md5":"6a3f842694bdd71c8be67204902259fe","security_definer":true,"volatility":"v","kind":"f"},{"acl":[{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)","source_md5":"300f5a00eddb532094168541ff544eed","security_definer":true,"volatility":"v","kind":"f"}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_pt_key_scope_parent_catalog_drift';END IF;
END $parent$;
DO $patch$ DECLARE definition text;anchor text:=$anchor$if v_payment.statement_id <> p_statement_id then$anchor$;BEGIN
 SELECT pg_get_functiondef('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'::regprocedure)INTO definition;
 IF length(definition)-length(replace(definition,anchor,''))<>length(anchor)THEN RAISE EXCEPTION 'finance_pt_key_scope_anchor_drift';END IF;
 EXECUTE replace(definition,anchor,$replacement$if v_payment.statement_id is distinct from p_statement_id then$replacement$);
END $patch$;
DO $post$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC'ELSE pg_get_userbyid(a.grantee)END COLLATE "C",pg_get_userbyid(a.grantor)COLLATE "C",a.privilege_type COLLATE "C",a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C")INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)'),to_regprocedure('floor_private.record_pt_cash_movement_v1()'),to_regprocedure('public._assert_dealer_payroll_statement_actor(uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"_assert_dealer_payroll_statement_actor(uuid)","source_md5":"f9d4ed9fc8c5ee5b8e0f07b92711c9ca","security_definer":true,"volatility":"s","kind":"f"},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=\"\""],"identity":"floor_private.record_pt_cash_movement_v1()","source_md5":"6a3f842694bdd71c8be67204902259fe","security_definer":true,"volatility":"v","kind":"f"},{"acl":[{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"service_role","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"owner":"postgres","config":["search_path=public"],"identity":"pay_finalized_part_time_payroll_statement(uuid,text,text,text,text)","source_md5":"0d44537b717fca8fc5808a2ebc1cef13","security_definer":true,"volatility":"v","kind":"f"}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_pt_key_scope_postimage_catalog_drift';END IF;
END $post$;
-- END EXACT PTKEYSCOPE INSTALLER
COMMIT;
