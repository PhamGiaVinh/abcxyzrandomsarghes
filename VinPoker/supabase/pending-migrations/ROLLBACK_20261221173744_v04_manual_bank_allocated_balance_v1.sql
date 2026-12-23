-- CRITICAL pending. Requires the 502 writer and V04 allocation reader together.
-- Quiesce writers and verify catalog, backup and approval before use.
-- Pre-activation rollback only. After any V04 commit, hold writers and repair forward.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;

DO $patch$
DECLARE
  writer regprocedure := 'floor_private.record_cashier_manual_bank_v1(jsonb)'::regprocedure;
  reader regprocedure := 'private.v04_registration_paid_v1(uuid)'::regprocedure;
  resolver regprocedure := 'public.resolve_cashier_manual_bank_intent_v1(jsonb,text)'::regprocedure;
  definition text;
  anchor constant text := $anchor$ paid:=private.v04_registration_paid_v1(reg.id);$anchor$;
  replacement constant text := $replacement$ SELECT coalesce(sum(m.applied_amount),0) INTO paid FROM public.cashier_buyin_movements m
 WHERE m.registration_id=reg.id AND m.purpose='buyin' AND m.direction='in';$replacement$;
BEGIN
  IF current_user <> 'postgres' OR (
    SELECT count(*) FROM pg_proc p
    WHERE p.oid IN (writer, reader, resolver)
      AND p.proowner = 'postgres'::regrole
      AND p.prosecdef = (p.oid <> reader)
      AND p.proacl::text = CASE WHEN p.oid = resolver
        THEN '{postgres=X/postgres,authenticated=X/postgres}' ELSE '{postgres=X/postgres}' END
      AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = CASE p.oid
        WHEN writer THEN '28353ab05316fbfea64f5df49fddc892'
        WHEN reader THEN '39848a6c5466b391af322869bebeee05'
        WHEN resolver THEN '778f59619d28faf254507a2667922206' END
  ) <> 3 THEN
    RAISE EXCEPTION 'v04_manual_bank_parent_drift';
  END IF;

  LOCK TABLE private.v04_commits_v1, private.v04_allocations_v1,
    public.cashier_buyin_movements IN SHARE MODE;
  LOCK TABLE private.v04_settings_v1, public.cashier_tour_settings IN SHARE MODE;
  IF EXISTS (SELECT FROM private.v04_settings_v1 WHERE enabled)
    OR EXISTS (SELECT FROM public.cashier_tour_settings WHERE manual_bank_receipts_enabled)
    OR EXISTS (SELECT FROM private.v04_commits_v1)
    OR EXISTS (SELECT FROM private.v04_allocations_v1)
    OR EXISTS (SELECT FROM public.cashier_buyin_movements WHERE v04_intent_id IS NOT NULL)
  THEN
    RAISE EXCEPTION 'v04_manual_bank_repair_forward_required';
  END IF;

  definition := replace(pg_get_functiondef(writer), chr(13), '');
  IF array_length(string_to_array(definition, anchor), 1) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'v04_manual_bank_anchor_drift';
  END IF;
  EXECUTE replace(definition, anchor, replacement);
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = writer AND p.prosecdef
      AND p.proowner = 'postgres'::regrole AND p.proacl::text = '{postgres=X/postgres}'
      AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = '3950f883852d4f030535371be0c42805'
  ) THEN
    RAISE EXCEPTION 'v04_manual_bank_result_drift';
  END IF;
END $patch$;
COMMIT;
