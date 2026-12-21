-- Apply after calendar and receipt migrations. Record the reduction once at cancellation.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE
 f regprocedure:='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;
 src text:=replace(pg_get_functiondef(f),chr(13),'');
 anchor text:='  fnb_rows as (';
BEGIN
 PERFORM 'floor_private.fnb_line_waste_refund_v1'::regclass;
 PERFORM 'public.get_club_finance_summary_v2(date,date,uuid)'::regprocedure;
 IF md5(src) NOT IN ('2836fc44cbc74dcdbd47bffeaca387bd','77302bb0372b06ffb52067178e8e7e8d')
 OR (length(src)-length(replace(src,anchor,'')))<>length(anchor)
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=f AND proowner='postgres'::regrole AND prosecdef
   AND proacl::text='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 THEN RAISE EXCEPTION 'fnb_owner_finance_parent_drift'; END IF;
 EXECUTE replace(src,anchor,anchor||$leg$
    select w.club_id, to_char(w.recorded_at, 'YYYY-MM') as ym,
           -w.refund_due_vnd::numeric as revenue, 0::numeric as cogs
    from floor_private.fnb_line_waste_refund_v1 w
    join public.fnb_settings s on s.club_id=w.club_id and coalesce(s.fnb_in_club_net,false)
    where w.club_id=any(v_club_ids) and w.recorded_at between p_from and p_to
    union all$leg$);
END $patch$;
COMMIT;
