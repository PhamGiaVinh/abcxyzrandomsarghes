-- Run immediately after the pending manual-bank paid guards on an isolated copy.
BEGIN READ ONLY;
DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='private.v04_registration_paid_v1(uuid)'::regprocedure
      AND proowner='postgres'::regrole AND NOT prosecdef AND proacl::text='{postgres=X/postgres}'
      AND md5(pg_get_functiondef(oid))='39848a6c5466b391af322869bebeee05'
  ) THEN RAISE EXCEPTION 'v04_paid_helper_drift'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='public.cashier_paid_registration_guard_v1()'::regprocedure
      AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
      AND md5(pg_get_functiondef(oid))='06b6d38fa1a9255952faca457a20d716'
  ) THEN RAISE EXCEPTION 'v04_paid_postcheck public.cashier_paid_registration_guard_v1()'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'::regprocedure
      AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
      AND md5(pg_get_functiondef(oid))='695b0615d711c7975ff4e18c94904de5'
  ) THEN RAISE EXCEPTION 'v04_paid_postcheck public.cashier_record_cash_buyin_v1(uuid,bigint,uuid)'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='public.cashier_retry_paid_seating_v1(boolean,integer)'::regprocedure
      AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres,service_role=X/postgres}'
      AND md5(pg_get_functiondef(oid))='6a42d18ec451c90655e6e67acec47424'
  ) THEN RAISE EXCEPTION 'v04_paid_postcheck public.cashier_retry_paid_seating_v1(boolean,integer)'; END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc WHERE oid='public.cashier_try_seat_paid_v1(uuid,uuid)'::regprocedure
      AND proowner='postgres'::regrole AND prosecdef AND proacl::text='{postgres=X/postgres}'
      AND md5(pg_get_functiondef(oid))='4ecf0a8c285884f3e6e459f258f17768'
  ) THEN RAISE EXCEPTION 'v04_paid_postcheck public.cashier_try_seat_paid_v1(uuid,uuid)'; END IF;
  IF EXISTS (
    SELECT FROM public.tournament_registrations r
    LEFT JOIN public.cashier_buyin_movements m ON m.registration_id=r.id
      AND m.purpose='buyin' AND m.direction='in'
    GROUP BY r.id
    HAVING private.v04_registration_paid_v1(r.id) IS DISTINCT FROM coalesce(sum(m.applied_amount),0)
  ) THEN RAISE EXCEPTION 'v04_legacy_total_changed'; END IF;
END $verify$;
ROLLBACK;
