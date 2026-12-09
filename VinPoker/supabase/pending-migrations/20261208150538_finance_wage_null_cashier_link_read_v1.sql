-- CLI scaffold20261208150538. Unpromoted CRITICAL read-only compatibility after canonical374 + finance354.
-- No source writes, recapture, capture-policy or permission changes. Preserve modern captures.
-- Controlled apply excludes concurrent function/permission DDL and payroll/report capture work.
BEGIN;SET LOCAL search_path=public,pg_temp;
SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='30s';
LOCK TABLE public.dealer_pt_wage_payments,floor_private.wage_allocation_snapshots_v1 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $schema$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.dealer_pt_wage_payments'::regclass AND attname='cashier_shift_id' AND atttypid='uuid'::regtype AND NOT attnotnull AND NOT attisdropped)THEN RAISE EXCEPTION 'finance_wage_null_link_schema_drift';END IF;
END $schema$;
DO $parent$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C") INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.finance_get_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint)'),to_regprocedure('floor_private.wage_allocation_candidate_v1(uuid,timestamptz,timestamptz)'),to_regprocedure('public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"finance_capture_wage_allocation_v1(uuid,timestamp with time zone,timestamp with time zone,bigint,uuid)","source_md5":"5c55dd15fced10a7156f848247f12a8b","volatility":"v","security_definer":true},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"finance_get_wage_allocation_v1(uuid,timestamp with time zone,timestamp with time zone,bigint)","source_md5":"381b62571fb25ead06736c7b593b71d3","volatility":"s","security_definer":true},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"floor_private.wage_allocation_candidate_v1(uuid,timestamp with time zone,timestamp with time zone)","source_md5":"7b64a8b2724ecec3aca2401669031e3a","volatility":"s","security_definer":false}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_wage_null_link_parent_catalog_drift';END IF;
END $parent$;
CREATE OR REPLACE FUNCTION public.finance_get_wage_allocation_v1(p_club_id uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_revision bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
DECLARE actor uuid:=auth.uid();saved floor_private.wage_allocation_snapshots_v1%ROWTYPE;current_hash text;candidate jsonb;compatible jsonb;
BEGIN
 IF actor IS NULL OR NOT(EXISTS(SELECT 1 FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=actor)
  OR EXISTS(SELECT 1 FROM public.club_accountants c WHERE c.club_id=p_club_id AND c.user_id=actor))THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_FORBIDDEN' USING ERRCODE='42501';END IF;
 IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to) OR p_to<p_from OR p_from>statement_timestamp()
  OR p_to-p_from>interval '366 days' OR p_revision<1 THEN
  RAISE EXCEPTION 'WAGE_ALLOCATION_INVALID_PERIOD' USING ERRCODE='22023';END IF;
 SELECT * INTO saved FROM floor_private.wage_allocation_snapshots_v1 WHERE club_id=p_club_id
  AND period_from=p_from AND period_to=p_to AND(p_revision IS NULL OR revision=p_revision)ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT floor_private.wage_allocation_candidate_v1(p_club_id,p_from,p_to) INTO candidate;
 current_hash:=md5(candidate::text);
 IF current_hash<>saved.source_revision THEN
  -- finance354 added a nullable link after wage374 snapshots were captured.
  -- Compare that historical encoding only; modern captures stay byte-identical.
  -- Never omit a non-NULL link, another column, or another source/split field.
  SELECT jsonb_set(candidate,'{sources}',coalesce(jsonb_agg(
   CASE WHEN p.id IS NOT NULL AND p.cashier_shift_id IS NULL THEN
    jsonb_set(x.value,'{source,financial_hash}',to_jsonb(md5((to_jsonb(p)-'cashier_shift_id')::text)))
   ELSE x.value END ORDER BY x.ordinality),'[]'::jsonb)) INTO compatible
  FROM jsonb_array_elements(candidate->'sources') WITH ORDINALITY x(value,ordinality)
  LEFT JOIN public.dealer_pt_wage_payments p
   ON x.value#>>'{source,kind}'='dealer_pt_payment'
    AND p.id=(x.value#>>'{source,id}')::uuid AND p.club_id=p_club_id;
  IF md5(compatible::text)=saved.source_revision THEN current_hash:=saved.source_revision;END IF;
 END IF;
 RETURN(saved.snapshot-'sources')||jsonb_build_object('revision',saved.revision,'source_revision',saved.source_revision,
  'captured_at',saved.created_at,'source_current',current_hash=saved.source_revision);
END $function$;

DO $postimage$ DECLARE actual jsonb;BEGIN
 SELECT jsonb_agg(jsonb_build_object('identity',p.oid::regprocedure::text,'source_md5',md5(p.prosrc),'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'volatility',p.provolatile,'kind',p.prokind,'config',p.proconfig,'acl',(SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)ORDER BY a.grantee,a.grantor,a.privilege_type,a.is_grantable)FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a))ORDER BY p.oid::regprocedure::text COLLATE "C") INTO actual FROM pg_proc p WHERE p.oid IN(to_regprocedure('public.finance_get_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint)'),to_regprocedure('floor_private.wage_allocation_candidate_v1(uuid,timestamptz,timestamptz)'),to_regprocedure('public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid)'));
 IF actual IS DISTINCT FROM $expected$[{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"finance_capture_wage_allocation_v1(uuid,timestamp with time zone,timestamp with time zone,bigint,uuid)","source_md5":"5c55dd15fced10a7156f848247f12a8b","volatility":"v","security_definer":true},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"},{"grantee":"authenticated","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"finance_get_wage_allocation_v1(uuid,timestamp with time zone,timestamp with time zone,bigint)","source_md5":"75953d4a4f46e65b6008f3a244330f4b","volatility":"s","security_definer":true},{"acl":[{"grantee":"postgres","grantor":"postgres","grantable":false,"privilege":"EXECUTE"}],"kind":"f","owner":"postgres","config":["search_path=\"\"","TimeZone=UTC"],"identity":"floor_private.wage_allocation_candidate_v1(uuid,timestamp with time zone,timestamp with time zone)","source_md5":"7b64a8b2724ecec3aca2401669031e3a","volatility":"s","security_definer":false}]$expected$::jsonb THEN RAISE EXCEPTION 'finance_wage_null_link_postimage_catalog_drift';END IF;
END $postimage$;
COMMIT;
