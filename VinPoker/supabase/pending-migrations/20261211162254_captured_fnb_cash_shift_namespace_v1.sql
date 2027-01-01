-- CLI generated20261211162254; captured current-parent namespace only. CRITICAL, unpromoted.
-- Reuses original279 tables/triggers/APIs after exact current writer and gate catalog checks.
-- Original279 is a different predecessor; never weaken/replay it or rewrite paid history.
-- No money writer replacement/backfill, membership grant, open shift or payment here.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $captured_parent$BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_fnb_shift_parent_drift' USING ERRCODE='55000';END IF;
 IF (SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',p.proowner::regrole::text,'acl',p.proacl::text,'config',p.proconfig,'securityDefiner',p.prosecdef,'definitionMd5',md5(pg_get_functiondef(p.oid)))ORDER BY p.oid::regprocedure::text)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname IN('fnb_mark_paid','fnb_cancel_order','fnb_settle_bank_paid','fnb_create_comp_order'))IS DISTINCT FROM $expected$[{"signature":"fnb_cancel_order(uuid,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=\"\""],"securityDefiner":true,"definitionMd5":"4938151ac3defa49bba60c13f83f9504"},{"signature":"fnb_create_comp_order(uuid,fnb_order_source,text,text,text,jsonb,text,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"0e6668213a67172a6fc0eefe41f7f5b9"},{"signature":"fnb_mark_paid(uuid,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"21ba3c16f7974406a9a453568ed4e5d1"},{"signature":"fnb_settle_bank_paid(uuid,uuid)","owner":"postgres","acl":"{postgres=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"4a91a85ea7f49e05d47a6b5e2ba20241"}]$expected$::jsonb
 OR (SELECT jsonb_build_object('owner',p.proowner::regrole::text,'acl',p.proacl::text,'config',p.proconfig,'securityDefiner',p.prosecdef,'definitionMd5',md5(pg_get_functiondef(p.oid)))FROM pg_proc p WHERE p.oid=to_regprocedure('floor_private.fnb_cash_event_gate_v1(uuid)'))IS DISTINCT FROM $gate${"owner":"postgres","acl":"{postgres=X/postgres}","config":["search_path=\"\""],"securityDefiner":false,"definitionMd5":"bddf94f93d63f5947d9b524c3f6dbbcb"}$gate$::jsonb
 THEN RAISE EXCEPTION 'captured_fnb_shift_parent_drift' USING ERRCODE='55000';END IF;
END $captured_parent$;
DO $$ BEGIN
 IF to_regclass('public.fnb_cashier_shifts') IS NOT NULL OR to_regclass('floor_private.fnb_shift_order_events_v1') IS NOT NULL
  OR to_regclass('floor_private.fnb_shift_intents_v1') IS NOT NULL
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE
   (n.nspname='public' AND p.proname IN('fnb_open_shift','fnb_close_shift','fnb_get_shift_report','fnb_open_shift_v2','fnb_close_shift_v2','fnb_get_shift_intent_v1','fnb_cancel_shift_intent_v1'))
   OR (n.nspname='floor_private' AND p.proname IN('fnb_capture_shift_event_v1','fnb_frozen_shift_guard_v1','fnb_shift_totals_v1','fnb_shift_actor_v1','fnb_shift_payload_v1','fnb_shift_request_gate_v1','fnb_open_shift_core_v1','fnb_close_shift_core_v1')))
 THEN RAISE EXCEPTION 'fnb279_namespace_or_legacy_shift_drift';END IF;
END $$;
CREATE TABLE public.fnb_cashier_shifts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), club_id uuid NOT NULL REFERENCES public.clubs(id),
 status text NOT NULL DEFAULT 'open' CHECK(status IN('open','closed')),
 opened_by uuid NOT NULL, opened_at timestamptz NOT NULL,
 closed_by uuid, closed_at timestamptz,
 opening_float_vnd bigint NOT NULL CHECK(opening_float_vnd>=0),
 expected_cash_vnd bigint, counted_cash_vnd bigint CHECK(counted_cash_vnd>=0), variance_vnd bigint,
 note text, client_request_id text NOT NULL, frozen_report jsonb,
 CHECK((status='open' AND closed_by IS NULL AND closed_at IS NULL AND frozen_report IS NULL
        AND expected_cash_vnd IS NULL AND counted_cash_vnd IS NULL AND variance_vnd IS NULL)
    OR (status='closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL AND frozen_report IS NOT NULL
        AND expected_cash_vnd IS NOT NULL AND counted_cash_vnd IS NOT NULL AND variance_vnd IS NOT NULL))
);
CREATE UNIQUE INDEX fnb_shift_one_open_v1 ON public.fnb_cashier_shifts(club_id) WHERE status='open';
CREATE INDEX fnb_shift_club_recent_v1 ON public.fnb_cashier_shifts(club_id,opened_at DESC);
ALTER TABLE public.fnb_cashier_shifts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fnb_cashier_shifts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.fnb_cashier_shifts TO authenticated;
CREATE POLICY fnb_shift_read_v1 ON public.fnb_cashier_shifts FOR SELECT TO authenticated
 USING(public.is_club_fnb((SELECT auth.uid()),club_id) OR public.is_club_owner((SELECT auth.uid()),club_id));

-- Only recognition links; no amount balance or financial authority duplicated here.
-- NULL shift records the established no-open-shift gap rather than assigning it retrospectively.
CREATE TABLE floor_private.fnb_shift_order_events_v1 (
 order_id uuid NOT NULL REFERENCES public.fnb_orders(id), kind text NOT NULL CHECK(kind IN('sale','refund')),
 shift_id uuid REFERENCES public.fnb_cashier_shifts(id), at timestamptz NOT NULL,
 PRIMARY KEY(order_id,kind)
);
CREATE INDEX fnb_shift_events_v1_shift ON floor_private.fnb_shift_order_events_v1(shift_id);
CREATE TABLE floor_private.fnb_shift_intents_v1 (
 actor uuid NOT NULL, request_id text NOT NULL, payload jsonb NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(actor,request_id)
);
ALTER TABLE floor_private.fnb_shift_order_events_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.fnb_shift_intents_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_shift_order_events_v1,floor_private.fnb_shift_intents_v1 FROM PUBLIC,anon,authenticated,service_role;

-- Current captured comp already gates before its create intent and uses clock_timestamp.
-- All four money writers are retained byte-for-byte; do not reapply their original279 edit.

CREATE FUNCTION floor_private.fnb_capture_shift_event_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE leg text;stamp timestamptz;gate bigint;assigned uuid;BEGIN
 IF TG_OP='UPDATE' AND OLD.paid_at IS NOT NULL AND
  ROW(NEW.club_id,NEW.paid_at,NEW.subtotal_vnd,NEW.cogs_vnd,NEW.payment_method,NEW.is_comp)
   IS DISTINCT FROM ROW(OLD.club_id,OLD.paid_at,OLD.subtotal_vnd,OLD.cogs_vnd,OLD.payment_method,OLD.is_comp) THEN
  RAISE EXCEPTION 'FNB_PAID_ORDER_IMMUTABLE';
 END IF;
 IF NEW.paid_at IS NOT NULL AND OLD.paid_at IS NULL THEN leg:='sale';stamp:=NEW.paid_at;
 ELSIF NEW.status='cancelled' AND OLD.status<>'cancelled' AND NEW.paid_at IS NOT NULL THEN
  leg:='refund';stamp:=NEW.cancelled_at;
 ELSE RETURN NEW;END IF;
 -- A snapshot taken before gate admission must not see a superseded open shift.
 -- Default PostgREST write transactions are READ COMMITTED; reject stale RR snapshots atomically.
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'FNB_SHIFT_READ_COMMITTED_REQUIRED' USING ERRCODE='40001';
 END IF;
 -- Do not acquire a club lock after the order row lock. Reject a new writer bypassing admission.
 gate:=pg_catalog.hashtextextended('fnb-cash-shift:'||NEW.club_id::text,718);
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE locktype='advisory' AND pid=pg_catalog.pg_backend_pid()
    AND classid=((gate>>32)&4294967295)::oid AND objid=(gate&4294967295)::oid AND objsubid=1 AND granted) THEN
  RAISE EXCEPTION 'FNB_SHIFT_GATE_REQUIRED';
 END IF;
 SELECT id INTO assigned FROM public.fnb_cashier_shifts WHERE club_id=NEW.club_id AND status='open';
 INSERT INTO floor_private.fnb_shift_order_events_v1(order_id,kind,shift_id,at) VALUES(NEW.id,leg,assigned,stamp);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION floor_private.fnb_capture_shift_event_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fnb_shift_event_v1 AFTER INSERT OR UPDATE ON public.fnb_orders
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_capture_shift_event_v1();

CREATE FUNCTION floor_private.fnb_frozen_shift_guard_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF TG_OP='DELETE' OR OLD.status='closed' THEN RAISE EXCEPTION 'FNB_SHIFT_IMMUTABLE';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION floor_private.fnb_frozen_shift_guard_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fnb_shift_frozen_v1 BEFORE UPDATE OR DELETE ON public.fnb_cashier_shifts
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_frozen_shift_guard_v1();

CREATE FUNCTION floor_private.fnb_shift_totals_v1(p_shift uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 WITH rows AS (
  SELECT o.id,e.at,e.kind,CASE WHEN e.kind='sale' THEN o.subtotal_vnd ELSE -o.subtotal_vnd END amount_vnd,
   o.is_comp,o.payment_method::text payment_method,o.status::text status,o.table_label,o.customer_name
  FROM floor_private.fnb_shift_order_events_v1 e JOIN public.fnb_orders o ON o.id=e.order_id
  WHERE e.shift_id=p_shift AND (e.kind='sale' OR NOT o.is_comp)
 )
 SELECT jsonb_build_object(
  'sales_vnd',COALESCE(sum(amount_vnd) FILTER(WHERE kind='sale' AND NOT is_comp AND payment_method='cash'),0),
  'refunds_vnd',COALESCE(-sum(amount_vnd) FILTER(WHERE kind='refund' AND NOT is_comp AND payment_method='cash'),0),
  'bank_paid_vnd',COALESCE(sum(amount_vnd) FILTER(WHERE kind='sale' AND NOT is_comp AND payment_method='bank_transfer'),0),
  'comp_count',count(*) FILTER(WHERE kind='sale' AND is_comp),
  'orders',COALESCE(jsonb_agg(to_jsonb(rows) ORDER BY at,id,kind),'[]'::jsonb)) FROM rows;
$$;
REVOKE ALL ON FUNCTION floor_private.fnb_shift_totals_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;


CREATE FUNCTION floor_private.fnb_shift_actor_v1(p_club uuid,p_expected uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$ DECLARE actor uuid:=auth.uid();BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized';END IF;
 IF actor IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FNB_SHIFT_ACTOR_MISMATCH';END IF;
 IF NOT(public.is_club_fnb_kind(actor,p_club,'cashier') OR public.is_club_owner(actor,p_club)) THEN RAISE EXCEPTION 'Forbidden';END IF;
 RETURN actor;
END $$;
CREATE FUNCTION floor_private.fnb_shift_payload_v1(p_club uuid,p_operation text,p_shift uuid,p_amount bigint,p_note text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$ BEGIN
 IF p_club IS NULL OR p_amount IS NULL OR p_amount<0 THEN RAISE EXCEPTION 'FNB_SHIFT_INVALID_INPUT';END IF;
 IF p_operation='open' AND p_shift IS NULL AND p_note IS NULL THEN
  RETURN jsonb_build_object('operation','open','club',p_club,'float',p_amount);
 ELSIF p_operation='close' AND p_shift IS NOT NULL THEN
  RETURN jsonb_build_object('operation','close','shift',p_shift,'counted',p_amount,'note',p_note);
 END IF;
 RAISE EXCEPTION 'FNB_SHIFT_INVALID_INPUT';
END $$;
CREATE FUNCTION floor_private.fnb_shift_request_gate_v1(p_actor uuid,p_club uuid,p_key text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF p_key IS NULL OR length(btrim(p_key)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'FNB_SHIFT_INVALID_INPUT';END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'FNB_SHIFT_READ_COMMITTED_REQUIRED' USING ERRCODE='40001';END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fnb-shift-intent:'||p_actor||':'||p_key,722));
 PERFORM floor_private.fnb_cash_event_gate_v1(p_club);
 -- Verify again after a wait, not only against the pre-admission role snapshot.
 PERFORM floor_private.fnb_shift_actor_v1(p_club,p_actor);
END $$;
REVOKE ALL ON FUNCTION floor_private.fnb_shift_actor_v1(uuid,uuid),floor_private.fnb_shift_payload_v1(uuid,text,uuid,bigint,text),floor_private.fnb_shift_request_gate_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;


CREATE FUNCTION floor_private.fnb_open_shift_core_v1(p_club_id uuid,p_opening_float_vnd bigint DEFAULT 0,p_client_request_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
<<shift_open>>
DECLARE actor uuid:=auth.uid();payload jsonb;receipt record;existing public.fnb_cashier_shifts%ROWTYPE;answer jsonb;BEGIN
 IF actor IS NULL THEN RETURN jsonb_build_object('error','Unauthorized');END IF;
 IF NOT(public.is_club_fnb_kind(actor,p_club_id,'cashier') OR public.is_club_owner(actor,p_club_id)) THEN RETURN jsonb_build_object('error','Forbidden');END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'FNB_SHIFT_READ_COMMITTED_REQUIRED' USING ERRCODE='40001';END IF;
 IF p_opening_float_vnd IS NULL OR p_opening_float_vnd<0 OR p_client_request_id IS NULL
  OR length(btrim(p_client_request_id)) NOT BETWEEN 1 AND 200 THEN RETURN jsonb_build_object('error','INVALID_INPUT');END IF;
 payload:=floor_private.fnb_shift_payload_v1(p_club_id,'open',NULL,p_opening_float_vnd,NULL);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fnb-shift-intent:'||actor||':'||p_client_request_id,722));
 PERFORM floor_private.fnb_cash_event_gate_v1(p_club_id);
 SELECT * INTO receipt FROM floor_private.fnb_shift_intents_v1 i WHERE i.actor=shift_open.actor AND i.request_id=p_client_request_id;
 IF FOUND THEN
  IF receipt.payload<>payload THEN RETURN jsonb_build_object('error','REQUEST_ID_CONFLICT');END IF;
  RETURN receipt.response;
 END IF;
 SELECT * INTO existing FROM public.fnb_cashier_shifts WHERE club_id=p_club_id AND status='open';
 IF FOUND THEN answer:=jsonb_build_object('status','ok','shift_id',existing.id,'already_open',true,'opening_float_vnd',existing.opening_float_vnd);
 ELSE
  INSERT INTO public.fnb_cashier_shifts(club_id,opened_by,opened_at,opening_float_vnd,client_request_id)
   VALUES(p_club_id,actor,clock_timestamp(),p_opening_float_vnd,p_client_request_id) RETURNING * INTO existing;
  answer:=jsonb_build_object('status','ok','shift_id',existing.id,'already_open',false,'opening_float_vnd',existing.opening_float_vnd);
 END IF;
 INSERT INTO floor_private.fnb_shift_intents_v1 VALUES(actor,p_client_request_id,payload,answer);
 RETURN answer;
END $$;


CREATE FUNCTION floor_private.fnb_close_shift_core_v1(p_shift_id uuid,p_counted_cash_vnd bigint,p_note text DEFAULT NULL,p_client_request_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
<<shift_close>>
DECLARE actor uuid:=auth.uid();club uuid;payload jsonb;receipt record;existing public.fnb_cashier_shifts%ROWTYPE;
 totals jsonb;expected bigint;variance bigint;answer jsonb;BEGIN
 IF actor IS NULL THEN RETURN jsonb_build_object('error','Unauthorized');END IF;
 SELECT club_id INTO club FROM public.fnb_cashier_shifts WHERE id=p_shift_id;
 IF club IS NULL THEN RETURN jsonb_build_object('error','SHIFT_NOT_FOUND');END IF;
 IF NOT(public.is_club_fnb_kind(actor,club,'cashier') OR public.is_club_owner(actor,club)) THEN RETURN jsonb_build_object('error','Forbidden');END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'FNB_SHIFT_READ_COMMITTED_REQUIRED' USING ERRCODE='40001';END IF;
 IF p_counted_cash_vnd IS NULL OR p_counted_cash_vnd<0 OR p_client_request_id IS NULL
  OR length(btrim(p_client_request_id)) NOT BETWEEN 1 AND 200 THEN RETURN jsonb_build_object('error','INVALID_INPUT');END IF;
 payload:=floor_private.fnb_shift_payload_v1(club,'close',p_shift_id,p_counted_cash_vnd,p_note);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fnb-shift-intent:'||actor||':'||p_client_request_id,722));
 PERFORM floor_private.fnb_cash_event_gate_v1(club);
 SELECT * INTO receipt FROM floor_private.fnb_shift_intents_v1 i WHERE i.actor=shift_close.actor AND i.request_id=p_client_request_id;
 IF FOUND THEN
  IF receipt.payload<>payload THEN RETURN jsonb_build_object('error','REQUEST_ID_CONFLICT');END IF;
  RETURN receipt.response;
 END IF;
 SELECT * INTO STRICT existing FROM public.fnb_cashier_shifts WHERE id=p_shift_id FOR UPDATE;
 IF existing.status='closed' THEN RETURN jsonb_build_object('error','SHIFT_ALREADY_CLOSED');END IF;
 totals:=floor_private.fnb_shift_totals_v1(p_shift_id);
 expected:=(totals->>'sales_vnd')::bigint-(totals->>'refunds_vnd')::bigint;
 variance:=p_counted_cash_vnd-(existing.opening_float_vnd+expected);
 UPDATE public.fnb_cashier_shifts SET status='closed',closed_by=actor,closed_at=clock_timestamp(),
  expected_cash_vnd=expected,counted_cash_vnd=p_counted_cash_vnd,variance_vnd=variance,note=p_note,frozen_report=totals WHERE id=p_shift_id;
 answer:=totals||jsonb_build_object('status','ok','shift_id',p_shift_id,'opening_float_vnd',existing.opening_float_vnd,
  'expected_cash_vnd',expected,'counted_cash_vnd',p_counted_cash_vnd,'variance_vnd',variance);
 INSERT INTO floor_private.fnb_shift_intents_v1 VALUES(actor,p_client_request_id,payload,answer);
 RETURN answer;
END $$;


CREATE FUNCTION public.fnb_get_shift_report(p_shift_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();existing public.fnb_cashier_shifts%ROWTYPE;totals jsonb;expected bigint;BEGIN
 IF actor IS NULL THEN RETURN jsonb_build_object('error','Unauthorized');END IF;
 SELECT * INTO existing FROM public.fnb_cashier_shifts WHERE id=p_shift_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','SHIFT_NOT_FOUND');END IF;
 IF NOT(public.is_club_fnb(actor,existing.club_id) OR public.is_club_owner(actor,existing.club_id)) THEN RETURN jsonb_build_object('error','Forbidden');END IF;
 IF existing.status='closed' THEN totals:=existing.frozen_report;ELSE totals:=floor_private.fnb_shift_totals_v1(p_shift_id);END IF;
 expected:=(totals->>'sales_vnd')::bigint-(totals->>'refunds_vnd')::bigint;
 RETURN totals||jsonb_build_object('status','ok','shift',to_jsonb(existing)-'frozen_report',
  'expected_cash_vnd',expected,'expected_drawer_vnd',existing.opening_float_vnd+expected);
END $$;

CREATE FUNCTION public.fnb_open_shift_v2(p_club_id uuid,p_opening_float_vnd bigint,p_client_request_id text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ DECLARE actor uuid;result jsonb;BEGIN
 actor:=floor_private.fnb_shift_actor_v1(p_club_id,p_expected_actor);
 PERFORM floor_private.fnb_shift_payload_v1(p_club_id,'open',NULL,p_opening_float_vnd,NULL);
 PERFORM floor_private.fnb_shift_request_gate_v1(actor,p_club_id,p_client_request_id);
 result:=floor_private.fnb_open_shift_core_v1(p_club_id,p_opening_float_vnd,p_client_request_id);
 IF result?'error' THEN RETURN result;END IF;
 RETURN result||jsonb_build_object('actor_id',actor,'club_id',p_club_id,'request_id',p_client_request_id,'operation','open');
END $$;
CREATE FUNCTION public.fnb_close_shift_v2(p_shift_id uuid,p_counted_cash_vnd bigint,p_note text,p_client_request_id text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ DECLARE actor uuid;club uuid;result jsonb;BEGIN
 SELECT club_id INTO club FROM public.fnb_cashier_shifts WHERE id=p_shift_id;
 actor:=floor_private.fnb_shift_actor_v1(club,p_expected_actor);
 IF club IS NULL THEN RAISE EXCEPTION 'SHIFT_NOT_FOUND';END IF;
 PERFORM floor_private.fnb_shift_payload_v1(club,'close',p_shift_id,p_counted_cash_vnd,p_note);
 PERFORM floor_private.fnb_shift_request_gate_v1(actor,club,p_client_request_id);
 result:=floor_private.fnb_close_shift_core_v1(p_shift_id,p_counted_cash_vnd,p_note,p_client_request_id);
 IF result?'error' THEN RETURN result;END IF;
 RETURN result||jsonb_build_object('actor_id',actor,'club_id',club,'request_id',p_client_request_id,'operation','close');
END $$;
CREATE FUNCTION public.fnb_get_shift_intent_v1(p_club_id uuid,p_request_id text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
<<read_intent>>
DECLARE actor uuid;receipt floor_private.fnb_shift_intents_v1%ROWTYPE;club uuid;BEGIN
 actor:=floor_private.fnb_shift_actor_v1(p_club_id,p_expected_actor);
 IF p_request_id IS NULL OR length(btrim(p_request_id)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'FNB_SHIFT_INVALID_INPUT';END IF;
 SELECT * INTO receipt FROM floor_private.fnb_shift_intents_v1 i WHERE i.actor=read_intent.actor AND i.request_id=p_request_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found','actor_id',actor,'club_id',p_club_id,'request_id',p_request_id);END IF;
 IF receipt.payload->>'operation'='open' THEN club:=(receipt.payload->>'club')::uuid;
 ELSE SELECT club_id INTO club FROM public.fnb_cashier_shifts WHERE id=(receipt.payload->>'shift')::uuid;END IF;
 IF club IS DISTINCT FROM p_club_id THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT';END IF;
 RETURN jsonb_build_object('status','found','actor_id',actor,'club_id',club,'request_id',p_request_id,'intent',receipt.payload,'result',receipt.response);
END $$;
CREATE FUNCTION public.fnb_cancel_shift_intent_v1(p_club_id uuid,p_operation text,p_shift_id uuid,p_amount_vnd bigint,p_note text,p_request_id text,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
<<cancel_intent>>
DECLARE actor uuid;payload jsonb;receipt floor_private.fnb_shift_intents_v1%ROWTYPE;result jsonb;BEGIN
 actor:=floor_private.fnb_shift_actor_v1(p_club_id,p_expected_actor);
 payload:=floor_private.fnb_shift_payload_v1(p_club_id,p_operation,p_shift_id,p_amount_vnd,p_note);
 PERFORM floor_private.fnb_shift_request_gate_v1(actor,p_club_id,p_request_id);
 IF p_operation='close' AND NOT EXISTS(SELECT 1 FROM public.fnb_cashier_shifts WHERE id=p_shift_id AND club_id=p_club_id) THEN RAISE EXCEPTION 'SHIFT_NOT_FOUND';END IF;
 SELECT * INTO receipt FROM floor_private.fnb_shift_intents_v1 i WHERE i.actor=cancel_intent.actor AND i.request_id=p_request_id;
 IF FOUND THEN
  IF receipt.payload<>payload THEN RAISE EXCEPTION 'REQUEST_ID_CONFLICT';END IF;
  RETURN receipt.response||jsonb_build_object('actor_id',actor,'club_id',p_club_id,'request_id',p_request_id,'operation',p_operation);
 END IF;
 result:=jsonb_build_object('status','cancelled');
 INSERT INTO floor_private.fnb_shift_intents_v1 VALUES(actor,p_request_id,payload,result);
 RETURN result||jsonb_build_object('actor_id',actor,'club_id',p_club_id,'request_id',p_request_id,'operation',p_operation);
END $$;

-- No browser path may bypass expected-actor admission through the original signatures.
CREATE FUNCTION public.fnb_open_shift(p_club_id uuid,p_opening_float_vnd bigint DEFAULT 0,p_client_request_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'FNB_SHIFT_REQUEST_CONTEXT_REQUIRED';END $$;
CREATE FUNCTION public.fnb_close_shift(p_shift_id uuid,p_counted_cash_vnd bigint,p_note text DEFAULT NULL,p_client_request_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$ BEGIN RAISE EXCEPTION 'FNB_SHIFT_REQUEST_CONTEXT_REQUIRED';END $$;
REVOKE ALL ON FUNCTION public.fnb_open_shift(uuid,bigint,text),public.fnb_close_shift(uuid,bigint,text,text),
 public.fnb_open_shift_v2(uuid,bigint,text,uuid),public.fnb_close_shift_v2(uuid,bigint,text,text,uuid),
 public.fnb_get_shift_intent_v1(uuid,text,uuid),public.fnb_cancel_shift_intent_v1(uuid,text,uuid,bigint,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_open_shift(uuid,bigint,text),public.fnb_close_shift(uuid,bigint,text,text),
 public.fnb_open_shift_v2(uuid,bigint,text,uuid),public.fnb_close_shift_v2(uuid,bigint,text,text,uuid),
 public.fnb_get_shift_intent_v1(uuid,text,uuid),public.fnb_cancel_shift_intent_v1(uuid,text,uuid,bigint,text,text,uuid) TO authenticated;

REVOKE ALL ON FUNCTION floor_private.fnb_open_shift_core_v1(uuid,bigint,text),floor_private.fnb_close_shift_core_v1(uuid,bigint,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.fnb_get_shift_report(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_get_shift_report(uuid) TO authenticated;
DO $$ DECLARE signature text;role_name text;BEGIN
 FOREACH signature IN ARRAY ARRAY['public.fnb_open_shift_v2(uuid,bigint,text,uuid)','public.fnb_close_shift_v2(uuid,bigint,text,text,uuid)',
  'public.fnb_get_shift_intent_v1(uuid,text,uuid)','public.fnb_cancel_shift_intent_v1(uuid,text,uuid,bigint,text,text,uuid)','public.fnb_get_shift_report(uuid)'] LOOP
  IF NOT has_function_privilege('authenticated',signature,'EXECUTE')
   OR has_function_privilege('anon',signature,'EXECUTE') OR has_function_privilege('service_role',signature,'EXECUTE')
   OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=signature::regprocedure AND prosecdef AND proconfig=ARRAY['search_path=""'])
  THEN RAISE EXCEPTION 'fnb279_api_authority_drift: %',signature;END IF;
 END LOOP;
 FOREACH signature IN ARRAY ARRAY['floor_private.fnb_open_shift_core_v1(uuid,bigint,text)','floor_private.fnb_close_shift_core_v1(uuid,bigint,text,text)',
  'floor_private.fnb_shift_actor_v1(uuid,uuid)','floor_private.fnb_shift_payload_v1(uuid,text,uuid,bigint,text)',
  'floor_private.fnb_shift_request_gate_v1(uuid,uuid,text)','floor_private.fnb_capture_shift_event_v1()',
  'floor_private.fnb_frozen_shift_guard_v1()','floor_private.fnb_shift_totals_v1(uuid)'] LOOP
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(role_name,signature,'EXECUTE') THEN RAISE EXCEPTION 'fnb279_internal_exposed: %',signature;END IF;
  END LOOP;
 END LOOP;
 IF has_table_privilege('authenticated','public.fnb_cashier_shifts','INSERT,UPDATE,DELETE')
  OR has_table_privilege('authenticated','floor_private.fnb_shift_intents_v1','SELECT,INSERT,UPDATE,DELETE')
  OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.fnb_cashier_shifts'::regclass AND relrowsecurity)
 THEN RAISE EXCEPTION 'fnb279_table_boundary_drift';END IF;
END $$;
-- Namespace installation must not modify any captured money writer or its authority.
DO $captured_parent$BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'captured_fnb_shift_parent_drift' USING ERRCODE='55000';END IF;
 IF (SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,'owner',p.proowner::regrole::text,'acl',p.proacl::text,'config',p.proconfig,'securityDefiner',p.prosecdef,'definitionMd5',md5(pg_get_functiondef(p.oid)))ORDER BY p.oid::regprocedure::text)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname IN('fnb_mark_paid','fnb_cancel_order','fnb_settle_bank_paid','fnb_create_comp_order'))IS DISTINCT FROM $expected$[{"signature":"fnb_cancel_order(uuid,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=\"\""],"securityDefiner":true,"definitionMd5":"4938151ac3defa49bba60c13f83f9504"},{"signature":"fnb_create_comp_order(uuid,fnb_order_source,text,text,text,jsonb,text,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"0e6668213a67172a6fc0eefe41f7f5b9"},{"signature":"fnb_mark_paid(uuid,text)","owner":"postgres","acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"21ba3c16f7974406a9a453568ed4e5d1"},{"signature":"fnb_settle_bank_paid(uuid,uuid)","owner":"postgres","acl":"{postgres=X/postgres,service_role=X/postgres}","config":["search_path=public"],"securityDefiner":true,"definitionMd5":"4a91a85ea7f49e05d47a6b5e2ba20241"}]$expected$::jsonb
 OR (SELECT jsonb_build_object('owner',p.proowner::regrole::text,'acl',p.proacl::text,'config',p.proconfig,'securityDefiner',p.prosecdef,'definitionMd5',md5(pg_get_functiondef(p.oid)))FROM pg_proc p WHERE p.oid=to_regprocedure('floor_private.fnb_cash_event_gate_v1(uuid)'))IS DISTINCT FROM $gate${"owner":"postgres","acl":"{postgres=X/postgres}","config":["search_path=\"\""],"securityDefiner":false,"definitionMd5":"bddf94f93d63f5947d9b524c3f6dbbcb"}$gate$::jsonb
 THEN RAISE EXCEPTION 'captured_fnb_shift_parent_drift' USING ERRCODE='55000';END IF;
END $captured_parent$;
COMMIT;
