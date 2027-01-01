-- CRITICAL alternate for 324 with calendar 20261208102125 only.
-- Mutually exclusive with 20261221144020 and 20261222034141.
-- Record the refund reduction at cancellation. Never alter receipts, COGS or payroll.
-- After any refund history, preserve this reader and use a reviewed forward repair.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $patch$
DECLARE
 f regprocedure:='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;
 calendar regprocedure:='public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure;
 pt regprocedure:='public._staff_pt_wage_balance(uuid,boolean)'::regprocedure;
 src text:=replace(pg_get_functiondef(f),chr(13),'');
 anchor text:='  fnb_rows as (';
 leg text:=$leg$
    select w.club_id, to_char(w.recorded_at, 'YYYY-MM') as ym,
           -w.refund_due_vnd::numeric as revenue, 0::numeric as cogs
    from floor_private.fnb_line_waste_refund_v1 w
    join public.fnb_settings s on s.club_id=w.club_id and coalesce(s.fnb_in_club_net,false)
    where w.club_id=any(v_club_ids) and w.recorded_at between p_from and p_to
    union all$leg$;
BEGIN
 IF current_user<>'postgres'
 OR EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version IN ('20261221144020','20261222034141'))
 OR md5(src) IS DISTINCT FROM 'f7c5f2871a8d718d3b8756941b158ecd'
 OR (length(src)-length(replace(src,anchor,'')))<>length(anchor)
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=f AND proowner='postgres'::regrole AND prosecdef
   AND proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=calendar AND proowner='postgres'::regrole AND NOT prosecdef
   AND proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
   AND md5(replace(pg_get_functiondef(oid),chr(13),''))='e6195e0be21c7bf8a684f12f8d39ca34')
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid=pt AND proowner='postgres'::regrole
   AND proacl::text='{postgres=X/postgres}'
   AND md5(replace(pg_get_functiondef(oid),chr(13),''))='0b684b6ab86da186e09056a6669ed5c4')
 THEN RAISE EXCEPTION 'fnb_owner_324_parent_drift'; END IF;
 LOCK TABLE floor_private.fnb_line_waste_refund_v1 IN SHARE MODE;
 IF EXISTS (SELECT FROM floor_private.fnb_line_waste_refund_v1) THEN
  RAISE EXCEPTION 'fnb_refund_history_present';
 END IF;
 EXECUTE replace(src,anchor||leg,anchor);
 IF md5(replace(pg_get_functiondef(f),chr(13),'')) IS DISTINCT FROM '7cc8eaa4b63a7eff454667a189cfad97'
 THEN RAISE EXCEPTION 'fnb_owner_324_postcondition'; END IF;
END $patch$;
COMMIT;
