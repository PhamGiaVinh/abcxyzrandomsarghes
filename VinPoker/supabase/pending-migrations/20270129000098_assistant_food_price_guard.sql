-- Never reprice a confirmed assistant order at collection. The native cashier
-- refreshes line prices before updating the header, so reject inside that write.
-- Rollback: suspend assistant collections and reconcile pending quotes first,
-- then remove assistant_check_food_payment and its function.
BEGIN;
CREATE FUNCTION public.assistant_guard_food_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE terms jsonb; actual jsonb;
BEGIN
 SELECT q.terms INTO terms FROM public.assistant_fnb_quotes q
 JOIN public.assistant_links l ON l.id=q.binding AND l.club_id=NEW.club_id
 JOIN public.tournament_registrations r ON r.id=q.registration_id AND r.player_id=l.actor AND r.club_id=l.club_id
 WHERE q.order_id=NEW.id AND q.confirmed_at IS NOT NULL
   AND NEW.client_request_id='assistant:'||q.id::text
   AND NEW.payment_method='cash' AND NOT NEW.is_comp;
 SELECT jsonb_agg(jsonb_build_object('menu_item_id',i.menu_item_id,'name',i.name_snapshot,
   'qty',i.qty,'price',i.unit_price_snapshot) ORDER BY i.menu_item_id)
 INTO actual FROM public.fnb_order_items i WHERE i.order_id=NEW.id AND i.club_id=NEW.club_id;
 IF terms->>'currency' IS DISTINCT FROM 'VND' OR terms->>'method' IS DISTINCT FROM 'cash'
   OR NEW.subtotal_vnd IS NULL OR terms->'total' IS DISTINCT FROM to_jsonb(NEW.subtotal_vnd)
   OR actual IS NULL OR terms->'lines' IS DISTINCT FROM actual THEN
   RAISE EXCEPTION 'ASSISTANT_QUOTE_CHANGED' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_guard_food_payment() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_check_food_payment BEFORE UPDATE OF status ON public.fnb_orders
FOR EACH ROW WHEN (OLD.client_request_id LIKE 'assistant:%' AND OLD.status='pending' AND NEW.status='paid')
EXECUTE FUNCTION public.assistant_guard_food_payment();
COMMIT;
