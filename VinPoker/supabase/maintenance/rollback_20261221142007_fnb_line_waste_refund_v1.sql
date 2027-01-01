-- Never discard a liability. After first use, retain the data and ship a forward fix.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE floor_private.fnb_line_waste_refund_v1 IN ACCESS EXCLUSIVE MODE;
DO $rollback$
DECLARE f regprocedure:='public.fnb_mark_shipped(uuid,uuid)'::regprocedure;
BEGIN
 IF EXISTS(SELECT FROM floor_private.fnb_line_waste_refund_v1) THEN
  RAISE EXCEPTION 'fnb_refund_history_present';
 END IF;
 EXECUTE replace(pg_get_functiondef(f),
 'AND line_status<>''shipped'' AND NOT EXISTS (SELECT FROM floor_private.fnb_line_waste_refund_v1 w WHERE w.line_id=fnb_order_items.id)',
 'AND line_status<>''shipped''');
 IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=f)<>'31b85897c490845913ab864bdfd5320c'
 THEN RAISE EXCEPTION 'shipping_revision_drift'; END IF;
END $rollback$;
DROP FUNCTION public.fnb_cancel_prepared_line(uuid,uuid,text);
DROP TRIGGER fnb_guard_partial_refund ON public.fnb_orders;
DROP FUNCTION floor_private.fnb_guard_partial_refund_v1();
DROP TABLE floor_private.fnb_line_waste_refund_v1;
COMMIT;
