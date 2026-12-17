-- Registered comparator for NEW prospective forecasts. Never backfill old pairs.
-- Source draft: isolated TEST qualification precedes any production approval.
BEGIN;

-- BEGIN GENERATED CATALOG PREFLIGHT (qualified native catalog; refuse drift)
DO $catalog389pre$
DECLARE expected jsonb:='[{"key":"auth.uid()","hash":"cd0afec03eb362a9ecdfddfedf24cbe0","kind":"function","owned":false},{"key":"floor_private.check_registered_baseline_parent_v1()","hash":"f8d5d0a9ed543398d2d6ad07b6e83191","kind":"function","owned":true},{"key":"floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)","hash":"b12a433118f9b127db07f260abbaa690","kind":"function","owned":false},{"key":"floor_private.guard_registered_forecast_snapshot_v1()","hash":"92f2e7f7757428fbe0f4d0e824844a56","kind":"function","owned":true},{"key":"floor_private.reject_registered_baseline_mutation_v1()","hash":"87a7c9a35a6567f9c1efb4719e4ec01a","kind":"function","owned":true},{"key":"floor_private.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)","hash":"e5534f45c27e9a626de92cd74fb4fa58","kind":"function","owned":true},{"key":"floor_private.series_baseline_comparison_policy_v1(text)","hash":"28fe1de31520825df6af2027c6e13c4d","kind":"function","owned":true},{"key":"floor_private.series_baseline_event_type_v1(text)","hash":"257b5ce318fd451ef95775a3ccbbe304","kind":"function","owned":true},{"key":"floor_private.series_baseline_history_row_v1(jsonb,text,text,timestamptz,timestamptz)","hash":"ae7dc508262c010fd055df2dc26f8bda","kind":"function","owned":true},{"key":"floor_private.series_baseline_horizon_status_v1(text,timestamptz,timestamptz)","hash":"257cbd5b99d3e3b96dce7f8cdd9d7932","kind":"function","owned":true},{"key":"floor_private.series_baseline_timestamp_v1(text)","hash":"254ce6355903b5c1130be7262a73ebd4","kind":"function","owned":true},{"key":"floor_private.series_registered_baseline_v1(jsonb,timestamptz,timestamptz,text)","hash":"f2c648285f598907ac85d0bcd229082c","kind":"function","owned":true},{"key":"public._series_canonical_json_v1(jsonb)","hash":"9d5d5b0d65f8279102eee20650ad3b7d","kind":"function","owned":false},{"key":"public._series_canonical_jsonb_v1(jsonb)","hash":"076de7c0de3a3a5a5beb7772174bc215","kind":"function","owned":false},{"key":"public._series_canonical_timestamptz_v1(timestamp with time zone)","hash":"fc4a76fcd3736e2d785f62b442e9d275","kind":"function","owned":false},{"key":"public._series_count_metric_valid_v1(text,bigint)","hash":"958a8bbe54020a054b84a57b8b03e8cf","kind":"function","owned":false},{"key":"public._series_d2a_normalize_bounded_text_v1(text,integer)","hash":"5ea024e1f920aa4938e70223472440cd","kind":"function","owned":false},{"key":"public._series_d2a_normalize_evidence_manifest_v1(jsonb,timestamp with time zone)","hash":"cd38a8545e2ec4e975577b4c5f09c266","kind":"function","owned":false},{"key":"public._series_d2a_normalize_slice_manifest_v1(jsonb,integer,timestamp with time zone)","hash":"4098974aca32fd5e7081d572ba3cb455","kind":"function","owned":false},{"key":"public._series_d2a_normalize_text_set_v1(jsonb,integer)","hash":"0b6827893c14012f59e162b27aabf5b1","kind":"function","owned":false},{"key":"public._series_d2b_actual_metrics_json_v1(public.series_event_actual_revisions_v1)","hash":"890466dbe8c478476a9ced45cbc233b8","kind":"function","owned":false},{"key":"public._series_d2b_actual_truth_state_v1(uuid,text)","hash":"fe3e0dd8726846a726b4fd3c6f7aaf87","kind":"function","owned":false},{"key":"public._series_d2b_count_resolution_valid_v1(jsonb,text,bigint,text,bigint)","hash":"91a6888274400b63fa9e429013e2f59a","kind":"function","owned":false},{"key":"public._series_d2b_exact_keys_v1(jsonb,text[])","hash":"3d64e4707541d8666b808c44d97444c4","kind":"function","owned":false},{"key":"public._series_d2b_money_resolution_valid_v1(jsonb,text,numeric,text,smallint,text,numeric,text,smallint)","hash":"da981884c2762056fd6b0064e65cff10","kind":"function","owned":false},{"key":"public._series_d2b_reject_metadata_mutation_v1()","hash":"7745b4fbff333ad15c00619c238ccaf7","kind":"function","owned":false},{"key":"public._series_d2b_resolution_fields_valid_v1(jsonb,public.series_event_actual_revisions_v1,public.series_event_actual_revisions_v1)","hash":"36df558e82bccd3cefcea2ea4c408983","kind":"function","owned":false},{"key":"public._series_d2b_safe_actual_json_v1(public.series_event_actual_revisions_v1)","hash":"0978fdea53bb4ad3f264dec76337cbb6","kind":"function","owned":false},{"key":"public._series_decision_packet_content_hash_v1(public.series_decision_packets_v1)","hash":"9ee1d88717d5a5476d915db0ff2cfae7","kind":"function","owned":false},{"key":"public._series_decision_packet_content_payload_v1(public.series_decision_packets_v1)","hash":"aa6faac72ab600c5266eca01e0f592bf","kind":"function","owned":false},{"key":"public._series_decision_packet_request_payload_v1(public.series_decision_packets_v1)","hash":"fbc9653da2bf8aa4b1746ba9915b49c4","kind":"function","owned":false},{"key":"public._series_event_actual_content_payload_v1(public.series_event_actual_revisions_v1)","hash":"f2f13118fa2c6fff5e515a7e284de0cc","kind":"function","owned":false},{"key":"public._series_event_actual_request_payload_v1(public.series_event_actual_revisions_v1)","hash":"21ccac580b574461a8c4a5a2ad6eadbd","kind":"function","owned":false},{"key":"public._series_guard_decision_packet_mutation_v1()","hash":"1021d4d560e266718b0abf17501d309f","kind":"function","owned":false},{"key":"public._series_jsonb_has_forbidden_packet_key_v1(jsonb)","hash":"61aadb1c888fd43550ccd638489a80c0","kind":"function","owned":false},{"key":"public._series_jsonb_is_string_array_v1(jsonb)","hash":"cc1b75d9470fba0b31ffe1c1add0ce0a","kind":"function","owned":false},{"key":"public._series_money_metric_valid_v1(text,numeric,text,smallint)","hash":"df6b8f273e0696b88f021666b1525aea","kind":"function","owned":false},{"key":"public._series_packet_evidence_manifest_valid_v1(jsonb,timestamp with time zone)","hash":"8b508463d5ef0db549f083f901df9379","kind":"function","owned":false},{"key":"public._series_packet_normalize_information_key_v1(text)","hash":"f1dcb3d709fd3ce8e94876c54d1d131a","kind":"function","owned":false},{"key":"public._series_packet_reference_text_valid_v1(jsonb,integer)","hash":"6c3ed1e75c353708c6a6adc3269d8723","kind":"function","owned":false},{"key":"public._series_packet_research_artifact_reference_valid_v1(jsonb,text)","hash":"eb67f7f894dafd77f9002acd832c7519","kind":"function","owned":false},{"key":"public._series_packet_slice_manifest_valid_v1(jsonb,integer,timestamp with time zone)","hash":"580ff3a72aca5deba0e063bf4380f336","kind":"function","owned":false},{"key":"public._series_packet_source_cutoff_valid_v1(jsonb,timestamp with time zone)","hash":"c1b36a897b3ff31b3160426cffc5c3b9","kind":"function","owned":false},{"key":"public._series_reject_actual_revision_mutation_v1()","hash":"67f5959166a9cf055ce2947a1b6c4a38","kind":"function","owned":false},{"key":"public._series_sha256_jsonb_v1(jsonb)","hash":"6a94696a6806f519615c48259de1c55e","kind":"function","owned":false},{"key":"public._series_v_evidence_manifest_valid_v1(jsonb)","hash":"7ed9a7bd2b4fa54328320deafa4bfbb3","kind":"function","owned":false},{"key":"public._series_v_guard_candidate_history_v1()","hash":"1ad6c6808bb3e10c16e026db1f17e12c","kind":"function","owned":false},{"key":"public.get_series_forecast_baseline_v1(uuid,uuid)","hash":"d14a2f6dae5ed9d5fc1ee67861501438","kind":"function","owned":true},{"key":"public.is_club_owner(uuid,uuid)","hash":"08acc47eab3b7b9c043d168462b62d0e","kind":"function","owned":false},{"key":"public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)","hash":"248f43eba61274ddeebebabb5e35e344","kind":"function","owned":true},{"key":"public.series_event_in_club(uuid,uuid)","hash":"2f0b64e1d929bc20c4e665f7c575fa62","kind":"function","owned":false},{"key":"auth","hash":"1062633f71adcf2e4d1ebb3afe44c4c4","kind":"schema","owned":false},{"key":"extensions","hash":"f8880dcec1e558bc7622f689015def20","kind":"schema","owned":false},{"key":"floor_private","hash":"f8880dcec1e558bc7622f689015def20","kind":"schema","owned":false},{"key":"public","hash":"35d1983c395a3d23f8e27edcd73cc7f7","kind":"schema","owned":false},{"key":"floor_private.series_forecast_baselines_v1","hash":"f6692e4a4f3ce8e8264bda454a45da16","kind":"table","owned":true},{"key":"floor_private.series_forecast_issue_intents_v1","hash":"73ec20adb97364797883bb190ce96207","kind":"table","owned":true},{"key":"public.series_forecast_snapshots","hash":"283fead77be5ef30fb512d6cf168608e","kind":"table","owned":false},{"key":"series_registered_forecast_immutable_v1","hash":"629c4d8a140bfe268f272aebe7eef9cc","kind":"trigger","owned":true}]'::jsonb;actual jsonb:='[]'::jsonb;item jsonb;found_hash text;installed integer;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'series389_requires_postgres_executor'; END IF;
 PERFORM pg_catalog.set_config('search_path','',true);
 FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
  found_hash:=CASE item->>'kind'
   WHEN 'function' THEN (SELECT pg_catalog.md5(pg_catalog.jsonb_build_object('definition',replace(pg_catalog.pg_get_functiondef(p.oid),chr(13),''),'owner',pg_catalog.pg_get_userbyid(p.proowner),'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner)))a),'leakproof',p.proleakproof,'support',p.prosupport::text)::text) FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure((item->>'key')))
   WHEN 'schema' THEN (SELECT pg_catalog.md5(jsonb_build_object('owner',pg_catalog.pg_get_userbyid(n.nspowner),'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner)))a))::text)FROM pg_catalog.pg_namespace n WHERE n.nspname=(item->>'key'))
   WHEN 'trigger' THEN (SELECT pg_catalog.md5(jsonb_build_object('definition',pg_catalog.pg_get_triggerdef(t.oid,true),'enabled',t.tgenabled)::text)FROM pg_catalog.pg_trigger t WHERE t.tgrelid=pg_catalog.to_regclass('public.series_forecast_snapshots')AND t.tgname=(item->>'key'))
   WHEN 'table' THEN (SELECT pg_catalog.md5(jsonb_build_object(
'owner',pg_catalog.pg_get_userbyid(c.relowner),'kind',c.relkind,'persistence',c.relpersistence,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,'replica',c.relreplident,'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner)))a),
'columns',(SELECT jsonb_agg(jsonb_build_array(a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,a.attcollation::regcollation::text,pg_catalog.pg_get_expr(ad.adbin,ad.adrelid),(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(a.attacl,pg_catalog.acldefault('c',c.relowner)))a))ORDER BY a.attnum)FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
'constraints',(SELECT jsonb_agg(jsonb_build_array(k.conname,k.contype,k.convalidated,pg_catalog.pg_get_constraintdef(k.oid,true))ORDER BY k.conname)FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
'indexes',(SELECT jsonb_agg(jsonb_build_array(pg_catalog.pg_get_indexdef(ix.indexrelid),ix.indisvalid,ix.indisready,ix.indislive)ORDER BY pg_catalog.pg_get_indexdef(ix.indexrelid))FROM pg_catalog.pg_index ix WHERE ix.indrelid=c.oid),
'policies',(SELECT jsonb_agg(jsonb_build_array(p.polname,p.polcmd,p.polpermissive,(SELECT jsonb_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r)END ORDER BY r)FROM unnest(p.polroles)r),pg_catalog.pg_get_expr(p.polqual,p.polrelid),pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid))ORDER BY p.polname)FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid),
'triggers',(SELECT jsonb_agg(jsonb_build_array(t.tgname,pg_catalog.pg_get_triggerdef(t.oid,true),t.tgenabled)ORDER BY t.tgname)FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND ((item->>'owned')::boolean OR t.tgname<>'series_registered_forecast_immutable_v1'))
)::text)FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass((item->>'key')))
  END;
  actual:=actual||jsonb_build_array(item||jsonb_build_object('hash',found_hash));
 END LOOP;
 SELECT count(*)INTO installed FROM jsonb_array_elements(actual)a WHERE (a->>'owned')::boolean AND a->>'hash' IS NOT NULL;
 IF installed NOT IN(0,15) THEN RAISE EXCEPTION 'series389_partial_catalog_collision'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
  SELECT a->>'hash' INTO found_hash FROM jsonb_array_elements(actual)a WHERE a->>'kind'=item->>'kind' AND a->>'key'=item->>'key';
  IF NOT ((item->>'owned')::boolean AND installed=0) AND found_hash IS DISTINCT FROM item->>'hash' THEN
   RAISE EXCEPTION 'series389_catalog_drift: % %',item->>'kind',item->>'key';
  END IF;
 END LOOP;
END;
$catalog389pre$;
-- END GENERATED CATALOG PREFLIGHT




CREATE OR REPLACE FUNCTION floor_private.series_baseline_timestamp_v1(p_value text)
RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $timestamp$
BEGIN
 IF p_value IS NULL OR p_value LIKE '0000-%' OR p_value !~
  '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2}))?$'
 THEN RAISE EXCEPTION 'baseline_invalid_timestamp' USING ERRCODE='22023'; END IF;
 RETURN pg_catalog.date_trunc('milliseconds',p_value::timestamptz);
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
 RAISE EXCEPTION 'baseline_invalid_timestamp' USING ERRCODE='22023';
END;
$timestamp$;

CREATE OR REPLACE FUNCTION floor_private.series_baseline_event_type_v1(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $type$
 SELECT coalesce((SELECT k.keyword FROM pg_catalog.unnest(ARRAY[
  'super high roller','high roller','satellite','main','mystery','bounty','plo','deepstack','hyper','turbo'
 ]) WITH ORDINALITY AS k(keyword,ordinality)
 WHERE pg_catalog.strpos(pg_catalog.lower(coalesce(p_name,'')),k.keyword)>0
 ORDER BY k.ordinality LIMIT 1),'other')
$type$;

-- Validate the existing forecast-input-v1 row shape, then normalize only facts
-- consumed by the comparator. Target validation and history use this boundary.
CREATE OR REPLACE FUNCTION floor_private.series_baseline_history_row_v1(
 p_row jsonb,p_club text,p_target_id text,p_cutoff timestamptz,p_starts timestamptz
) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $row$
DECLARE
 required text[]:=ARRAY['event_id','event_name','event_date','buy_in','fee','serviceFeeAmount','gtd',
  'prize_pool_actual','total_entries','unique_entries','reentries','source','clubId','missingFields'];
 allowed text[]:=required||ARRAY['capacity','outcome_available_at'];
 field text;normalized_id text;entries numeric;available_at timestamptz;event_at timestamptz;identity jsonb;
BEGIN
 IF pg_catalog.jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 IF NOT(p_row ?& required) OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(p_row) AS k(key)
  WHERE NOT(k.key=ANY(allowed))) THEN
  RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 IF pg_catalog.jsonb_typeof(p_row->'event_id') IS DISTINCT FROM 'string' OR length(p_row->>'event_id')=0
  OR pg_catalog.jsonb_typeof(p_row->'clubId') IS DISTINCT FROM 'string'
  OR pg_catalog.jsonb_typeof(p_row->'source') IS DISTINCT FROM 'string'
  OR p_row->>'source' NOT IN('native','csv') THEN
  RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 IF p_row->>'clubId' IS DISTINCT FROM p_club THEN
  RAISE EXCEPTION 'baseline_club_mismatch' USING ERRCODE='22023'; END IF;
 FOREACH field IN ARRAY ARRAY['event_name','event_date','outcome_available_at'] LOOP
  IF p_row ? field AND pg_catalog.jsonb_typeof(p_row->field) NOT IN('null','string') THEN
   RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 END LOOP;
 FOREACH field IN ARRAY ARRAY['buy_in','fee','serviceFeeAmount','gtd','prize_pool_actual','total_entries','unique_entries','reentries','capacity'] LOOP
  IF p_row ? field AND pg_catalog.jsonb_typeof(p_row->field) NOT IN('null','number') THEN
   RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF pg_catalog.jsonb_typeof(p_row->'missingFields') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(p_row->'missingFields') AS f(value)
  WHERE pg_catalog.jsonb_typeof(f.value)<>'string') THEN
  RAISE EXCEPTION 'baseline_invalid_row' USING ERRCODE='22023'; END IF;
 normalized_id:=pg_catalog.normalize(p_row->>'event_id','NFC');
 IF normalized_id=pg_catalog.normalize(p_target_id,'NFC') THEN
  RAISE EXCEPTION 'baseline_duplicate_event' USING ERRCODE='22023'; END IF;
 identity:=pg_catalog.jsonb_build_object('eventId',p_row->>'event_id','normalizedId',normalized_id);
 IF p_row->'total_entries'='null'::jsonb THEN
  RETURN identity||pg_catalog.jsonb_build_object('state','noOutcome'); END IF;
 entries:=(p_row->>'total_entries')::numeric;
 IF entries<0 OR entries>9007199254740991 OR entries<>pg_catalog.trunc(entries) THEN
  RAISE EXCEPTION 'baseline_invalid_count' USING ERRCODE='22023'; END IF;
 IF coalesce(p_row->>'outcome_available_at','')='' THEN
  RETURN identity||pg_catalog.jsonb_build_object('state','unavailable'); END IF;
 BEGIN
  available_at:=floor_private.series_baseline_timestamp_v1(p_row->>'outcome_available_at');
  event_at:=floor_private.series_baseline_timestamp_v1(p_row->>'event_date');
 EXCEPTION WHEN invalid_parameter_value THEN
  RAISE EXCEPTION 'baseline_invalid_availability' USING ERRCODE='22023';
 END;
 IF available_at<event_at THEN
  RAISE EXCEPTION 'baseline_invalid_availability' USING ERRCODE='22023'; END IF;
 IF available_at>p_cutoff OR event_at>=p_starts OR event_at>p_cutoff THEN
  RETURN identity||pg_catalog.jsonb_build_object('state','afterCutoff'); END IF;
 RETURN identity||pg_catalog.jsonb_build_object('state','eligible','facts',pg_catalog.jsonb_build_object(
  'eventId',p_row->>'event_id',
  'eventIdHash',pg_catalog.encode(extensions.digest(pg_catalog.convert_to(normalized_id,'UTF8'),'sha256'),'hex'),
  'eventType',floor_private.series_baseline_event_type_v1(p_row->>'event_name'),
  'entries',entries::bigint,'eventAt',public._series_canonical_timestamptz_v1(event_at),
  'outcomeAvailableAt',public._series_canonical_timestamptz_v1(available_at),'source',p_row->>'source'));
END;
$row$;

CREATE OR REPLACE FUNCTION floor_private.series_registered_baseline_v1(
 p_payload jsonb,p_asof timestamptz,p_issued timestamptz,p_horizon text
) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $baseline$
DECLARE
 target jsonb;starts timestamptz;cutoff timestamptz;issued timestamptz;field text;event_type text;
 pool jsonb;excluded jsonb;source_facts jsonb;pool_ids jsonb;identity jsonb;
 row_count bigint;distinct_count bigint;entry_sum numeric;use_same_type boolean;sample_count bigint;estimate bigint;
BEGIN
 IF pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'baseline_invalid_payload' USING ERRCODE='22023'; END IF;
 IF p_payload->>'version' IS DISTINCT FROM 'series-forecast-input-v1'
  OR NOT(p_payload ?& ARRAY['version','event','history','options'])
  OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
   WHERE k.key NOT IN('version','event','history','options'))
  OR pg_catalog.jsonb_typeof(p_payload->'event') IS DISTINCT FROM 'object'
  OR pg_catalog.jsonb_typeof(p_payload->'history') IS DISTINCT FROM 'array'
  OR pg_catalog.jsonb_typeof(p_payload->'options') IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'baseline_invalid_payload' USING ERRCODE='22023'; END IF;
 IF pg_catalog.octet_length(p_payload::text)>4194304 OR pg_catalog.jsonb_array_length(p_payload->'history')>10000 THEN
  RAISE EXCEPTION 'baseline_payload_too_large' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_each(p_payload->'options') AS o(key,value)
  WHERE o.key NOT IN('calendarFeatures','censoring') OR pg_catalog.jsonb_typeof(o.value)<>'boolean') THEN
  RAISE EXCEPTION 'baseline_invalid_payload' USING ERRCODE='22023'; END IF;
 target:=p_payload->'event';
 IF p_asof IS NULL OR p_issued IS NULL OR NOT pg_catalog.isfinite(p_asof) OR NOT pg_catalog.isfinite(p_issued)
  OR p_horizon IS NULL OR p_horizon NOT IN('T-21','T-7','T-1','T-0') THEN
  RAISE EXCEPTION 'baseline_invalid_timing' USING ERRCODE='22023'; END IF;
 BEGIN starts:=floor_private.series_baseline_timestamp_v1(target->>'event_date');
 EXCEPTION WHEN invalid_parameter_value THEN
  RAISE EXCEPTION 'baseline_invalid_timing' USING ERRCODE='22023'; END;
 cutoff:=pg_catalog.date_trunc('milliseconds',p_asof);issued:=pg_catalog.date_trunc('milliseconds',p_issued);
 IF cutoff>issued OR issued>starts THEN
  RAISE EXCEPTION 'baseline_invalid_timing' USING ERRCODE='22023'; END IF;
 PERFORM floor_private.series_baseline_history_row_v1(target,target->>'clubId',NULL,cutoff,starts);
 FOREACH field IN ARRAY ARRAY['total_entries','unique_entries','reentries','prize_pool_actual','outcome_available_at'] LOOP
  IF coalesce(target->field,'null'::jsonb)<>'null'::jsonb THEN
   RAISE EXCEPTION 'baseline_target_outcome_present' USING ERRCODE='22023'; END IF;
 END LOOP;
 -- Materialize row validation once; aggregate in SQL rather than repeatedly copy
 -- a growing JSON array for each history row.
 WITH normalized AS MATERIALIZED (
  SELECT floor_private.series_baseline_history_row_v1(h.value,target->>'clubId',target->>'event_id',cutoff,starts) AS r
  FROM pg_catalog.jsonb_array_elements(p_payload->'history') AS h(value)
 )
 SELECT count(*),count(DISTINCT r->>'normalizedId'),
  coalesce(sum((r->'facts'->>'entries')::numeric) FILTER(WHERE r->>'state'='eligible'),0),
  coalesce(pg_catalog.jsonb_agg(r->'facts' ORDER BY (r->'facts'->>'eventAt')::timestamptz DESC,
   (r->'facts'->>'eventIdHash') COLLATE "C") FILTER(WHERE r->>'state'='eligible'),'[]'::jsonb),
  pg_catalog.jsonb_build_object('unavailable',count(*) FILTER(WHERE r->>'state'='unavailable'),
   'afterCutoff',count(*) FILTER(WHERE r->>'state'='afterCutoff'),'noOutcome',count(*) FILTER(WHERE r->>'state'='noOutcome'))
 INTO row_count,distinct_count,entry_sum,pool,excluded FROM normalized;
 IF row_count<>distinct_count THEN
  RAISE EXCEPTION 'baseline_duplicate_event' USING ERRCODE='22023'; END IF;
 IF entry_sum>9007199254740991 THEN
  RAISE EXCEPTION 'baseline_invalid_count' USING ERRCODE='22023'; END IF;
 event_type:=floor_private.series_baseline_event_type_v1(target->>'event_name');
 SELECT EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(pool) AS h(value)
  WHERE h.value->>'eventType'=event_type) INTO use_same_type;
 SELECT count(*),pg_catalog.round(avg((s.value->>'entries')::numeric))::bigint INTO sample_count,estimate
 FROM(SELECT h.value FROM pg_catalog.jsonb_array_elements(pool) WITH ORDINALITY AS h(value,ordinality)
  WHERE NOT use_same_type OR h.value->>'eventType'=event_type ORDER BY h.ordinality LIMIT 3) AS s;
 SELECT coalesce(pg_catalog.jsonb_agg(h.value-'eventId' ORDER BY h.ordinality),'[]'::jsonb),
  coalesce(pg_catalog.jsonb_agg(h.value->'eventId' ORDER BY h.ordinality),'[]'::jsonb)
 INTO source_facts,pool_ids FROM pg_catalog.jsonb_array_elements(pool) WITH ORDINALITY AS h(value,ordinality);
 identity:=pg_catalog.jsonb_build_object('version','series-last3-same-type-mean-v1','clubId',target->>'clubId',
  'eventId',target->>'event_id','eventType',event_type,'horizon',p_horizon,'unit','entries',
  'asOfTs',public._series_canonical_timestamptz_v1(cutoff),'issuedAt',public._series_canonical_timestamptz_v1(issued));
 RETURN identity||pg_catalog.jsonb_build_object('inputHash',public._series_sha256_jsonb_v1(identity||pg_catalog.jsonb_build_object('history',source_facts)),
  'estimate',estimate,'count',sample_count,'sameType',use_same_type,'historyPoolIds',pool_ids,'excluded',excluded);
END;
$baseline$;

-- Same windows as PROSPECTIVE_HORIZON_POLICY_V1. Classification uses server
-- acceptance time after validation/serialization, never a caller's old timestamp.
CREATE OR REPLACE FUNCTION floor_private.series_baseline_horizon_status_v1(p_horizon text,p_target timestamptz,p_when timestamptz)
RETURNS text LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $horizon$
DECLARE lead_minutes integer;late_minutes integer;due timestamptz;
BEGIN
 IF p_horizon IS NULL OR p_horizon NOT IN('T-21','T-7','T-1','T-0') OR p_target IS NULL OR p_when IS NULL
  OR NOT pg_catalog.isfinite(p_target) OR NOT pg_catalog.isfinite(p_when) THEN
  RAISE EXCEPTION 'series_forecast_invalid_horizon' USING ERRCODE='22023'; END IF;
 p_target:=pg_catalog.date_trunc('milliseconds',p_target);
 p_when:=pg_catalog.date_trunc('milliseconds',p_when);
 lead_minutes:=CASE p_horizon WHEN 'T-21' THEN 30240 WHEN 'T-7' THEN 10080 WHEN 'T-1' THEN 1440 ELSE 0 END;
 late_minutes:=CASE p_horizon WHEN 'T-21' THEN 1440 WHEN 'T-7' THEN 1440 WHEN 'T-1' THEN 360 ELSE 0 END;
 due:=p_target-pg_catalog.make_interval(mins=>lead_minutes);
 IF p_when>=p_target THEN RETURN 'MISSED'; END IF;
 IF p_when<due-interval'15minutes' THEN RETURN 'NOT_YET_DUE'; END IF;
 IF p_when<=due THEN RETURN 'ON_TIME'; END IF;
 IF p_when<=due+pg_catalog.make_interval(mins=>late_minutes) THEN RETURN 'LATE_WITHIN_ALLOWED_WINDOW'; END IF;
 RETURN 'MISSED';
END;
$horizon$;

CREATE OR REPLACE FUNCTION floor_private.series_baseline_comparison_policy_v1(p_timing text)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = ''
AS $policy$
 SELECT p.value||pg_catalog.jsonb_build_object('policyHash',public._series_sha256_jsonb_v1(p.value))
 FROM(SELECT pg_catalog.jsonb_build_object('version','series-baseline-mae-shadow-v1','mode','shadow','primaryMetric','MAE',
  'minimumDistinctTargets',20,'protectedMinimumDistinctTargets',5,'automaticPromotion',false,
  'horizonPolicyId','series-research-horizon-policy-v1','horizonTimingStatus',p_timing,'primaryTimingStatus','ON_TIME',
  'successCriterion','lower_mae_without_protected_regression','unit','entries','targetMetric','entries',
  'forecastSelection','first_registered_on_time_per_target_and_configuration',
  'actualSelection','current_authoritative_native_revision','claimScope','observed_registered_pairs_only',
  'groupBy',pg_catalog.jsonb_build_array('clubId','eventType','horizon','predictorId','engineVersion',
   'featureSchemaVersion','modelConfigHash','codeSha')) AS value) AS p
$policy$;

ALTER FUNCTION floor_private.series_baseline_timestamp_v1(text) OWNER TO postgres;
ALTER FUNCTION floor_private.series_baseline_event_type_v1(text) OWNER TO postgres;
ALTER FUNCTION floor_private.series_baseline_history_row_v1(jsonb,text,text,timestamptz,timestamptz) OWNER TO postgres;
ALTER FUNCTION floor_private.series_registered_baseline_v1(jsonb,timestamptz,timestamptz,text) OWNER TO postgres;
ALTER FUNCTION floor_private.series_baseline_horizon_status_v1(text,timestamptz,timestamptz) OWNER TO postgres;
ALTER FUNCTION floor_private.series_baseline_comparison_policy_v1(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.series_baseline_timestamp_v1(text),floor_private.series_baseline_event_type_v1(text),
 floor_private.series_baseline_history_row_v1(jsonb,text,text,timestamptz,timestamptz),
 floor_private.series_registered_baseline_v1(jsonb,timestamptz,timestamptz,text),
 floor_private.series_baseline_horizon_status_v1(text,timestamptz,timestamptz),
 floor_private.series_baseline_comparison_policy_v1(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE IF NOT EXISTS floor_private.series_forecast_issue_intents_v1(
 actor_id uuid NOT NULL,request_id uuid NOT NULL,club_id uuid NOT NULL REFERENCES public.clubs(id),
 payload jsonb NOT NULL,status text NOT NULL CHECK(status IN('issued','cancelled')),result jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,request_id)
);
CREATE TABLE IF NOT EXISTS floor_private.series_forecast_baselines_v1(
 snapshot_id uuid PRIMARY KEY REFERENCES public.series_forecast_snapshots(id) DEFERRABLE INITIALLY DEFERRED,
 created_by uuid NOT NULL,request_id uuid NOT NULL,registered_at timestamptz NOT NULL,
 baseline jsonb NOT NULL,policy jsonb NOT NULL,UNIQUE(created_by,request_id),
 CHECK((pg_catalog.jsonb_typeof(baseline)='object' AND baseline->>'version'='series-last3-same-type-mean-v1'
  AND baseline->>'unit'='entries' AND baseline->>'inputHash'~'^[a-f0-9]{64}$') IS TRUE),
 CHECK((pg_catalog.jsonb_typeof(policy)='object' AND policy->>'version'='series-baseline-mae-shadow-v1'
  AND policy->'automaticPromotion'='false'::jsonb) IS TRUE)
);
ALTER TABLE floor_private.series_forecast_issue_intents_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE floor_private.series_forecast_baselines_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.series_forecast_issue_intents_v1,floor_private.series_forecast_baselines_v1
 FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION floor_private.reject_registered_baseline_mutation_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $immutable$
BEGIN RAISE EXCEPTION 'series_registered_baseline_immutable' USING ERRCODE='55000'; END;
$immutable$;

CREATE OR REPLACE FUNCTION floor_private.guard_registered_forecast_snapshot_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $snapshot_guard$
BEGIN
 IF EXISTS(SELECT 1 FROM floor_private.series_forecast_baselines_v1 b WHERE b.snapshot_id=OLD.id) THEN
  RAISE EXCEPTION 'series_registered_forecast_immutable' USING ERRCODE='55000'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END;
$snapshot_guard$;

CREATE OR REPLACE FUNCTION floor_private.check_registered_baseline_parent_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $parent$
BEGIN
 IF NOT EXISTS(
  SELECT 1 FROM public.series_forecast_snapshots s
  JOIN floor_private.series_forecast_issue_intents_v1 r
   ON r.actor_id=NEW.created_by AND r.request_id=NEW.request_id AND r.status='issued'
  WHERE s.id=NEW.snapshot_id AND s.created_by=NEW.created_by
   AND s.club_id=r.club_id AND s.club_id::text=NEW.baseline->>'clubId'
   AND s.event_id::text=NEW.baseline->>'eventId' AND s.horizon=NEW.baseline->>'horizon'
   AND s.created_at=NEW.registered_at AND NEW.registered_at<s.target_event_ts
   AND s.as_of_ts<=s.forecast_issued_at AND s.forecast_issued_at<=NEW.registered_at
   AND r.payload->'baseline'=NEW.baseline AND r.result->'baseline'=NEW.baseline
   AND r.result->'policy'=NEW.policy AND r.result->>'snapshotId'=NEW.snapshot_id::text
   AND NEW.baseline=floor_private.series_registered_baseline_v1(s.forecast_input_payload,s.as_of_ts,s.forecast_issued_at,s.horizon)
   AND floor_private.series_baseline_horizon_status_v1(s.horizon,s.target_event_ts,NEW.registered_at) IN('ON_TIME','LATE_WITHIN_ALLOWED_WINDOW')
   AND NEW.policy=floor_private.series_baseline_comparison_policy_v1(
    floor_private.series_baseline_horizon_status_v1(s.horizon,s.target_event_ts,NEW.registered_at))
 ) THEN RAISE EXCEPTION 'series_registered_baseline_parent_mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$parent$;
DO $triggers$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public.series_forecast_snapshots'::regclass
  AND tgname='series_registered_forecast_immutable_v1') THEN
  CREATE TRIGGER series_registered_forecast_immutable_v1 BEFORE UPDATE OR DELETE ON public.series_forecast_snapshots
   FOR EACH ROW EXECUTE FUNCTION floor_private.guard_registered_forecast_snapshot_v1();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='floor_private.series_forecast_issue_intents_v1'::regclass
  AND tgname='series_forecast_issue_immutable_v1') THEN
  CREATE TRIGGER series_forecast_issue_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.series_forecast_issue_intents_v1
   FOR EACH ROW EXECUTE FUNCTION floor_private.reject_registered_baseline_mutation_v1();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='floor_private.series_forecast_baselines_v1'::regclass
  AND tgname='series_forecast_baseline_immutable_v1') THEN
  CREATE TRIGGER series_forecast_baseline_immutable_v1 BEFORE UPDATE OR DELETE ON floor_private.series_forecast_baselines_v1
   FOR EACH ROW EXECUTE FUNCTION floor_private.reject_registered_baseline_mutation_v1();
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='floor_private.series_forecast_baselines_v1'::regclass
  AND tgname='series_forecast_baseline_parent_v1') THEN
  CREATE CONSTRAINT TRIGGER series_forecast_baseline_parent_v1 AFTER INSERT ON floor_private.series_forecast_baselines_v1
   DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION floor_private.check_registered_baseline_parent_v1();
 END IF;
END;
$triggers$;

CREATE OR REPLACE FUNCTION floor_private.resolve_series_forecast_issue_v1(
 p_club_id uuid,p_request_id uuid,p_snapshot jsonb,p_baseline jsonb,p_action text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' SET timezone = 'UTC'
AS $resolve$
DECLARE
 actor uuid:=auth.uid();v_event_id uuid;payload jsonb;prior floor_private.series_forecast_issue_intents_v1%ROWTYPE;
 expected jsonb;policy jsonb;answer jsonb;field text;number_value numeric;timing_status text;
 asof_ts timestamptz;issued_ts timestamptz;target_ts timestamptz;registered_ts timestamptz;
 v_snapshot_id uuid;snapshot_row public.series_forecast_snapshots%ROWTYPE;
 allowed text[]:=ARRAY['event_id','horizon','days_before','forecast_base','forecast_low','forecast_high','confidence_tier',
  'candidate_gtd','overlay_risk_pct','source_label','notes','forecast_issued_at','as_of_ts','target_event_ts',
  'provenance_kind','provenance_completeness','forecast_identity_eligible','engine_version','feature_schema_version',
  'code_sha','model_config_hash','trial_count','selection_protocol_id','predictor_id','calibration_pool_id',
  'target_input_hash','training_data_hash','input_content_hash','forecast_instance_id','derived_from_input_hash','forecast_input_payload'];
BEGIN
 IF actor IS NULL OR p_club_id IS NULL OR public.is_club_owner(actor,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR p_action IS NULL OR p_action NOT IN('issue','read','cancel')
  OR pg_catalog.jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
  OR pg_catalog.jsonb_typeof(p_baseline) IS DISTINCT FROM 'object' THEN
  RAISE EXCEPTION 'series_forecast_invalid_intent' USING ERRCODE='22023'; END IF;
 payload:=pg_catalog.jsonb_build_object('clubId',p_club_id::text,'snapshot',p_snapshot,'baseline',p_baseline);
 IF pg_catalog.octet_length(payload::text)>5242880 THEN
  RAISE EXCEPTION 'series_forecast_intent_too_large' USING ERRCODE='22023'; END IF;
 v_event_id:=(p_snapshot->>'event_id')::uuid;
 IF v_event_id IS NULL OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 PERFORM floor_private.floor_table_v3_lock_receipt(actor,'resolve_series_forecast_issue_v1',p_request_id);
 -- Authorization must be read again AFTER the serialization wait, also for replay.
 IF public.is_club_owner(actor,p_club_id) IS NOT TRUE OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 SELECT * INTO prior FROM floor_private.series_forecast_issue_intents_v1 r
  WHERE r.actor_id=actor AND r.request_id=p_request_id;
 IF FOUND THEN
  IF prior.club_id<>p_club_id OR prior.payload IS DISTINCT FROM payload THEN
   RAISE EXCEPTION 'series_forecast_intent_conflict' USING ERRCODE='22023'; END IF;
  answer:=prior.result||pg_catalog.jsonb_build_object('replayed',true);
  IF public.is_club_owner(actor,p_club_id) IS NOT TRUE OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
  RETURN answer;
 END IF;
 answer:=pg_catalog.jsonb_build_object('version','series-forecast-issue-result-v1','actorId',actor,'clubId',p_club_id,
  'eventId',v_event_id,'requestId',p_request_id,'matchesIntent',true,'replayed',false);
 IF p_action='read' THEN
  IF public.is_club_owner(actor,p_club_id) IS NOT TRUE OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
  RETURN answer||pg_catalog.jsonb_build_object('status','not_recorded');
 ELSIF p_action='cancel' THEN
  answer:=answer||pg_catalog.jsonb_build_object('status','cancelled');
  INSERT INTO floor_private.series_forecast_issue_intents_v1(actor_id,request_id,club_id,payload,status,result)
   VALUES(actor,p_request_id,p_club_id,payload,'cancelled',answer);
  IF public.is_club_owner(actor,p_club_id) IS NOT TRUE OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
  RETURN answer;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(p_snapshot) AS k(key) WHERE NOT(k.key=ANY(allowed)))
  OR NOT(p_snapshot ?& ARRAY['event_id','horizon','forecast_base','forecast_low','forecast_high','forecast_input_payload',
   'as_of_ts','forecast_issued_at','target_event_ts','forecast_identity_eligible','provenance_completeness'])
  OR p_snapshot->>'source_label' IS DISTINCT FROM 'engine' OR p_snapshot->>'provenance_kind' IS DISTINCT FROM 'engine'
  OR p_snapshot->>'provenance_completeness' NOT IN('complete','missing_code_sha')
  OR pg_catalog.jsonb_typeof(p_snapshot->'forecast_identity_eligible') IS DISTINCT FROM 'boolean'
  OR coalesce(p_snapshot->'derived_from_input_hash','null'::jsonb)<>'null'::jsonb THEN
  RAISE EXCEPTION 'series_forecast_invalid_snapshot' USING ERRCODE='22023'; END IF;
 FOREACH field IN ARRAY ARRAY['forecast_base','forecast_low','forecast_high','days_before','trial_count','candidate_gtd'] LOOP
  IF field=ANY(ARRAY['forecast_base','forecast_low','forecast_high'])
   AND pg_catalog.jsonb_typeof(p_snapshot->field) IS DISTINCT FROM 'number' THEN
   RAISE EXCEPTION 'series_forecast_invalid_number' USING ERRCODE='22023'; END IF;
  IF p_snapshot ? field AND p_snapshot->field<>'null'::jsonb THEN
   IF pg_catalog.jsonb_typeof(p_snapshot->field) IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'series_forecast_invalid_number' USING ERRCODE='22023'; END IF;
   number_value:=(p_snapshot->>field)::numeric;
   IF number_value<0 OR number_value<>pg_catalog.trunc(number_value) OR number_value>9007199254740991
    OR(field<>'candidate_gtd' AND number_value>2147483647) THEN
    RAISE EXCEPTION 'series_forecast_invalid_number' USING ERRCODE='22023'; END IF;
  END IF;
 END LOOP;
 asof_ts:=floor_private.series_baseline_timestamp_v1(p_snapshot->>'as_of_ts');
 issued_ts:=floor_private.series_baseline_timestamp_v1(p_snapshot->>'forecast_issued_at');
 target_ts:=floor_private.series_baseline_timestamp_v1(p_snapshot->>'target_event_ts');
 IF p_snapshot->>'as_of_ts'<>public._series_canonical_timestamptz_v1(asof_ts)
  OR p_snapshot->>'forecast_issued_at'<>public._series_canonical_timestamptz_v1(issued_ts)
  OR p_snapshot->>'target_event_ts'<>public._series_canonical_timestamptz_v1(target_ts)
  OR p_snapshot->'forecast_input_payload'->'event'->>'clubId' IS DISTINCT FROM p_club_id::text
  OR p_snapshot->'forecast_input_payload'->'event'->>'event_id' IS DISTINCT FROM v_event_id::text
  OR p_snapshot->'forecast_input_payload'->'event'->>'source' IS DISTINCT FROM 'native'
  OR floor_private.series_baseline_timestamp_v1(p_snapshot->'forecast_input_payload'->'event'->>'event_date')<>target_ts
  OR NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=v_event_id AND t.club_id=p_club_id
   AND pg_catalog.date_trunc('milliseconds',t.start_time)=target_ts) THEN
  RAISE EXCEPTION 'series_forecast_scope_or_timing_mismatch' USING ERRCODE='22023'; END IF;
 expected:=floor_private.series_registered_baseline_v1(p_snapshot->'forecast_input_payload',asof_ts,issued_ts,p_snapshot->>'horizon');
 IF p_baseline IS DISTINCT FROM expected THEN
  RAISE EXCEPTION 'series_forecast_baseline_mismatch' USING ERRCODE='22023'; END IF;
 registered_ts:=pg_catalog.date_trunc('milliseconds',pg_catalog.clock_timestamp());
 IF registered_ts>=target_ts OR issued_ts>registered_ts THEN
  RAISE EXCEPTION 'series_forecast_not_prospective' USING ERRCODE='22023'; END IF;
 timing_status:=floor_private.series_baseline_horizon_status_v1(p_snapshot->>'horizon',target_ts,registered_ts);
 IF timing_status='NOT_YET_DUE' THEN RAISE EXCEPTION 'series_forecast_horizon_not_yet_due' USING ERRCODE='22023'; END IF;
 IF timing_status='MISSED' THEN RAISE EXCEPTION 'series_forecast_horizon_missed' USING ERRCODE='22023'; END IF;
 policy:=floor_private.series_baseline_comparison_policy_v1(timing_status);
 v_snapshot_id:=pg_catalog.gen_random_uuid();
 -- Deferred parent constraint allows the comparator to be inserted FIRST. Both
 -- records become visible together, only after the whole transaction commits.
 INSERT INTO floor_private.series_forecast_baselines_v1(snapshot_id,created_by,request_id,registered_at,baseline,policy)
  VALUES(v_snapshot_id,actor,p_request_id,registered_ts,expected,policy);
 SELECT * INTO snapshot_row FROM pg_catalog.jsonb_populate_record(NULL::public.series_forecast_snapshots,
  p_snapshot||pg_catalog.jsonb_build_object('id',v_snapshot_id,'club_id',p_club_id,'created_by',actor,
   'created_at',public._series_canonical_timestamptz_v1(registered_ts)));
 INSERT INTO public.series_forecast_snapshots SELECT(snapshot_row).*;
 answer:=answer||pg_catalog.jsonb_build_object('status','issued','snapshotId',v_snapshot_id,'baseline',expected,'policy',policy,
  'registeredAt',public._series_canonical_timestamptz_v1(registered_ts));
 INSERT INTO floor_private.series_forecast_issue_intents_v1(actor_id,request_id,club_id,payload,status,result)
  VALUES(actor,p_request_id,p_club_id,payload,'issued',answer);
 -- A wait in either persistence path must not let revocation or a crossed target
 -- date turn into a successful publication with an old timestamp.
 IF public.is_club_owner(actor,p_club_id) IS NOT TRUE OR public.series_event_in_club(v_event_id,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 IF pg_catalog.clock_timestamp()>=target_ts THEN
  RAISE EXCEPTION 'series_forecast_not_prospective' USING ERRCODE='22023'; END IF;
 -- Persistence can wait on a foreign-key/row lock after registration time was
 -- captured. Do not certify an earlier horizon bucket after that bucket closed.
 IF floor_private.series_baseline_horizon_status_v1(p_snapshot->>'horizon',target_ts,
  pg_catalog.clock_timestamp()) IS DISTINCT FROM timing_status THEN
  RAISE EXCEPTION 'series_forecast_horizon_changed_during_issue' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tournaments t WHERE t.id=v_event_id AND t.club_id=p_club_id
  AND pg_catalog.date_trunc('milliseconds',t.start_time)=target_ts) THEN
  RAISE EXCEPTION 'series_forecast_scope_or_timing_mismatch' USING ERRCODE='22023'; END IF;
 RETURN answer;
END;
$resolve$;

-- This small entry point is the release/rollback boundary: suspend issuance while
-- retaining read/cancel recovery without rewriting immutable records.
CREATE OR REPLACE FUNCTION public.resolve_series_forecast_issue_v1(
 p_club_id uuid,p_request_id uuid,p_snapshot jsonb,p_baseline jsonb,p_action text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $entry$
BEGIN
 IF p_action IS NULL OR p_action NOT IN('issue','read','cancel') THEN
  RAISE EXCEPTION 'series_forecast_invalid_action' USING ERRCODE='22023'; END IF;
 RETURN floor_private.resolve_series_forecast_issue_v1(p_club_id,p_request_id,p_snapshot,p_baseline,p_action);
END;
$entry$;

CREATE OR REPLACE FUNCTION public.get_series_forecast_baseline_v1(p_club_id uuid,p_snapshot_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $read$
DECLARE actor uuid:=auth.uid();s public.series_forecast_snapshots%ROWTYPE;
 b floor_private.series_forecast_baselines_v1%ROWTYPE;answer jsonb;timing_status text;
BEGIN
 IF actor IS NULL OR p_club_id IS NULL OR public.is_club_owner(actor,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.series_forecast_snapshots f
  WHERE f.id=p_snapshot_id AND f.club_id=p_club_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'series_forecast_snapshot_unavailable' USING ERRCODE='22023'; END IF;
 SELECT * INTO b FROM floor_private.series_forecast_baselines_v1 r WHERE r.snapshot_id=s.id;
 answer:=pg_catalog.jsonb_build_object('version','series-forecast-baseline-read-v1','actorId',actor,'clubId',p_club_id,
  'snapshotId',s.id,'eventId',s.event_id,'horizon',s.horizon);
 IF FOUND THEN answer:=answer||pg_catalog.jsonb_build_object('status','registered','baseline',b.baseline,'policy',b.policy,
  'registeredAt',public._series_canonical_timestamptz_v1(b.registered_at),'createdBy',b.created_by,'requestId',b.request_id);
  timing_status:=floor_private.series_baseline_horizon_status_v1(s.horizon,s.target_event_ts,b.registered_at);
  IF timing_status NOT IN('ON_TIME','LATE_WITHIN_ALLOWED_WINDOW')
   OR b.policy IS DISTINCT FROM floor_private.series_baseline_comparison_policy_v1(timing_status) THEN
   answer:=answer||pg_catalog.jsonb_build_object('status','unqualified','reason','unverified_horizon_registration');
  END IF;
 ELSE answer:=answer||pg_catalog.jsonb_build_object('status','unavailable','reason','no_registered_baseline'); END IF;
 IF public.is_club_owner(actor,p_club_id) IS NOT TRUE THEN
  RAISE EXCEPTION 'actor_not_allowed' USING ERRCODE='42501'; END IF;
 RETURN answer;
END;
$read$;

ALTER FUNCTION floor_private.reject_registered_baseline_mutation_v1() OWNER TO postgres;
ALTER FUNCTION floor_private.guard_registered_forecast_snapshot_v1() OWNER TO postgres;
ALTER FUNCTION floor_private.check_registered_baseline_parent_v1() OWNER TO postgres;
ALTER FUNCTION floor_private.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text) OWNER TO postgres;
ALTER FUNCTION public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text) OWNER TO postgres;
ALTER FUNCTION public.get_series_forecast_baseline_v1(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION floor_private.reject_registered_baseline_mutation_v1(),floor_private.guard_registered_forecast_snapshot_v1(),
 floor_private.check_registered_baseline_parent_v1(),
 floor_private.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text),
 public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text),public.get_series_forecast_baseline_v1(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text),
 public.get_series_forecast_baseline_v1(uuid,uuid) TO authenticated;

-- BEGIN GENERATED CATALOG POSTCHECK (qualified native catalog; refuse drift)
DO $catalog389post$
DECLARE expected jsonb:='[{"key":"auth.uid()","hash":"cd0afec03eb362a9ecdfddfedf24cbe0","kind":"function","owned":false},{"key":"floor_private.check_registered_baseline_parent_v1()","hash":"f8d5d0a9ed543398d2d6ad07b6e83191","kind":"function","owned":true},{"key":"floor_private.floor_table_v3_lock_receipt(uuid,text,uuid)","hash":"b12a433118f9b127db07f260abbaa690","kind":"function","owned":false},{"key":"floor_private.guard_registered_forecast_snapshot_v1()","hash":"92f2e7f7757428fbe0f4d0e824844a56","kind":"function","owned":true},{"key":"floor_private.reject_registered_baseline_mutation_v1()","hash":"87a7c9a35a6567f9c1efb4719e4ec01a","kind":"function","owned":true},{"key":"floor_private.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)","hash":"e5534f45c27e9a626de92cd74fb4fa58","kind":"function","owned":true},{"key":"floor_private.series_baseline_comparison_policy_v1(text)","hash":"28fe1de31520825df6af2027c6e13c4d","kind":"function","owned":true},{"key":"floor_private.series_baseline_event_type_v1(text)","hash":"257b5ce318fd451ef95775a3ccbbe304","kind":"function","owned":true},{"key":"floor_private.series_baseline_history_row_v1(jsonb,text,text,timestamptz,timestamptz)","hash":"ae7dc508262c010fd055df2dc26f8bda","kind":"function","owned":true},{"key":"floor_private.series_baseline_horizon_status_v1(text,timestamptz,timestamptz)","hash":"257cbd5b99d3e3b96dce7f8cdd9d7932","kind":"function","owned":true},{"key":"floor_private.series_baseline_timestamp_v1(text)","hash":"254ce6355903b5c1130be7262a73ebd4","kind":"function","owned":true},{"key":"floor_private.series_registered_baseline_v1(jsonb,timestamptz,timestamptz,text)","hash":"f2c648285f598907ac85d0bcd229082c","kind":"function","owned":true},{"key":"public._series_canonical_json_v1(jsonb)","hash":"9d5d5b0d65f8279102eee20650ad3b7d","kind":"function","owned":false},{"key":"public._series_canonical_jsonb_v1(jsonb)","hash":"076de7c0de3a3a5a5beb7772174bc215","kind":"function","owned":false},{"key":"public._series_canonical_timestamptz_v1(timestamp with time zone)","hash":"fc4a76fcd3736e2d785f62b442e9d275","kind":"function","owned":false},{"key":"public._series_count_metric_valid_v1(text,bigint)","hash":"958a8bbe54020a054b84a57b8b03e8cf","kind":"function","owned":false},{"key":"public._series_d2a_normalize_bounded_text_v1(text,integer)","hash":"5ea024e1f920aa4938e70223472440cd","kind":"function","owned":false},{"key":"public._series_d2a_normalize_evidence_manifest_v1(jsonb,timestamp with time zone)","hash":"cd38a8545e2ec4e975577b4c5f09c266","kind":"function","owned":false},{"key":"public._series_d2a_normalize_slice_manifest_v1(jsonb,integer,timestamp with time zone)","hash":"4098974aca32fd5e7081d572ba3cb455","kind":"function","owned":false},{"key":"public._series_d2a_normalize_text_set_v1(jsonb,integer)","hash":"0b6827893c14012f59e162b27aabf5b1","kind":"function","owned":false},{"key":"public._series_d2b_actual_metrics_json_v1(public.series_event_actual_revisions_v1)","hash":"890466dbe8c478476a9ced45cbc233b8","kind":"function","owned":false},{"key":"public._series_d2b_actual_truth_state_v1(uuid,text)","hash":"fe3e0dd8726846a726b4fd3c6f7aaf87","kind":"function","owned":false},{"key":"public._series_d2b_count_resolution_valid_v1(jsonb,text,bigint,text,bigint)","hash":"91a6888274400b63fa9e429013e2f59a","kind":"function","owned":false},{"key":"public._series_d2b_exact_keys_v1(jsonb,text[])","hash":"3d64e4707541d8666b808c44d97444c4","kind":"function","owned":false},{"key":"public._series_d2b_money_resolution_valid_v1(jsonb,text,numeric,text,smallint,text,numeric,text,smallint)","hash":"da981884c2762056fd6b0064e65cff10","kind":"function","owned":false},{"key":"public._series_d2b_reject_metadata_mutation_v1()","hash":"7745b4fbff333ad15c00619c238ccaf7","kind":"function","owned":false},{"key":"public._series_d2b_resolution_fields_valid_v1(jsonb,public.series_event_actual_revisions_v1,public.series_event_actual_revisions_v1)","hash":"36df558e82bccd3cefcea2ea4c408983","kind":"function","owned":false},{"key":"public._series_d2b_safe_actual_json_v1(public.series_event_actual_revisions_v1)","hash":"0978fdea53bb4ad3f264dec76337cbb6","kind":"function","owned":false},{"key":"public._series_decision_packet_content_hash_v1(public.series_decision_packets_v1)","hash":"9ee1d88717d5a5476d915db0ff2cfae7","kind":"function","owned":false},{"key":"public._series_decision_packet_content_payload_v1(public.series_decision_packets_v1)","hash":"aa6faac72ab600c5266eca01e0f592bf","kind":"function","owned":false},{"key":"public._series_decision_packet_request_payload_v1(public.series_decision_packets_v1)","hash":"fbc9653da2bf8aa4b1746ba9915b49c4","kind":"function","owned":false},{"key":"public._series_event_actual_content_payload_v1(public.series_event_actual_revisions_v1)","hash":"f2f13118fa2c6fff5e515a7e284de0cc","kind":"function","owned":false},{"key":"public._series_event_actual_request_payload_v1(public.series_event_actual_revisions_v1)","hash":"21ccac580b574461a8c4a5a2ad6eadbd","kind":"function","owned":false},{"key":"public._series_guard_decision_packet_mutation_v1()","hash":"1021d4d560e266718b0abf17501d309f","kind":"function","owned":false},{"key":"public._series_jsonb_has_forbidden_packet_key_v1(jsonb)","hash":"61aadb1c888fd43550ccd638489a80c0","kind":"function","owned":false},{"key":"public._series_jsonb_is_string_array_v1(jsonb)","hash":"cc1b75d9470fba0b31ffe1c1add0ce0a","kind":"function","owned":false},{"key":"public._series_money_metric_valid_v1(text,numeric,text,smallint)","hash":"df6b8f273e0696b88f021666b1525aea","kind":"function","owned":false},{"key":"public._series_packet_evidence_manifest_valid_v1(jsonb,timestamp with time zone)","hash":"8b508463d5ef0db549f083f901df9379","kind":"function","owned":false},{"key":"public._series_packet_normalize_information_key_v1(text)","hash":"f1dcb3d709fd3ce8e94876c54d1d131a","kind":"function","owned":false},{"key":"public._series_packet_reference_text_valid_v1(jsonb,integer)","hash":"6c3ed1e75c353708c6a6adc3269d8723","kind":"function","owned":false},{"key":"public._series_packet_research_artifact_reference_valid_v1(jsonb,text)","hash":"eb67f7f894dafd77f9002acd832c7519","kind":"function","owned":false},{"key":"public._series_packet_slice_manifest_valid_v1(jsonb,integer,timestamp with time zone)","hash":"580ff3a72aca5deba0e063bf4380f336","kind":"function","owned":false},{"key":"public._series_packet_source_cutoff_valid_v1(jsonb,timestamp with time zone)","hash":"c1b36a897b3ff31b3160426cffc5c3b9","kind":"function","owned":false},{"key":"public._series_reject_actual_revision_mutation_v1()","hash":"67f5959166a9cf055ce2947a1b6c4a38","kind":"function","owned":false},{"key":"public._series_sha256_jsonb_v1(jsonb)","hash":"6a94696a6806f519615c48259de1c55e","kind":"function","owned":false},{"key":"public._series_v_evidence_manifest_valid_v1(jsonb)","hash":"7ed9a7bd2b4fa54328320deafa4bfbb3","kind":"function","owned":false},{"key":"public._series_v_guard_candidate_history_v1()","hash":"1ad6c6808bb3e10c16e026db1f17e12c","kind":"function","owned":false},{"key":"public.get_series_forecast_baseline_v1(uuid,uuid)","hash":"d14a2f6dae5ed9d5fc1ee67861501438","kind":"function","owned":true},{"key":"public.is_club_owner(uuid,uuid)","hash":"08acc47eab3b7b9c043d168462b62d0e","kind":"function","owned":false},{"key":"public.resolve_series_forecast_issue_v1(uuid,uuid,jsonb,jsonb,text)","hash":"248f43eba61274ddeebebabb5e35e344","kind":"function","owned":true},{"key":"public.series_event_in_club(uuid,uuid)","hash":"2f0b64e1d929bc20c4e665f7c575fa62","kind":"function","owned":false},{"key":"auth","hash":"1062633f71adcf2e4d1ebb3afe44c4c4","kind":"schema","owned":false},{"key":"extensions","hash":"f8880dcec1e558bc7622f689015def20","kind":"schema","owned":false},{"key":"floor_private","hash":"f8880dcec1e558bc7622f689015def20","kind":"schema","owned":false},{"key":"public","hash":"35d1983c395a3d23f8e27edcd73cc7f7","kind":"schema","owned":false},{"key":"floor_private.series_forecast_baselines_v1","hash":"f6692e4a4f3ce8e8264bda454a45da16","kind":"table","owned":true},{"key":"floor_private.series_forecast_issue_intents_v1","hash":"73ec20adb97364797883bb190ce96207","kind":"table","owned":true},{"key":"public.series_forecast_snapshots","hash":"283fead77be5ef30fb512d6cf168608e","kind":"table","owned":false},{"key":"series_registered_forecast_immutable_v1","hash":"629c4d8a140bfe268f272aebe7eef9cc","kind":"trigger","owned":true}]'::jsonb;actual jsonb:='[]'::jsonb;item jsonb;found_hash text;installed integer;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'series389_requires_postgres_executor'; END IF;
 PERFORM pg_catalog.set_config('search_path','',true);
 FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
  found_hash:=CASE item->>'kind'
   WHEN 'function' THEN (SELECT pg_catalog.md5(pg_catalog.jsonb_build_object('definition',replace(pg_catalog.pg_get_functiondef(p.oid),chr(13),''),'owner',pg_catalog.pg_get_userbyid(p.proowner),'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner)))a),'leakproof',p.proleakproof,'support',p.prosupport::text)::text) FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure((item->>'key')))
   WHEN 'schema' THEN (SELECT pg_catalog.md5(jsonb_build_object('owner',pg_catalog.pg_get_userbyid(n.nspowner),'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner)))a))::text)FROM pg_catalog.pg_namespace n WHERE n.nspname=(item->>'key'))
   WHEN 'trigger' THEN (SELECT pg_catalog.md5(jsonb_build_object('definition',pg_catalog.pg_get_triggerdef(t.oid,true),'enabled',t.tgenabled)::text)FROM pg_catalog.pg_trigger t WHERE t.tgrelid=pg_catalog.to_regclass('public.series_forecast_snapshots')AND t.tgname=(item->>'key'))
   WHEN 'table' THEN (SELECT pg_catalog.md5(jsonb_build_object(
'owner',pg_catalog.pg_get_userbyid(c.relowner),'kind',c.relkind,'persistence',c.relpersistence,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,'replica',c.relreplident,'acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner)))a),
'columns',(SELECT jsonb_agg(jsonb_build_array(a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,a.attcollation::regcollation::text,pg_catalog.pg_get_expr(ad.adbin,ad.adrelid),(SELECT coalesce(jsonb_agg(jsonb_build_array(CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,pg_catalog.pg_get_userbyid(a.grantor),a.privilege_type,a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_catalog.aclexplode(coalesce(a.attacl,pg_catalog.acldefault('c',c.relowner)))a))ORDER BY a.attnum)FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
'constraints',(SELECT jsonb_agg(jsonb_build_array(k.conname,k.contype,k.convalidated,pg_catalog.pg_get_constraintdef(k.oid,true))ORDER BY k.conname)FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
'indexes',(SELECT jsonb_agg(jsonb_build_array(pg_catalog.pg_get_indexdef(ix.indexrelid),ix.indisvalid,ix.indisready,ix.indislive)ORDER BY pg_catalog.pg_get_indexdef(ix.indexrelid))FROM pg_catalog.pg_index ix WHERE ix.indrelid=c.oid),
'policies',(SELECT jsonb_agg(jsonb_build_array(p.polname,p.polcmd,p.polpermissive,(SELECT jsonb_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r)END ORDER BY r)FROM unnest(p.polroles)r),pg_catalog.pg_get_expr(p.polqual,p.polrelid),pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid))ORDER BY p.polname)FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid),
'triggers',(SELECT jsonb_agg(jsonb_build_array(t.tgname,pg_catalog.pg_get_triggerdef(t.oid,true),t.tgenabled)ORDER BY t.tgname)FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND ((item->>'owned')::boolean OR t.tgname<>'series_registered_forecast_immutable_v1'))
)::text)FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass((item->>'key')))
  END;
  actual:=actual||jsonb_build_array(item||jsonb_build_object('hash',found_hash));
 END LOOP;
 SELECT count(*)INTO installed FROM jsonb_array_elements(actual)a WHERE (a->>'owned')::boolean AND a->>'hash' IS NOT NULL;
 IF installed<>15 THEN RAISE EXCEPTION 'series389_partial_catalog_collision'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(expected) LOOP
  SELECT a->>'hash' INTO found_hash FROM jsonb_array_elements(actual)a WHERE a->>'kind'=item->>'kind' AND a->>'key'=item->>'key';
  IF NOT false AND found_hash IS DISTINCT FROM item->>'hash' THEN
   RAISE EXCEPTION 'series389_catalog_drift: % %',item->>'kind',item->>'key';
  END IF;
 END LOOP;
END;
$catalog389post$;
-- END GENERATED CATALOG POSTCHECK

COMMIT;
