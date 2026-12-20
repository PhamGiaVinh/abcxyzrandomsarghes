-- Requires migration 232. Preserve existing function identity, owner and grants.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM pg_catalog.pg_proc
   WHERE oid='public.get_public_tournament_registration_summary_v1(uuid)'::regprocedure
     AND prosecdef AND provolatile='s' AND md5(replace(prosrc,chr(13),''))='62adafff953b61d42a6e4ebed8072150'
 ) THEN RAISE EXCEPTION 'v04_public_summary_catalog_drift'; END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.get_public_tournament_registration_summary_v1(p_tournament_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $function$
DECLARE registered_count bigint;
BEGIN
 IF p_tournament_id IS NULL THEN RETURN jsonb_build_object('ok',false,'error','invalid_request');END IF;
 PERFORM 1 FROM public.tournaments t WHERE t.id=p_tournament_id AND t.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'error','tournament_not_found');END IF;
 -- Server-confirmed registrations include legacy and ticket entries.
 -- A fully settled registration can still be pending until Floor opens a seat.
 -- current_players is a manual attendance counter, not proof of settlement.
 SELECT count(*) INTO registered_count FROM public.tournament_registrations r
 WHERE r.tournament_id=p_tournament_id AND (r.status='confirmed'
   OR (r.status='pending' AND r.cashier_paid_at IS NOT NULL));
 RETURN jsonb_build_object('ok',true,'tournament_id',p_tournament_id,
  'registration_count',registered_count,
  'source','canonical_registration_v1');
END;
$function$;
COMMIT;
