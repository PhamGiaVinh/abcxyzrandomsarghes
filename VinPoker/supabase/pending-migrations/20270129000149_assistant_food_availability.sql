-- After 030/031. Rollback with bot ordering paused: drop the two wrappers,
-- restore the renamed functions and service_role menu grant, then drop
-- assistant_fnb_available. No orders, recipes or stock ledger rows change.
BEGIN;
-- Display checks a single serving of each dish independently. Quotes and
-- confirmations must cover combined demand for shared ingredients. Native
-- F&B remains the sole writer of stock movements when payment is recorded.
CREATE FUNCTION public.assistant_fnb_available(p_club uuid,p_lines jsonb,p_cart boolean)
RETURNS uuid[] LANGUAGE plpgsql SET search_path='' AS $$
DECLARE available uuid[];
BEGIN
 IF p_cart THEN
   -- The terms reader already locked the menu in id order. Follow the
   -- payment writer's ingredient lock order and re-read after waiting.
   PERFORM i.id FROM public.fnb_ingredients i
   WHERE i.club_id=p_club AND i.id IN (
     SELECT r.ingredient_id FROM public.fnb_recipe_items r
     JOIN jsonb_to_recordset(p_lines) AS line(menu_item_id uuid) ON line.menu_item_id=r.menu_item_id
     WHERE r.club_id=p_club
   ) ORDER BY i.id FOR SHARE;
 END IF;
 WITH demand AS (
   SELECT m.id, m.tracks_inventory, r.ingredient_id, r.club_id AS recipe_club,
     i.on_hand,i.is_active,r.qty,
     sum(r.qty * line.qty) OVER (PARTITION BY r.ingredient_id, CASE WHEN NOT p_cart THEN m.id END) AS needed
   FROM jsonb_to_recordset(p_lines) AS line(menu_item_id uuid,qty int)
   JOIN public.fnb_menu_items m ON m.id=line.menu_item_id AND m.club_id=p_club AND m.is_active
   LEFT JOIN public.fnb_recipe_items r ON r.menu_item_id=m.id
   LEFT JOIN public.fnb_ingredients i ON i.id=r.ingredient_id AND i.club_id=p_club
 )
 SELECT ARRAY(
   SELECT id FROM demand GROUP BY id
   HAVING bool_and(CASE WHEN ingredient_id IS NULL THEN tracks_inventory IS FALSE
     ELSE (recipe_club=p_club AND is_active AND qty>0 AND needed<=on_hand
       AND on_hand<'Infinity'::numeric) IS TRUE END)
 ) INTO available;
 RETURN available;
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_available(uuid,jsonb,boolean)
 FROM PUBLIC,anon,authenticated,service_role;

ALTER FUNCTION public.assistant_fnb_terms(uuid,jsonb,jsonb) RENAME TO assistant_fnb_priced_terms;
ALTER FUNCTION public.assistant_fnb_menu(uuid,bigint,bigint,text,bigint) RENAME TO assistant_fnb_menu_before_stock;
REVOKE ALL ON FUNCTION public.assistant_fnb_priced_terms(uuid,jsonb,jsonb),
 public.assistant_fnb_menu_before_stock(uuid,bigint,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_terms(p_club uuid,p_destination jsonb,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE terms jsonb:=public.assistant_fnb_priced_terms(p_club,p_destination,p_lines);
BEGIN
 IF terms IS NULL OR cardinality(public.assistant_fnb_available(p_club,terms->'lines',true))
   IS DISTINCT FROM jsonb_array_length(terms->'lines') THEN RETURN NULL; END IF;
 RETURN terms;
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_terms(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_menu(p_club uuid,p_bot bigint,p_chat bigint,p_reference text,p_sent bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE menu jsonb:=public.assistant_fnb_menu_before_stock(p_club,p_bot,p_chat,p_reference,p_sent);
 lines jsonb; available uuid[]; items jsonb;
BEGIN
 IF menu IS NULL OR jsonb_array_length(menu->'items')=0 THEN RETURN menu; END IF;
 SELECT jsonb_agg(jsonb_build_object('menu_item_id',item->'id','qty',1)) INTO lines
 FROM jsonb_array_elements(menu->'items') item;
 available:=public.assistant_fnb_available(p_club,lines,false);
 SELECT coalesce(jsonb_agg(item ORDER BY pos),'[]'::jsonb) INTO items
 FROM jsonb_array_elements(menu->'items') WITH ORDINALITY AS m(item,pos)
 WHERE (item->>'id')::uuid=ANY(available);
 RETURN jsonb_set(menu,'{items}',items);
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_menu(uuid,bigint,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_menu(uuid,bigint,bigint,text,bigint) TO service_role;
COMMIT;
