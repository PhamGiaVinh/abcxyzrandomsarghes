-- CRITICAL pending, legacy history present. Select exactly one paid-guard variant.
-- Alternative to 20261208022000 and 20261229124500 on the manual receipt + notice parent.
-- Quiesce writers and retry jobs. Require approved funding and allocation parents.
-- Recovery is supported only before dependent readers, enablement or first use.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;

DO $preflight$
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'v04_paid_actor'; END IF;
  LOCK TABLE private.v04_settings_v1, private.v04_intents_v1, private.v04_allocations_v1,
    private.v04_commits_v1, public.tournament_registrations, public.cashier_buyin_movements
    IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM private.v04_settings_v1 WHERE enabled)
    OR EXISTS (SELECT FROM private.v04_intents_v1)
    OR EXISTS (SELECT FROM private.v04_allocations_v1)
    OR EXISTS (SELECT FROM private.v04_commits_v1)
    OR EXISTS (SELECT FROM public.tournament_registrations
               WHERE price_snapshot->>'funding_protocol'='v04_allocations_v1')
    OR EXISTS (SELECT FROM public.cashier_buyin_movements
               WHERE v04_intent_id IS NOT NULL OR purpose='buyin_deposit_v2')
  THEN RAISE EXCEPTION 'v04_paid_already_used'; END IF;
  -- The legacy sum must belong to one registration in the same club and tournament.
  IF EXISTS (
    SELECT FROM public.cashier_buyin_movements m
    LEFT JOIN public.tournament_registrations r ON r.id=m.registration_id
    WHERE m.purpose='buyin' AND m.direction='in'
    GROUP BY m.registration_id, r.id, r.total_pay, r.club_id, r.tournament_id
    HAVING r.id IS NULL OR r.total_pay IS NULL
      OR bool_or(m.club_id IS DISTINCT FROM r.club_id OR m.tournament_id IS DISTINCT FROM r.tournament_id
        OR m.applied_amount IS NULL OR m.applied_amount<0 OR m.applied_amount>m.amount)
      OR sum(m.applied_amount)>r.total_pay
  ) THEN RAISE EXCEPTION 'v04_legacy_payment_mismatch'; END IF;
  IF to_regprocedure('private.v04_registration_paid_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'v04_paid_already_installed'; END IF;
END $preflight$;

CREATE FUNCTION private.v04_registration_paid_v1(p_registration_id uuid) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE legacy bigint;allocated bigint;expected bigint;
BEGIN
 SELECT coalesce(sum(m.applied_amount),0) INTO legacy FROM public.cashier_buyin_movements m
 WHERE m.registration_id=p_registration_id AND m.purpose='buyin' AND m.direction='in';
 SELECT c.total_pay INTO expected FROM private.v04_commits_v1 c WHERE c.registration_id=p_registration_id;
 IF NOT FOUND THEN RETURN legacy;END IF;
 SELECT coalesce(sum(a.amount),0) INTO allocated FROM private.v04_allocations_v1 a
 JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE c.registration_id=p_registration_id;
 IF legacy<>0 OR allocated IS DISTINCT FROM expected THEN
 RAISE EXCEPTION 'v04_mixed_or_incomplete_payment_history' USING ERRCODE='23514';END IF;
 RETURN allocated;
END $$;
REVOKE ALL ON FUNCTION private.v04_registration_paid_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $patch$
DECLARE
  target regprocedure;
  body text;
  permissions text;
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='private.v04_registration_paid_v1(uuid)'::regprocedure
      AND proowner='postgres'::regrole AND NOT prosecdef AND proacl::text='{postgres=X/postgres}'
      AND md5(pg_get_functiondef(oid))='39848a6c5466b391af322869bebeee05'
  ) THEN RAISE EXCEPTION 'v04_paid_helper_drift'; END IF;

  target := 'public.cashier_paid_registration_guard_v1()'::regprocedure;
  SELECT pg_get_functiondef(oid), proacl::text INTO STRICT body, permissions
    FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole AND prosecdef;
  IF md5(body)<>'8d3e54ad9e74157ca30557c7754d1979' OR permissions IS DISTINCT FROM '{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
  THEN RAISE EXCEPTION 'v04_paid_parent_drift %',target; END IF;
  body := replace(body,
$old$  SELECT coalesce(sum(m.applied_amount),0) INTO v_paid
    FROM public.cashier_buyin_movements m WHERE m.registration_id=OLD.id
      AND m.purpose='buyin' AND m.direction='in';$old$,
$new$  v_paid := private.v04_registration_paid_v1(OLD.id);$new$);
  IF md5(body)<>'06b6d38fa1a9255952faca457a20d716' THEN RAISE EXCEPTION 'v04_paid_patch_drift %',target; END IF;
  EXECUTE body;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole
    AND prosecdef AND proacl::text=permissions AND pg_get_functiondef(oid)=body)
  THEN RAISE EXCEPTION 'v04_paid_result_drift %',target; END IF;

  target := 'public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure;
  SELECT pg_get_functiondef(oid), proacl::text INTO STRICT body, permissions
    FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole AND prosecdef;
  IF md5(body)<>'8b046658652f7b578f15817a6914a480' OR permissions IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres}'
  THEN RAISE EXCEPTION 'v04_paid_parent_drift %',target; END IF;
  body := replace(body,
$old$  SELECT coalesce(sum(applied_amount),0) INTO v_paid FROM public.cashier_buyin_movements
    WHERE registration_id=v_reg.id AND purpose='buyin' AND direction='in';$old$,
$new$  -- Authority may change while waiting for the tournament or shared till row.
  IF NOT public.is_club_cashier(v_actor,v_reg.club_id) THEN
    RETURN jsonb_build_object('ok',false,'error','actor_not_allowed'); END IF;
  v_paid := private.v04_registration_paid_v1(v_reg.id);$new$);
  IF md5(body)<>'695b0615d711c7975ff4e18c94904de5' THEN RAISE EXCEPTION 'v04_paid_patch_drift %',target; END IF;
  EXECUTE body;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole
    AND prosecdef AND proacl::text=permissions AND pg_get_functiondef(oid)=body)
  THEN RAISE EXCEPTION 'v04_paid_result_drift %',target; END IF;

  target := 'public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure;
  SELECT pg_get_functiondef(oid), proacl::text INTO STRICT body, permissions
    FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole AND prosecdef;
  IF md5(body)<>'ea18aaadc063ebfd9fc9715de35f281f' OR permissions IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}'
  THEN RAISE EXCEPTION 'v04_paid_parent_drift %',target; END IF;
  body := replace(body,
$old$      AND EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
        WHERE m.registration_id=r.id AND m.purpose='buyin')
      AND (SELECT coalesce(sum(m.applied_amount),0) FROM public.cashier_buyin_movements m
        WHERE m.registration_id=r.id AND m.purpose='buyin' AND m.direction='in')>=r.total_pay$old$,
$new$      AND (EXISTS(SELECT 1 FROM public.cashier_buyin_movements m
        WHERE m.registration_id=r.id AND m.purpose='buyin')
        OR EXISTS(SELECT 1 FROM private.v04_commits_v1 c WHERE c.registration_id=r.id))
      AND private.v04_registration_paid_v1(r.id)>=r.total_pay$new$);
  body := replace(body,
$old$          WHERE cm.registration_id=r.id AND cm.purpose='buyin' AND cm.direction='in'$old$,
$new$          WHERE ((cm.registration_id=r.id AND cm.purpose='buyin') OR (cm.purpose='buyin_deposit_v2' AND cm.method='cash' AND cm.club_id=r.club_id AND EXISTS(SELECT 1 FROM private.v04_allocations_v1 a JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE a.movement_id=cm.id AND cm.v04_intent_id=a.intent_id AND c.registration_id=r.id))) AND cm.direction='in'$new$);
  body := replace(body,
$old$      WHERE cm.registration_id=v_row.id AND cm.purpose='buyin' AND cm.direction='in'$old$,
$new$      WHERE ((cm.registration_id=v_row.id AND cm.purpose='buyin') OR (cm.purpose='buyin_deposit_v2' AND cm.method='cash' AND cm.club_id=v_row.club_id AND EXISTS(SELECT 1 FROM private.v04_allocations_v1 a JOIN private.v04_commits_v1 c ON c.intent_id=a.intent_id WHERE a.movement_id=cm.id AND cm.v04_intent_id=a.intent_id AND c.registration_id=v_row.id))) AND cm.direction='in'$new$);
  IF md5(body)<>'6a42d18ec451c90655e6e67acec47424' THEN RAISE EXCEPTION 'v04_paid_patch_drift %',target; END IF;
  EXECUTE body;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole
    AND prosecdef AND proacl::text=permissions AND pg_get_functiondef(oid)=body)
  THEN RAISE EXCEPTION 'v04_paid_result_drift %',target; END IF;

  target := 'public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure;
  SELECT pg_get_functiondef(oid), proacl::text INTO STRICT body, permissions
    FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole AND prosecdef;
  IF md5(body)<>'c317ad63daac351d4a54de10b5da23f6' OR permissions IS DISTINCT FROM '{postgres=X/postgres}'
  THEN RAISE EXCEPTION 'v04_paid_parent_drift %',target; END IF;
  body := replace(body,
$old$  SELECT COALESCE(sum(applied_amount),0) INTO v_paid FROM public.cashier_buyin_movements
    WHERE registration_id = v_reg.id AND purpose = 'buyin' AND direction = 'in';$old$,
$new$  v_paid := private.v04_registration_paid_v1(v_reg.id);$new$);
  IF md5(body)<>'4ecf0a8c285884f3e6e459f258f17768' THEN RAISE EXCEPTION 'v04_paid_patch_drift %',target; END IF;
  EXECUTE body;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=target AND proowner='postgres'::regrole
    AND prosecdef AND proacl::text=permissions AND pg_get_functiondef(oid)=body)
  THEN RAISE EXCEPTION 'v04_paid_result_drift %',target; END IF;
END $patch$;
COMMIT;
