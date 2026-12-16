-- CRITICAL pending. Combined finance + V04 allocator only. Quiesce writers first.
-- Preserve legacy receipts, including historical flags. No movement or payment writes.
-- After the first allocation, hold the affected UI and repair forward.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $worklist$
DECLARE
  target constant regprocedure := 'public.cashier_tour_worklist_v1(uuid,uuid,text,text,integer,integer)'::regprocedure;
  definition text;
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT FROM pg_proc WHERE oid = target AND prosecdef AND proowner = 'postgres'::regrole
      AND proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
  ) THEN RAISE EXCEPTION 'worklist_authority_drift'; END IF;
  IF md5(replace(pg_get_functiondef('private.v04_registration_paid_v1(uuid)'::regprocedure),chr(13),''))
     IS DISTINCT FROM '39848a6c5466b391af322869bebeee05' THEN
    RAISE EXCEPTION 'worklist_paid_helper_drift';
  END IF;
  LOCK TABLE private.v04_commits_v1, private.v04_allocations_v1 IN SHARE MODE;
  IF EXISTS (SELECT FROM private.v04_commits_v1) OR EXISTS (SELECT FROM private.v04_allocations_v1) THEN
    RAISE EXCEPTION 'allocated_payments_require_forward_repair';
  END IF;
  definition := replace(pg_get_functiondef(target),chr(13),'');
  IF md5(definition) IS DISTINCT FROM 'c03f876fcb955dcb17378e6ca547a603' THEN
    RAISE EXCEPTION 'worklist_parent_drift';
  END IF;
  EXECUTE replace(definition, $before$LEFT JOIN LATERAL (SELECT CASE WHEN EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id)
        OR EXISTS(SELECT 1 FROM public.cashier_buyin_movements bm WHERE bm.registration_id=r.id
          AND bm.purpose='buyin' AND bm.direction='in')
        THEN private.v04_registration_paid_v1(r.id) ELSE NULL END AS received) pay ON true$before$,
    $after$LEFT JOIN LATERAL (SELECT sum(bm.applied_amount) AS received
      FROM public.cashier_buyin_movements bm WHERE bm.registration_id=r.id
        AND bm.purpose='buyin' AND bm.direction='in') pay ON true$after$);
  IF md5(replace(pg_get_functiondef(target),chr(13),'')) IS DISTINCT FROM '52958d2950d084bbe5ec2bccb1744b47' THEN
    RAISE EXCEPTION 'worklist_postimage_drift';
  END IF;
END $worklist$;
COMMIT;
