-- CRITICAL controlled hold for the exact354-equivalent expense writer.
-- Blocks new direct and nested calls without undoing any expense/receipt.
-- Re-enable only through a reviewed forward restoration of the safe body.
-- Refuses later canonical418/420 and any unknown metadata.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
-- Pin pg_get_functiondef rendering of the public enum; the writer itself
-- retains its original354 empty search_path. Guard calls are qualified.
SET LOCAL search_path=public,pg_temp;
DO $hold$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.record_club_expense(uuid,public.expense_category,bigint,timestamptz,text,text,text,uuid,uuid,text,uuid,text)')
 AND p.proowner='postgres'::regrole AND p.prokind='f' AND p.prosecdef AND p.provolatile='v'
 AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
 AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 AND p.proconfig=ARRAY['search_path=""']::text[]
 AND pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),''))='ec2e7cab5361e1a62998b67039c6da76')
 THEN RAISE EXCEPTION 'captured_expense_scope_hold_drift';END IF;
END $hold$;
CREATE OR REPLACE FUNCTION public.record_club_expense(
  p_club_id uuid, p_category public.expense_category, p_amount_vnd bigint,
  p_incurred_at timestamptz, p_description text DEFAULT NULL,
  p_payment_status text DEFAULT 'unpaid', p_payment_source text DEFAULT NULL,
  p_tournament_id uuid DEFAULT NULL, p_series_id uuid DEFAULT NULL,
  p_attachment_url text DEFAULT NULL, p_adjusts_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
 RAISE EXCEPTION 'expense_recording_held' USING ERRCODE='55000';
END;
$function$;
COMMIT;
