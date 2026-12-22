-- Additive print audit only. No payment/stock mutation or hardware dispatch.
-- Dispatch grant is single-use; lost grant ACK requires review, never auto-print.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='20s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR (SELECT nspowner FROM pg_namespace WHERE nspname='floor_private') IS DISTINCT FROM 'postgres'::regrole
 OR md5(replace(pg_get_functiondef('public.fnb_get_print_config_v1(uuid,text,uuid)'::regprocedure),chr(13),''))<>'68f59837efa925bbe7a57ea6149f3d13'
 OR md5(replace(pg_get_functiondef('public.fnb_save_print_config_v1(uuid,text,uuid,bigint,jsonb)'::regprocedure),chr(13),''))<>'45303ea96d08e10fd8aec1d465feee95'
 OR to_regclass('floor_private.fnb_print_jobs_v1') IS NOT NULL OR to_regclass('floor_private.fnb_print_events_v1') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE
  (n.nspname='public' AND p.proname IN('fnb_create_print_job_v1','fnb_get_print_job_v1','fnb_list_print_jobs_v1','fnb_claim_print_dispatch_v1','fnb_record_print_observation_v1'))
  OR(n.nspname='floor_private' AND p.proname IN('fnb_print_actor_v1','fnb_print_order_snapshot_v1','fnb_print_job_receipt_v1','fnb_print_audit_immutable_v1')))
 THEN RAISE EXCEPTION 'fnb_print_job_dependency_or_namespace_drift';END IF;
END $guard$;

CREATE TABLE floor_private.fnb_print_jobs_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),club_id uuid NOT NULL REFERENCES public.clubs(id),
 order_id uuid NOT NULL REFERENCES public.fnb_orders(id),point text NOT NULL,
 request_id uuid NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 request_payload jsonb NOT NULL,receipt_snapshot jsonb NOT NULL,config_snapshot jsonb NOT NULL,
 copy_numbers integer[] NOT NULL CHECK(cardinality(copy_numbers) BETWEEN 1 AND 4),
 original_job_id uuid REFERENCES floor_private.fnb_print_jobs_v1(id),UNIQUE(club_id,request_id)
);
CREATE UNIQUE INDEX fnb_print_original_once_v1 ON floor_private.fnb_print_jobs_v1(club_id,order_id,point) WHERE original_job_id IS NULL;
CREATE INDEX fnb_print_job_order_history_v1 ON floor_private.fnb_print_jobs_v1(club_id,order_id,created_at DESC,id);
CREATE TABLE floor_private.fnb_print_events_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES floor_private.fnb_print_jobs_v1(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),event_request_id uuid NOT NULL,reported_by uuid NOT NULL,
 event_type text NOT NULL CHECK(event_type IN('dispatch_authorized','browser_dialog_opened','paper_confirmed','print_failed')),
 copy_number integer NOT NULL DEFAULT 0 CHECK(copy_number BETWEEN 0 AND 4),reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(club_id,event_request_id),UNIQUE(job_id,event_type,copy_number)
);
ALTER TABLE floor_private.fnb_print_jobs_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.fnb_print_events_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_print_jobs_v1,floor_private.fnb_print_events_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION floor_private.fnb_print_audit_immutable_v1()RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN RAISE EXCEPTION 'fnb_print_audit_immutable' USING ERRCODE='55000';END $fn$;
CREATE TRIGGER fnb_print_jobs_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.fnb_print_jobs_v1 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_print_audit_immutable_v1();
CREATE TRIGGER fnb_print_events_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.fnb_print_events_v1 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_print_audit_immutable_v1();

CREATE FUNCTION floor_private.fnb_print_actor_v1(p_club_id uuid,p_expected_actor uuid)RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR actor IS DISTINCT FROM p_expected_actor OR p_club_id IS NULL
  OR NOT(coalesce(public.is_club_owner(actor,p_club_id),false) OR coalesce(public.is_club_fnb_kind(actor,p_club_id,'cashier'),false))
 THEN RAISE EXCEPTION 'fnb_print_forbidden' USING ERRCODE='42501';END IF;
 RETURN actor;
END $fn$;

CREATE FUNCTION floor_private.fnb_print_order_snapshot_v1(p_club_id uuid,p_order_id uuid)RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $fn$
DECLARE o public.fnb_orders%ROWTYPE;items jsonb;club_name text;line_total numeric;
BEGIN
 SELECT * INTO o FROM public.fnb_orders WHERE id=p_order_id AND club_id=p_club_id FOR SHARE;
 IF NOT FOUND OR o.status NOT IN('paid','shipped') OR o.paid_at IS NULL THEN RAISE EXCEPTION 'fnb_print_order_unavailable' USING ERRCODE='22023';END IF;
 PERFORM id FROM public.fnb_order_items WHERE order_id=o.id ORDER BY id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.fnb_order_items WHERE order_id=o.id AND(club_id<>o.club_id OR qty<=0 OR unit_price_snapshot<0 OR nullif(btrim(name_snapshot),'')IS NULL))
 THEN RAISE EXCEPTION 'fnb_print_items_invalid' USING ERRCODE='22023';END IF;
 SELECT jsonb_agg(jsonb_build_object('id',id,'name',name_snapshot,'quantity',qty,'unit_price',unit_price_snapshot)ORDER BY id),sum(qty::numeric*unit_price_snapshot)
 INTO items,line_total FROM public.fnb_order_items WHERE order_id=o.id;
 SELECT name INTO club_name FROM public.clubs WHERE id=p_club_id;
 IF items IS NULL OR nullif(btrim(club_name),'')IS NULL OR o.subtotal_vnd<0 OR o.subtotal_vnd>9007199254740991
  OR(o.is_comp AND o.subtotal_vnd<>0) OR(NOT o.is_comp AND line_total<>o.subtotal_vnd)
 THEN RAISE EXCEPTION 'fnb_print_receipt_invalid' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('order_id',o.id,'club_id',o.club_id,'club_name',club_name,'reference',o.reference_code,
  'paid_at',o.paid_at,'table_label',o.table_label,'customer_name',o.customer_name,'payment_method',o.payment_method,
  'complimentary',o.is_comp,'total',o.subtotal_vnd,'items',items);
END $fn$;

CREATE FUNCTION floor_private.fnb_print_job_receipt_v1(p_job_id uuid)RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fn$
 SELECT jsonb_build_object('ok',true,'job',to_jsonb(j)-'request_payload','events',
  coalesce((SELECT jsonb_agg(to_jsonb(e)ORDER BY e.created_at,e.id)FROM floor_private.fnb_print_events_v1 e WHERE e.job_id=j.id),'[]'::jsonb))
 FROM floor_private.fnb_print_jobs_v1 j WHERE j.id=p_job_id;
$fn$;

CREATE FUNCTION public.fnb_create_print_job_v1(p_club_id uuid,p_order_id uuid,p_point text,p_expected_actor uuid,p_request_id uuid,
 p_config_revision bigint,p_copy_numbers integer[],p_original_job_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid;payload jsonb;prior floor_private.fnb_print_jobs_v1%ROWTYPE;original floor_private.fnb_print_jobs_v1%ROWTYPE;
 receipt jsonb;config jsonb;new_id uuid;revision bigint;all_copies jsonb;
BEGIN
 actor:=floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 IF p_request_id IS NULL OR p_order_id IS NULL OR p_point IS NULL OR p_point<>btrim(p_point) OR length(p_point)NOT BETWEEN 1 AND 64
  OR p_config_revision IS NULL OR p_config_revision<1 OR p_copy_numbers IS NULL OR array_ndims(p_copy_numbers)IS DISTINCT FROM 1
  OR array_lower(p_copy_numbers,1)<>1 OR cardinality(p_copy_numbers)NOT BETWEEN 1 AND 4 OR array_position(p_copy_numbers,NULL)IS NOT NULL
  OR EXISTS(SELECT 1 FROM unnest(p_copy_numbers)n WHERE n NOT BETWEEN 1 AND 4)
  OR (SELECT count(DISTINCT n)FROM unnest(p_copy_numbers)n)<>cardinality(p_copy_numbers)
  OR p_copy_numbers<>(SELECT array_agg(n ORDER BY n)FROM unnest(p_copy_numbers)n)
 THEN RAISE EXCEPTION 'fnb_print_intent_invalid' USING ERRCODE='22023';END IF;
 payload:=jsonb_build_object('actor',actor,'order_id',p_order_id,'point',p_point,'config_revision',p_config_revision,'copies',p_copy_numbers,'original_job_id',p_original_job_id);
 PERFORM pg_advisory_xact_lock(hashtextextended('fnb-print-request:'||p_club_id::text||':'||p_request_id::text,720));
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 SELECT * INTO prior FROM floor_private.fnb_print_jobs_v1 WHERE club_id=p_club_id AND request_id=p_request_id;
 IF FOUND THEN
  IF prior.created_by<>actor OR prior.request_payload<>payload THEN RAISE EXCEPTION 'fnb_print_intent_conflict' USING ERRCODE='22023';END IF;
  RETURN floor_private.fnb_print_job_receipt_v1(prior.id)||jsonb_build_object('replayed',true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fnb-print-order:'||p_club_id::text||':'||p_order_id::text||':'||p_point,721));
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 receipt:=floor_private.fnb_print_order_snapshot_v1(p_club_id,p_order_id);
 IF p_original_job_id IS NULL THEN
  IF EXISTS(SELECT 1 FROM floor_private.fnb_print_jobs_v1 WHERE club_id=p_club_id AND order_id=p_order_id AND point=p_point AND original_job_id IS NULL)
  THEN RAISE EXCEPTION 'fnb_print_original_exists_use_reprint' USING ERRCODE='22023';END IF;
  SELECT c.revision,c.copies INTO revision,all_copies FROM floor_private.fnb_print_configs_v1 c WHERE c.club_id=p_club_id AND c.point=p_point FOR SHARE;
  IF NOT FOUND OR revision<>p_config_revision THEN RAISE EXCEPTION 'fnb_print_config_changed' USING ERRCODE='22023';END IF;
  config:=jsonb_build_object('point',p_point,'revision',revision,'copies',all_copies);
 ELSE
  SELECT * INTO original FROM floor_private.fnb_print_jobs_v1 WHERE id=p_original_job_id AND club_id=p_club_id AND order_id=p_order_id AND point=p_point AND original_job_id IS NULL;
  IF NOT FOUND OR original.receipt_snapshot<>receipt OR(original.config_snapshot->>'revision')::bigint<>p_config_revision
   OR NOT(p_copy_numbers<@original.copy_numbers)
  THEN RAISE EXCEPTION 'fnb_print_original_mismatch' USING ERRCODE='22023';END IF;
  config:=original.config_snapshot;
 END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_copy_numbers)n WHERE n>jsonb_array_length(config->'copies'))
 THEN RAISE EXCEPTION 'fnb_print_copy_not_configured' USING ERRCODE='22023';END IF;
 INSERT INTO floor_private.fnb_print_jobs_v1(club_id,order_id,point,request_id,created_by,request_payload,receipt_snapshot,config_snapshot,copy_numbers,original_job_id)
 VALUES(p_club_id,p_order_id,p_point,p_request_id,actor,payload,receipt,config,p_copy_numbers,p_original_job_id)RETURNING id INTO new_id;
 RETURN floor_private.fnb_print_job_receipt_v1(new_id)||jsonb_build_object('replayed',false);
END $fn$;

CREATE FUNCTION public.fnb_get_print_job_v1(p_club_id uuid,p_request_id uuid,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE job uuid;
BEGIN
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 SELECT id INTO job FROM floor_private.fnb_print_jobs_v1 WHERE club_id=p_club_id AND request_id=p_request_id;
 RETURN coalesce(floor_private.fnb_print_job_receipt_v1(job),jsonb_build_object('ok',true,'job',NULL,'events','[]'::jsonb));
END $fn$;

CREATE FUNCTION public.fnb_list_print_jobs_v1(p_club_id uuid,p_order_id uuid,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE jobs jsonb;
BEGIN
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 IF NOT EXISTS(SELECT 1 FROM public.fnb_orders WHERE id=p_order_id AND club_id=p_club_id)THEN RAISE EXCEPTION 'fnb_print_order_scope_invalid' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(floor_private.fnb_print_job_receipt_v1(j.id)ORDER BY j.created_at DESC,j.id),'[]'::jsonb)INTO jobs
 FROM(SELECT id,created_at FROM floor_private.fnb_print_jobs_v1 WHERE club_id=p_club_id AND order_id=p_order_id ORDER BY created_at DESC,id LIMIT 50)j;
 RETURN jsonb_build_object('ok',true,'jobs',jobs);
END $fn$;

CREATE FUNCTION public.fnb_claim_print_dispatch_v1(p_club_id uuid,p_job_id uuid,p_expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid;j floor_private.fnb_print_jobs_v1%ROWTYPE;current_revision bigint;
BEGIN
 actor:=floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 PERFORM pg_advisory_xact_lock(hashtextextended('fnb-print-job:'||p_job_id::text,722));
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 SELECT * INTO j FROM floor_private.fnb_print_jobs_v1 WHERE id=p_job_id AND club_id=p_club_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'fnb_print_job_not_found' USING ERRCODE='22023';END IF;
 IF j.created_by<>actor THEN RAISE EXCEPTION 'fnb_print_dispatch_actor_mismatch' USING ERRCODE='42501';END IF;
 IF floor_private.fnb_print_order_snapshot_v1(p_club_id,j.order_id)<>j.receipt_snapshot
 THEN RAISE EXCEPTION 'fnb_print_receipt_changed' USING ERRCODE='22023';END IF;
 IF j.original_job_id IS NULL THEN
  SELECT revision INTO current_revision FROM floor_private.fnb_print_configs_v1 WHERE club_id=p_club_id AND point=j.point FOR SHARE;
  IF current_revision IS DISTINCT FROM(j.config_snapshot->>'revision')::bigint THEN RAISE EXCEPTION 'fnb_print_config_changed' USING ERRCODE='22023';END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM floor_private.fnb_print_events_v1 WHERE job_id=j.id AND event_type='dispatch_authorized')THEN
  RETURN floor_private.fnb_print_job_receipt_v1(j.id)||jsonb_build_object('dispatch_granted',false);END IF;
 INSERT INTO floor_private.fnb_print_events_v1(job_id,club_id,event_request_id,reported_by,event_type)
 VALUES(j.id,p_club_id,gen_random_uuid(),actor,'dispatch_authorized');
 RETURN floor_private.fnb_print_job_receipt_v1(j.id)||jsonb_build_object('dispatch_granted',true);
END $fn$;

CREATE FUNCTION public.fnb_record_print_observation_v1(p_club_id uuid,p_job_id uuid,p_expected_actor uuid,p_event_request_id uuid,
 p_event text,p_copy_number integer DEFAULT NULL,p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid;j floor_private.fnb_print_jobs_v1%ROWTYPE;e floor_private.fnb_print_events_v1%ROWTYPE;number integer:=coalesce(p_copy_number,0);
BEGIN
 actor:=floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 IF p_job_id IS NULL OR p_event_request_id IS NULL OR p_event IS NULL OR p_event NOT IN('browser_dialog_opened','paper_confirmed','print_failed')
 THEN RAISE EXCEPTION 'fnb_print_observation_invalid' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fnb-print-job:'||p_job_id::text,722));
 PERFORM floor_private.fnb_print_actor_v1(p_club_id,p_expected_actor);
 SELECT * INTO j FROM floor_private.fnb_print_jobs_v1 WHERE id=p_job_id AND club_id=p_club_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'fnb_print_job_not_found' USING ERRCODE='22023';END IF;
 IF NOT EXISTS(SELECT 1 FROM floor_private.fnb_print_events_v1 WHERE job_id=j.id AND event_type='dispatch_authorized')
 THEN RAISE EXCEPTION 'fnb_print_dispatch_not_authorized' USING ERRCODE='22023';END IF;
 IF p_event='browser_dialog_opened' THEN
  IF j.created_by<>actor THEN RAISE EXCEPTION 'fnb_print_dispatch_actor_mismatch' USING ERRCODE='42501';END IF;
  IF number<>0 OR p_reason IS NOT NULL THEN RAISE EXCEPTION 'fnb_print_observation_invalid' USING ERRCODE='22023';END IF;
 ELSE
  IF NOT(number=ANY(j.copy_numbers)) OR number=0 OR(p_event='print_failed' AND(p_reason IS NULL OR length(btrim(p_reason))NOT BETWEEN 1 AND 240))
   OR(p_event='paper_confirmed' AND p_reason IS NOT NULL)
  THEN RAISE EXCEPTION 'fnb_print_observation_invalid' USING ERRCODE='22023';END IF;
  IF p_event='paper_confirmed' AND NOT EXISTS(SELECT 1 FROM floor_private.fnb_print_events_v1 WHERE job_id=j.id AND event_type='browser_dialog_opened')
  THEN RAISE EXCEPTION 'fnb_print_browser_observation_required' USING ERRCODE='22023';END IF;
 END IF;
 SELECT * INTO e FROM floor_private.fnb_print_events_v1 WHERE club_id=p_club_id AND event_request_id=p_event_request_id;
 IF FOUND THEN
  IF e.job_id<>j.id OR e.reported_by<>actor OR e.event_type<>p_event OR e.copy_number<>number OR e.reason IS DISTINCT FROM p_reason
  THEN RAISE EXCEPTION 'fnb_print_observation_intent_conflict' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('ok',true,'event',to_jsonb(e),'replayed',true);
 END IF;
 SELECT * INTO e FROM floor_private.fnb_print_events_v1 WHERE job_id=j.id AND event_type=p_event AND copy_number=number;
 IF FOUND THEN
  IF e.reported_by<>actor OR e.reason IS DISTINCT FROM p_reason THEN RAISE EXCEPTION 'fnb_print_observation_already_recorded' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('ok',true,'event',to_jsonb(e),'replayed',true);
 END IF;
 INSERT INTO floor_private.fnb_print_events_v1(job_id,club_id,event_request_id,reported_by,event_type,copy_number,reason)
 VALUES(j.id,p_club_id,p_event_request_id,actor,p_event,number,p_reason)RETURNING * INTO e;
 RETURN jsonb_build_object('ok',true,'event',to_jsonb(e),'replayed',false);
END $fn$;

REVOKE ALL ON FUNCTION floor_private.fnb_print_audit_immutable_v1(),floor_private.fnb_print_actor_v1(uuid,uuid),floor_private.fnb_print_order_snapshot_v1(uuid,uuid),floor_private.fnb_print_job_receipt_v1(uuid)FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.fnb_create_print_job_v1(uuid,uuid,text,uuid,uuid,bigint,integer[],uuid),public.fnb_get_print_job_v1(uuid,uuid,uuid),public.fnb_list_print_jobs_v1(uuid,uuid,uuid),public.fnb_claim_print_dispatch_v1(uuid,uuid,uuid),public.fnb_record_print_observation_v1(uuid,uuid,uuid,uuid,text,integer,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_create_print_job_v1(uuid,uuid,text,uuid,uuid,bigint,integer[],uuid),public.fnb_get_print_job_v1(uuid,uuid,uuid),public.fnb_list_print_jobs_v1(uuid,uuid,uuid),public.fnb_claim_print_dispatch_v1(uuid,uuid,uuid),public.fnb_record_print_observation_v1(uuid,uuid,uuid,uuid,text,integer,text)TO authenticated;
COMMIT;
