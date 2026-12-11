-- Exact LF capture path for immutable FNB parents150/278/281.
-- Full five-writer definitions/owners/ACLs and overload set pinned; original installers/seams retained.
-- Record actual20261211022245 only, never aliases150/278/281. No history/payment/order rows changed.
-- Recovery: hold create endpoints pending forward review; retain bound intents and restrictive gate.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $captured_writers$ DECLARE expected record;actual record;BEGIN
 IF current_user<>'postgres'OR(SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname IN('fnb_create_order','fnb_create_comp_order','fnb_mark_paid','fnb_cancel_order','fnb_settle_bank_paid'))<>5 THEN RAISE EXCEPTION 'captured_fnb_writers_parent_drift' USING ERRCODE='55000';END IF;
 FOR expected IN SELECT*FROM(VALUES ('public.fnb_create_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,uuid,uuid)','37a0df1f5be53f427f366eb16dc7e417','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),('public.fnb_create_comp_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,text)','942d8174b080b62bbfd2b1f857de2a2e','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),('public.fnb_mark_paid(uuid,text)','fe4f51ebe8e48b29e5a404a03411d7e0','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),('public.fnb_cancel_order(uuid,text)','67dd05cdd7d8aeb7d475b2d2b412288a','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),('public.fnb_settle_bank_paid(uuid,uuid)','00dc4b91a52c19a7c8e5364b02808ad0','{postgres=X/postgres,service_role=X/postgres}'))e(signature,full_md5,acl)LOOP
 SELECT pg_get_functiondef(oid)AS definition,pg_get_userbyid(proowner)AS owner,proacl::text AS acl INTO actual FROM pg_proc WHERE oid=to_regprocedure(expected.signature);
 IF NOT FOUND OR actual.owner<>'postgres'OR actual.acl IS DISTINCT FROM expected.acl OR md5(actual.definition)IS DISTINCT FROM expected.full_md5 THEN RAISE EXCEPTION 'captured_fnb_writers_parent_drift' USING ERRCODE='55000';END IF;
 END LOOP;END $captured_writers$;
-- BEGIN EXACT FNB PARENT INSTALLERS
-- Exact original parent 20270128000150 with proved LF preimage pins
-- CLI candidate20261018143958, forward150; LOCAL ONLY.
-- Preserve existing pricing/stock rules. Bind retries before legacy unique-key replay.
-- Recovery: disable create endpoints; keep receipts/audit. Never restore permissive replay.

SET LOCAL lock_timeout='5s';
DO $$
BEGIN
  IF current_user<>'postgres' OR to_regclass('public.fnb_create_intents_v1') IS NOT NULL
    OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20270128000150') THEN
    RAISE EXCEPTION 'fnb150_catalog_collision';
  END IF;
END $$;
CREATE TABLE public.fnb_create_intents_v1(
  club_id uuid NOT NULL REFERENCES public.clubs(id),
  request_id text NOT NULL,
  actor_id uuid NOT NULL,
  operation text NOT NULL CHECK(operation IN('order','comp')),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(club_id,request_id)
);
ALTER TABLE public.fnb_create_intents_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.fnb_create_intents_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public._fnb_bind_create_intent_v1(p_actor uuid,p_club uuid,p_key text,p_operation text,p_payload jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE existing public.fnb_create_intents_v1%ROWTYPE;
BEGIN
  IF p_actor IS NULL OR p_actor IS DISTINCT FROM auth.uid() OR p_club IS NULL
    OR p_key IS NULL OR btrim(p_key)='' OR p_payload IS NULL THEN RETURN false; END IF;
  -- The legacy unique index is club+key, so both operation paths must share this lock.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_club::text||':'||p_key,0));
  SELECT * INTO existing FROM public.fnb_create_intents_v1 WHERE club_id=p_club AND request_id=p_key;
  IF FOUND THEN
    RETURN existing.actor_id=p_actor AND existing.operation=p_operation AND existing.payload=p_payload;
  END IF;
  -- Historical keys have no provable original payload. Read the existing order instead;
  -- never adopt an arbitrary new request as its original intent.
  IF EXISTS(SELECT 1 FROM public.fnb_orders WHERE club_id=p_club AND client_request_id=p_key) THEN RETURN false; END IF;
  INSERT INTO public.fnb_create_intents_v1(club_id,request_id,actor_id,operation,payload)
    VALUES(p_club,p_key,p_actor,p_operation,p_payload);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public._fnb_bind_create_intent_v1(uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
DO $patch$
DECLARE r record;body text;definition text;patched text;acl aclitem[];needle text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.fnb_create_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,uuid,uuid)','7772bb776608325bcb4670353799910e','order',
      'jsonb_build_object(''source'',p_source,''table'',p_table_label,''customer'',p_customer_name,''note'',p_note,''lines'',p_lines,''table_ref'',p_table_ref,''player_ref'',p_player_ref)'),
    ('public.fnb_create_comp_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,text)','bb79bae01e03e22275568e3e82d5e96d','comp',
      'jsonb_build_object(''source'',p_source,''table'',p_table_label,''customer'',p_customer_name,''note'',p_note,''lines'',p_lines,''reason'',p_comp_reason)')
  ) AS targets(signature,digest,operation,payload)
  LOOP
    SELECT prosrc,proacl INTO body,acl FROM pg_proc WHERE oid=r.signature::regprocedure;
    IF md5(body) IS DISTINCT FROM r.digest THEN RAISE EXCEPTION 'fnb150_function_drift: %',r.signature; END IF;
    needle:='v_crid := COALESCE(NULLIF(btrim(p_client_request_id), ''''), gen_random_uuid()::text);';
    IF length(body)-length(replace(body,needle,''))<>length(needle) THEN RAISE EXCEPTION 'fnb150_insert_seam_drift'; END IF;
    patched:=replace(body,needle,needle||E'\n  IF NOT public._fnb_bind_create_intent_v1(v_uid,p_club_id,v_crid,'||quote_literal(r.operation)||','||r.payload||E') THEN\n    RETURN jsonb_build_object(''error'',''REQUEST_ID_CONFLICT'');\n  END IF;');
    definition:=pg_get_functiondef(r.signature::regprocedure);
    IF position(body IN definition)=0 THEN RAISE EXCEPTION 'fnb150_definition_drift'; END IF;
    EXECUTE replace(definition,body,patched);
    IF (SELECT prosrc FROM pg_proc WHERE oid=r.signature::regprocedure) IS DISTINCT FROM patched
      OR (SELECT proacl FROM pg_proc WHERE oid=r.signature::regprocedure) IS DISTINCT FROM acl THEN
      RAISE EXCEPTION 'fnb150_body_or_acl_postcheck_failed';
    END IF;
  END LOOP;
END $patch$;


-- Exact original parent 20270128000278 with proved LF preimage pins
-- CLI generated20261024172859; forward278 reserved after277 after catalog check.
-- Order-event integrity only, NOT activation of absent cashier-shift functionality.
-- Exact reviewed predecessor bodies required; do not bypass drift checks/replay archive.

SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_user<>'postgres' OR to_regprocedure('floor_private.fnb_cash_event_gate_v1(uuid)') IS NOT NULL
  OR (SELECT atttypid FROM pg_attribute WHERE attrelid='public.fnb_order_events'::regclass AND attname='old_status')
    IS DISTINCT FROM 'public.fnb_order_status'::regtype::oid THEN
  RAISE EXCEPTION 'fnb278_catalog_precondition_failed';
 END IF;
END $$;
CREATE FUNCTION floor_private.fnb_cash_event_gate_v1(p_club_id uuid)
RETURNS void LANGUAGE sql STRICT SECURITY INVOKER SET search_path='' AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fnb-cash-shift:'||p_club_id::text,718));
$$;
REVOKE ALL ON FUNCTION floor_private.fnb_cash_event_gate_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE item record;before_proc record;after_proc record;body text;anchor text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.fnb_mark_paid(uuid,text)','fe4f51ebe8e48b29e5a404a03411d7e0','paid_at = now()','paid_at = clock_timestamp()'),
  ('public.fnb_cancel_order(uuid,text)','67dd05cdd7d8aeb7d475b2d2b412288a','cancelled_at = now()','cancelled_at = clock_timestamp()'),
  ('public.fnb_settle_bank_paid(uuid,uuid)','00dc4b91a52c19a7c8e5364b02808ad0','paid_at = now()','paid_at = clock_timestamp()')
 ) v(signature,expected_hash,time_anchor,time_replacement) LOOP
  SELECT * INTO STRICT before_proc FROM pg_proc WHERE oid=item.signature::regprocedure;
  body:=pg_get_functiondef(before_proc.oid);
  IF md5(body)<>item.expected_hash OR NOT before_proc.prosecdef THEN
   RAISE EXCEPTION 'fnb278_writer_drift: %',item.signature;
  END IF;
  anchor:='SELECT * INTO v_order FROM public.fnb_orders WHERE id = p_order_id FOR UPDATE;';
  IF (length(body)-length(replace(body,anchor,'')))/length(anchor)<>1
   OR (length(body)-length(replace(body,item.time_anchor,'')))/length(item.time_anchor)<>1 THEN
   RAISE EXCEPTION 'fnb278_writer_seam_drift: %',item.signature;
  END IF;
  body:=replace(body,anchor,'PERFORM floor_private.fnb_cash_event_gate_v1((SELECT o.club_id FROM public.fnb_orders o WHERE o.id=p_order_id));'||chr(10)||'  '||anchor);
  body:=replace(body,item.time_anchor,item.time_replacement);
  IF item.signature='public.fnb_settle_bank_paid(uuid,uuid)' THEN
   anchor:='v_old       text;';
   IF (length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'fnb278_bank_enum_seam_drift';END IF;
   body:=replace(body,anchor,'v_old       public.fnb_order_status;');
  END IF;
  EXECUTE body;
  SELECT * INTO STRICT after_proc FROM pg_proc WHERE oid=before_proc.oid;
  IF after_proc.proowner<>before_proc.proowner OR after_proc.proacl IS DISTINCT FROM before_proc.proacl
   OR after_proc.proconfig IS DISTINCT FROM before_proc.proconfig OR after_proc.prosecdef IS DISTINCT FROM before_proc.prosecdef THEN
   RAISE EXCEPTION 'fnb278_writer_authority_changed: %',item.signature;
  END IF;
 END LOOP;
 IF has_function_privilege('anon','floor_private.fnb_cash_event_gate_v1(uuid)','EXECUTE')
  OR has_function_privilege('authenticated','floor_private.fnb_cash_event_gate_v1(uuid)','EXECUTE')
  OR has_function_privilege('service_role','floor_private.fnb_cash_event_gate_v1(uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'fnb278_internal_gate_exposed';
 END IF;
END $$;


-- Exact original parent 20270128000281 with proved LF preimage pins

-- CLI-created20261024190030, reserved forward281 after filename/local ledger collision checks.
-- Keep the existing soft-reporting-link policy. Recover an already committed, actor/payload-bound
-- intent before applying current-seat validation to a genuinely new order.
DO $migration$
DECLARE definition text; link_guard text; marker text; first_pos int; end_pos int;
BEGIN
 SELECT pg_get_functiondef('public.fnb_create_order(uuid,public.fnb_order_source,text,text,text,jsonb,text,uuid,uuid)'::regprocedure) INTO definition;
 IF md5(definition)<>'50c88bd8c98caf24ab0fa3e06d1a632c' THEN
  RAISE EXCEPTION 'FNB_CREATE_RECOVERY_PREDECESSOR_DRIFT';
 END IF;
 first_pos:=strpos(definition,'  -- (A2) validate the OPTIONAL soft refs');
 end_pos:=strpos(definition,'  v_crid :=');
 marker:='  -- (3) idempotency: insert the order;';
 IF first_pos=0 OR end_pos<=first_pos OR strpos(definition,marker)=0 THEN
  RAISE EXCEPTION 'FNB_CREATE_RECOVERY_SOURCE_SEAM_DRIFT';
 END IF;
 link_guard:=substr(definition,first_pos,end_pos-first_pos);
 definition:=replace(definition,link_guard,'');
 definition:=replace(definition,marker,$new$
  -- Binding waits on a per-club/key lock. Revalidate authority after that wait; an exception
  -- rolls back a newly inserted intent as well as preventing an unauthorized order.
  IF NOT (public.is_club_fnb(v_uid,p_club_id) OR public.is_club_owner(v_uid,p_club_id))
     OR (p_source='counter' AND NOT (public.is_club_fnb_kind(v_uid,p_club_id,'cashier') OR public.is_club_owner(v_uid,p_club_id))) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT id INTO v_order_id FROM public.fnb_orders WHERE club_id=p_club_id AND client_request_id=v_crid;
  IF FOUND THEN
    RETURN jsonb_build_object('status','ok','order_id',v_order_id,'idempotent',true);
  END IF;
$new$||link_guard||marker);
 EXECUTE definition;
END $migration$;


-- END EXACT FNB PARENT INSTALLERS
COMMIT;
