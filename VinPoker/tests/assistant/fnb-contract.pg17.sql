-- Synthetic downstream guest writer. No archived migrations loaded.
CREATE TABLE public.fnb_menu_items(id uuid PRIMARY KEY,club_id uuid,name text,price_vnd bigint,is_active boolean,tracks_inventory boolean DEFAULT false);
CREATE TABLE public.fnb_recipe_items(club_id uuid,menu_item_id uuid,ingredient_id uuid,qty numeric);
CREATE TABLE public.fnb_ingredients(id uuid PRIMARY KEY,club_id uuid,on_hand numeric,is_active boolean DEFAULT true);
CREATE FUNCTION public.fnb_guest_lookup(text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('status','ok','private',$1,'items',coalesce(jsonb_agg(jsonb_build_object(
 'id',m.id,'name',m.name,'price_vnd',m.price_vnd,'internal',true) ORDER BY m.id),'[]'::jsonb))
 FROM public.fnb_menu_items m JOIN public.fnb_table_qr_tokens q ON q.club_id=m.club_id
 WHERE q.token=$1 AND q.is_active AND m.is_active
$$;
CREATE TABLE public.fnb_orders(id uuid PRIMARY KEY,club_id uuid,client_request_id text UNIQUE,payment_method text,
 status text,table_ref uuid,qr_token_id uuid,guest_seat smallint,subtotal_vnd bigint);
CREATE TABLE public.fnb_order_items(order_id uuid,club_id uuid,menu_item_id uuid,name_snapshot text,qty integer,unit_price_snapshot bigint);
CREATE FUNCTION public.fnb_guest_create_order(text,smallint,text,text,jsonb,text,text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE oid uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.fnb_orders SELECT oid,club_id,$7,$6,'pending',table_ref,id,$2,40000
 FROM public.fnb_table_qr_tokens WHERE token=$1;
 INSERT INTO public.fnb_order_items SELECT oid,i.club_id,i.id,i.name,(l->>'qty')::int,i.price_vnd
 FROM public.fnb_menu_items i JOIN jsonb_array_elements($5) l ON i.id::text=l->>'menu_item_id';
 RETURN jsonb_build_object('status','ok','order_id',oid);
END $$;
\i supabase/pending-migrations/20270129000031_assistant_fnb_quotes.sql
CREATE FUNCTION public.is_club_owner(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT FROM public.clubs WHERE owner_id=$1 AND id=$2)
$$;
CREATE FUNCTION public.is_club_fnb(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
\i supabase/pending-migrations/20270129000032_assistant_fnb_status.sql
