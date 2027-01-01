-- Pending only. Record a liability, never execute a payment or reverse inventory.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE floor_private.fnb_line_waste_refund_v1 (
 line_id uuid PRIMARY KEY REFERENCES floor_private.fnb_paid_line_snapshot_v1(line_id),
 refund_id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.fnb_orders(id),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 actor uuid NOT NULL, reason text NOT NULL,
 refund_due_vnd bigint NOT NULL CHECK(refund_due_vnd>0),
 waste_cost numeric NOT NULL CHECK(waste_cost>=0),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX fnb_waste_order_v1 ON floor_private.fnb_line_waste_refund_v1(order_id);
ALTER TABLE floor_private.fnb_line_waste_refund_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON floor_private.fnb_line_waste_refund_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fnb_waste_immutable BEFORE UPDATE OR DELETE ON floor_private.fnb_line_waste_refund_v1
 FOR EACH ROW EXECUTE FUNCTION floor_private.fnb_paid_line_immutable_v1();

CREATE FUNCTION floor_private.fnb_guard_partial_refund_v1() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM floor_private.fnb_line_waste_refund_v1 WHERE order_id=OLD.id) THEN
  RAISE EXCEPTION 'fnb_partial_refund_exists' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION floor_private.fnb_guard_partial_refund_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fnb_guard_partial_refund BEFORE UPDATE OF status ON public.fnb_orders
 FOR EACH ROW WHEN (NEW.status='cancelled') EXECUTE FUNCTION floor_private.fnb_guard_partial_refund_v1();

-- Preserve the deployed shipping function, ACL and all actor checks. Require revision 235.
DO $patch$
DECLARE f regprocedure:='public.fnb_mark_shipped(uuid,uuid)'::regprocedure;
 src text:=pg_get_functiondef(f);
BEGIN
 IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=f)<>'31b85897c490845913ab864bdfd5320c'
 THEN RAISE EXCEPTION 'shipping_revision_drift'; END IF;
 EXECUTE replace(src,'AND line_status<>''shipped''',
 'AND line_status<>''shipped'' AND NOT EXISTS (SELECT FROM floor_private.fnb_line_waste_refund_v1 w WHERE w.line_id=fnb_order_items.id)');
END $patch$;

CREATE FUNCTION public.fnb_cancel_prepared_line(p_order_id uuid,p_line_id uuid,p_reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid(); o public.fnb_orders%ROWTYPE; i public.fnb_order_items%ROWTYPE;
 receipt floor_private.fnb_line_waste_refund_v1%ROWTYPE;
BEGIN
 IF u IS NULL THEN RETURN jsonb_build_object('error','Unauthorized'); END IF;
 SELECT * INTO o FROM public.fnb_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR (public.is_club_owner(u,o.club_id) OR public.is_club_fnb_kind(u,o.club_id,'cashier')) IS NOT TRUE
 THEN RETURN jsonb_build_object('error','Forbidden'); END IF;
 IF coalesce(length(trim(p_reason)),0) NOT BETWEEN 1 AND 500 THEN RETURN jsonb_build_object('error','BAD_REASON'); END IF;
 SELECT * INTO receipt FROM floor_private.fnb_line_waste_refund_v1 WHERE order_id=o.id AND line_id=p_line_id;
 IF NOT FOUND THEN
  SELECT * INTO i FROM public.fnb_order_items WHERE id=p_line_id AND order_id=o.id AND club_id=o.club_id FOR UPDATE;
  IF NOT FOUND OR o.status<>'paid' OR o.paid_at IS NULL OR o.is_comp IS NOT FALSE
    OR i.line_status<>'paid' OR i.shipped_at IS NOT NULL OR i.unit_price_snapshot<=0
    OR NOT EXISTS(SELECT FROM public.fnb_order_items WHERE order_id=o.id AND id<>i.id AND line_status IN ('paid','shipped'))
  THEN RETURN jsonb_build_object('error','BAD_STATE'); END IF;
  INSERT INTO floor_private.fnb_line_waste_refund_v1(line_id,order_id,club_id,actor,reason,refund_due_vnd,waste_cost)
   SELECT i.id,o.id,o.club_id,u,trim(p_reason),i.unit_price_snapshot::bigint*s.qty,s.unit_cost*s.qty
   FROM floor_private.fnb_paid_line_snapshot_v1 s
   WHERE s.line_id=i.id AND s.order_id=o.id AND s.club_id=o.club_id AND s.qty=i.qty
   RETURNING * INTO receipt;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NO_PAID_SNAPSHOT'); END IF;
  UPDATE public.fnb_order_items SET line_status='cancelled' WHERE id=i.id;
  IF NOT EXISTS(SELECT FROM public.fnb_order_items WHERE order_id=o.id AND line_status='paid') THEN
   PERFORM public.fnb_mark_shipped(o.id);
   IF NOT EXISTS(SELECT FROM public.fnb_orders WHERE id=o.id AND status='shipped') THEN
    RAISE EXCEPTION 'fnb_remaining_shipping_failed';
   END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('status','refund_due','order_id',o.id,'line_id',receipt.line_id,
  'refund_id',receipt.refund_id,'refund_due_vnd',receipt.refund_due_vnd);
END $$;
REVOKE ALL ON FUNCTION public.fnb_cancel_prepared_line(uuid,uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_cancel_prepared_line(uuid,uuid,text) TO authenticated;
COMMIT;
