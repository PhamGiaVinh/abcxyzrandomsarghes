-- Order lookup only. Ingredient quantities and cost come from paid snapshots.
BEGIN;
CREATE FUNCTION public.fnb_order_waste_v1(p_club_id uuid,p_order_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); lines jsonb;
BEGIN
 IF u IS NULL OR public.is_club_owner(u,p_club_id) IS NOT TRUE
  OR NOT EXISTS(SELECT FROM public.fnb_orders WHERE id=p_order_id AND club_id=p_club_id)
 THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'line_id',w.line_id,'name',i.name_snapshot,'qty',s.qty,'refund_id',w.refund_id,
  'refund_vnd',w.refund_due_vnd,'waste_cost',w.waste_cost,'ingredients',
  (SELECT coalesce(jsonb_agg(jsonb_build_object('ingredient_id',r.ingredient_id,'qty',r.qty)
    ORDER BY r.ingredient_id),'[]'::jsonb)
   FROM jsonb_to_recordset(s.ingredients) AS r(ingredient_id uuid,qty numeric))
 ) ORDER BY w.recorded_at,w.line_id),'[]'::jsonb) INTO lines
 FROM floor_private.fnb_line_waste_refund_v1 w
 JOIN floor_private.fnb_paid_line_snapshot_v1 s USING(line_id,order_id,club_id)
 JOIN public.fnb_order_items i ON i.id=w.line_id AND i.club_id=w.club_id AND i.order_id=w.order_id
 WHERE w.club_id=p_club_id AND w.order_id=p_order_id;
 IF jsonb_array_length(lines)<>(SELECT count(*) FROM floor_private.fnb_line_waste_refund_v1
   WHERE club_id=p_club_id AND order_id=p_order_id) THEN RAISE EXCEPTION 'incomplete_waste_history'; END IF;
 RETURN jsonb_build_object('club_id',p_club_id,'order_id',p_order_id,'lines',lines);
END $$;
REVOKE ALL ON FUNCTION public.fnb_order_waste_v1(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fnb_order_waste_v1(uuid,uuid) TO authenticated;
COMMIT;
