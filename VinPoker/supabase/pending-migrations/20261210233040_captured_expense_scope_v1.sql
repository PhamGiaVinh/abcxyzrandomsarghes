-- CLI scaffold20261210233040. CRITICAL pending, no production approval.
-- Exact LF capture counterpart of immutable canonical354 (SHA2564c761586...).
-- Complete original function definition below is unchanged. Original CRLF
-- parents use canonical354; these paths are exclusive. Record the actual
-- applied source/version, never fabricate a354 receipt for this successor.
-- No table data, ownership, settings or grants change. Stop writers and use
-- the guarded hold for recovery; retain all committed expense/audit facts.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
-- Pin pg_get_functiondef rendering of the public enum; the writer itself
-- retains its original354 empty search_path. Guard calls are qualified.
SET LOCAL search_path=public,pg_temp;
DO $parent$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.record_club_expense(uuid,public.expense_category,bigint,timestamptz,text,text,text,uuid,uuid,text,uuid,text)')
 AND p.proowner='postgres'::regrole AND p.prokind='f' AND p.prosecdef AND p.provolatile='v'
 AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
 AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 AND p.proconfig=ARRAY['search_path=public']::text[]
 AND pg_catalog.md5(p.prosrc)='2667e54ebd84f3bf03e00a33f577af6e')
 OR pg_catalog.md5(pg_catalog.pg_get_functiondef('public.record_club_expense(uuid,public.expense_category,bigint,timestamptz,text,text,text,uuid,uuid,text,uuid,text)'::regprocedure))<>'8d7fe94cf3b58f1165e217f890128807'
 THEN RAISE EXCEPTION 'captured_expense_scope_parent_drift';END IF;
END $parent$;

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
DECLARE
  v_uid uuid := auth.uid();
  v_key text := nullif(btrim(p_idempotency_key),'');
  v_status text := coalesce(p_payment_status,'unpaid');
  v_prior public.club_expenses%ROWTYPE;
  v_id uuid;
  v_replayed boolean := false;
  v_constraint text;
  v_reference_club uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF p_amount_vnd IS NULL OR p_amount_vnd=0 THEN
    RETURN jsonb_build_object('error','INVALID_INPUT','detail','amount_vnd must be non-zero');
  END IF;
  IF v_status NOT IN ('paid','unpaid') THEN
    RETURN jsonb_build_object('error','INVALID_INPUT','detail','payment_status');
  END IF;
  IF NOT (
    public.has_role(v_uid,'super_admin'::public.app_role)
    OR public.has_role(v_uid,'club_admin'::public.app_role)
    OR EXISTS(SELECT FROM public.clubs c WHERE c.id=p_club_id AND c.owner_id=v_uid)
    OR EXISTS(SELECT FROM public.club_cashiers c WHERE c.club_id=p_club_id AND c.user_id=v_uid)
    OR public.is_club_accountant(v_uid,p_club_id)
  ) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;

  -- Shared parent locks prevent a concurrent re-scope while this intent is
  -- validated and inserted. Foreign and missing IDs have the same error.
  IF p_tournament_id IS NOT NULL THEN
    SELECT t.club_id INTO v_reference_club
      FROM public.tournaments t WHERE t.id=p_tournament_id FOR SHARE;
    IF NOT FOUND OR v_reference_club IS DISTINCT FROM p_club_id
    THEN RAISE EXCEPTION 'expense_reference_scope_invalid' USING ERRCODE='42501'; END IF;
  END IF;
  IF p_series_id IS NOT NULL THEN
    SELECT s.club_id INTO v_reference_club FROM public.tournament_series s
      WHERE s.id=p_series_id FOR SHARE;
    IF NOT FOUND OR v_reference_club IS DISTINCT FROM p_club_id THEN
      RAISE EXCEPTION 'expense_reference_scope_invalid' USING ERRCODE='42501';
    END IF;
  END IF;
  IF p_adjusts_id IS NOT NULL THEN
    SELECT e.club_id INTO v_reference_club FROM public.club_expenses e
      WHERE e.id=p_adjusts_id FOR SHARE;
    IF NOT FOUND OR v_reference_club IS DISTINCT FROM p_club_id THEN
      RAISE EXCEPTION 'expense_reference_scope_invalid' USING ERRCODE='42501';
    END IF;
  END IF;

  IF v_key IS NOT NULL THEN
    SELECT * INTO v_prior FROM public.club_expenses
      WHERE club_id=p_club_id AND idempotency_key=v_key;
    v_replayed := FOUND;
  END IF;
  IF NOT v_replayed THEN
    BEGIN
      INSERT INTO public.club_expenses(
        club_id,category,amount_vnd,description,incurred_at,tournament_id,series_id,
        payment_status,payment_source,entered_by,attachment_url,adjusts_id,idempotency_key
      ) VALUES (
        p_club_id,p_category,p_amount_vnd,p_description,p_incurred_at,p_tournament_id,p_series_id,
        v_status,p_payment_source,v_uid,p_attachment_url,p_adjusts_id,v_key
      ) RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint=CONSTRAINT_NAME;
      IF v_key IS NULL OR v_constraint IS DISTINCT FROM 'uq_club_expenses_idem' THEN RAISE; END IF;
      SELECT * INTO v_prior FROM public.club_expenses
        WHERE club_id=p_club_id AND idempotency_key=v_key;
      IF NOT FOUND THEN RAISE; END IF;
      v_replayed := true;
    END;
  END IF;
  IF v_replayed THEN
    IF ROW(v_prior.category,v_prior.amount_vnd,v_prior.description,v_prior.incurred_at,
      v_prior.tournament_id,v_prior.series_id,v_prior.payment_status,v_prior.payment_source,
      v_prior.attachment_url,v_prior.adjusts_id)
      IS DISTINCT FROM ROW(p_category,p_amount_vnd,p_description,p_incurred_at,
      p_tournament_id,p_series_id,v_status,p_payment_source,p_attachment_url,p_adjusts_id)
    THEN RAISE EXCEPTION 'expense_idempotency_conflict' USING ERRCODE='22023'; END IF;
    v_id := v_prior.id;
  END IF;
  RETURN jsonb_build_object('status','ok','idempotent',v_replayed,'expense_id',v_id);
END;
$function$;

DO $post$ BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure('public.record_club_expense(uuid,public.expense_category,bigint,timestamptz,text,text,text,uuid,uuid,text,uuid,text)')
 AND p.proowner='postgres'::regrole AND p.prokind='f' AND p.prosecdef AND p.provolatile='v'
 AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
 AND p.proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
 AND p.proconfig=ARRAY['search_path=""']::text[]
 AND pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),''))='ec2e7cab5361e1a62998b67039c6da76')
 THEN RAISE EXCEPTION 'captured_expense_scope_postcondition_drift';END IF;
END $post$;
COMMIT;
