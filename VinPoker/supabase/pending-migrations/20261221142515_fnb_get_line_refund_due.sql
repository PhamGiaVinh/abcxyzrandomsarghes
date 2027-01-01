-- Separate read after commit. Never expose the private ledger or assume payment occurred.
BEGIN;
CREATE FUNCTION public.fnb_get_line_refund_due(p_order_id uuid,p_line_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 u uuid:=auth.uid();
 r floor_private.fnb_line_waste_refund_v1%ROWTYPE;
BEGIN
 IF u IS NULL THEN RETURN jsonb_build_object('error','Unauthorized'); END IF;
 SELECT * INTO r FROM floor_private.fnb_line_waste_refund_v1
 WHERE order_id=p_order_id AND line_id=p_line_id;
 IF NOT FOUND OR (public.is_club_owner(u,r.club_id) OR public.is_club_fnb_kind(u,r.club_id,'cashier')) IS NOT TRUE
 THEN RETURN jsonb_build_object('error','Forbidden'); END IF;
 RETURN jsonb_build_object('status','refund_due','order_id',r.order_id,'line_id',r.line_id,
   'refund_id',r.refund_id,'refund_due_vnd',r.refund_due_vnd);
END $$;
REVOKE ALL ON FUNCTION public.fnb_get_line_refund_due(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_get_line_refund_due(uuid,uuid) TO authenticated;
COMMIT;
