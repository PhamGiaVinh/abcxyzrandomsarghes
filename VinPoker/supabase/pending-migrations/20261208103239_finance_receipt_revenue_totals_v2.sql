-- CLI-generated pending candidate. Preserve all immutable receipts and V1 authority.
-- Current canonical304 consumer expects channel fields absent in its audited live
-- source. Use the source's authoritative aggregate rake, retaining any known
-- channels and explicitly reporting the remainder as unclassified.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $patch$
DECLARE p pg_catalog.pg_proc%ROWTYPE;definition text;anchor text;
BEGIN
 SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.get_club_finance_summary(timestamptz,timestamptz,uuid)');
 IF current_user<>'postgres' OR p.oid IS NULL
 OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),'')) IS DISTINCT FROM '2836fc44cbc74dcdbd47bffeaca387bd'
 OR pg_catalog.pg_get_userbyid(p.proowner)<>'postgres' OR NOT p.prosecdef OR p.provolatile<>'s'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public']::text[]
 OR p.proacl::text IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef('floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure),pg_catalog.chr(13),'')) IS DISTINCT FROM 'f84daa2b38db0006c8ab3305229bce17'
 OR pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef('public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure),pg_catalog.chr(13),'')) IS DISTINCT FROM 'e6195e0be21c7bf8a684f12f8d39ca34'
 OR EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261208103239')
 THEN RAISE EXCEPTION 'finance_receipt_totals_parent_drift';END IF;
 definition:=pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),'');
 anchor:='cfg_online + cfg_offline + cfg_reentry';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>4 THEN RAISE EXCEPTION 'finance_receipt_totals_anchor_drift';END IF;
 definition:=replace(definition,anchor,'actual_sum');
 anchor:='''rakeOnline'',0,''rakeOffline'',0,''rakeReentry'',0,''serviceFee''';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'finance_receipt_totals_anchor_drift';END IF;
 definition:=replace(definition,anchor,'''rakeOnline'',0,''rakeOffline'',0,''rakeReentry'',0,''rakeUnclassified'',0,''serviceFee''');
 anchor:='(select coalesce(sum(cfg_reentry),0) from rake_cfg),';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'finance_receipt_totals_anchor_drift';END IF;
 definition:=replace(definition,anchor,anchor||E'\n      ''rakeUnclassified'',(select coalesce(sum(actual_sum-coalesce(cfg_online,0)-coalesce(cfg_offline,0)-coalesce(cfg_reentry,0)),0) from rake_cfg),');
 anchor:=E'  with\n  acc_clubs as (';
 IF(length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'finance_receipt_totals_anchor_drift';END IF;
 definition:=replace(definition,anchor,$validation$
  -- Missing channels are unknown; invalid source money is never silently zero.
  if exists(select 1 from jsonb_array_elements(v_tour_receipts) receipt
    join public.tournaments t on t.id=(receipt->>'tournamentId')::uuid
    where t.start_time between p_from and p_to and (
      jsonb_typeof(receipt->'rake') is distinct from 'number'
      or jsonb_typeof(receipt->'serviceFee') is distinct from 'number'
      or (receipt->>'rake')::numeric<0 or (receipt->>'serviceFee')::numeric<0
      or exists(select 1 from unnest(ARRAY['rakeOnline','rakeOffline','rakeReentry'])k
        where receipt?k and(jsonb_typeof(receipt->k)is distinct from 'number' or(receipt->>k)::numeric<0))
      or coalesce((receipt->>'rakeOnline')::numeric,0)+coalesce((receipt->>'rakeOffline')::numeric,0)
        +coalesce((receipt->>'rakeReentry')::numeric,0)>(receipt->>'rake')::numeric)) then
    raise exception 'finance_report_receipt_classification_invalid' using errcode='22023';
  end if;
$validation$||anchor);
 EXECUTE definition;
END $patch$;
COMMIT;
