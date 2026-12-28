-- Disable by revoking service RPC grants. Keep order attribution and quote history.
BEGIN;
CREATE TABLE public.assistant_fnb_quotes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),binding uuid NOT NULL REFERENCES public.assistant_links(id),
 registration_id uuid NOT NULL REFERENCES public.tournament_registrations(id),
 request_id bigint NOT NULL, destination jsonb NOT NULL, terms jsonb NOT NULL,
 expires_at timestamptz NOT NULL, order_id uuid UNIQUE REFERENCES public.fnb_orders(id),
 confirmed_at timestamptz, UNIQUE(binding,request_id)
);
ALTER TABLE public.assistant_fnb_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_fnb_quotes FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_terms(p_club uuid,p_destination jsonb,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE menu jsonb; lines jsonb; total numeric; n integer;
BEGIN
 IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 20 OR EXISTS(
 SELECT FROM jsonb_array_elements(p_lines) l WHERE jsonb_typeof(l->'qty') IS DISTINCT FROM 'number'
 OR l->>'qty' !~ '^([1-9]|[1-9][0-9])$' OR jsonb_typeof(l->'menu_item_id') IS DISTINCT FROM 'string')
 THEN RETURN NULL; END IF;
 PERFORM i.id FROM public.fnb_menu_items i JOIN jsonb_array_elements(p_lines) l ON i.id::text=l->>'menu_item_id'
 WHERE i.club_id=p_club AND i.is_active ORDER BY i.id FOR SHARE OF i;
 SELECT public.fnb_guest_lookup(q.token) INTO menu FROM public.fnb_table_qr_tokens q
 WHERE q.id=(p_destination->>'tokenId')::uuid AND q.club_id=p_club AND q.is_active;
 IF menu->>'status' IS DISTINCT FROM 'ok' THEN RETURN NULL; END IF;
 SELECT jsonb_agg(jsonb_build_object('menu_item_id',i.id,'name',i.name,'qty',(l->>'qty')::int,
 'price',i.price_vnd) ORDER BY i.id),sum(i.price_vnd::numeric*(l->>'qty')::int),count(DISTINCT i.id)
 INTO lines,total,n FROM jsonb_array_elements(p_lines) l
 JOIN public.fnb_menu_items i ON i.id::text=l->>'menu_item_id' AND i.club_id=p_club AND i.is_active
 JOIN jsonb_array_elements(menu->'items') m ON m->>'id'=i.id::text AND m->>'name'=i.name
 AND m->'price_vnd'=to_jsonb(i.price_vnd)
 WHERE i.price_vnd>=0;
 IF n<>jsonb_array_length(p_lines) OR jsonb_array_length(lines)<>n OR total NOT BETWEEN 0 AND 9007199254740991
 THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('lines',lines,'total',total,'method','cash','currency','VND',
 'tableNumber',p_destination->'tableNumber','seatNumber',p_destination->'seatNumber');
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_terms(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_fnb_quote(p_club uuid,p_bot bigint,p_chat bigint,p_reference text,p_request bigint,p_sent bigint,p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid; rid uuid; dest jsonb; details jsonb; q public.assistant_fnb_quotes;
BEGIN
 IF p_request IS NULL OR p_request<1 OR p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_reference IS NULL OR p_reference !~ '^(VINREG|REENTRY-)[A-Z0-9]{8}$' THEN RETURN NULL; END IF;
 SELECT l.id,r.id INTO link,rid FROM public.assistant_links l JOIN public.tournament_registrations r
 ON r.club_id=l.club_id AND r.player_id=l.actor WHERE l.club_id=p_club AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL AND upper(r.reference_code)=p_reference;
 IF NOT FOUND THEN RETURN NULL; END IF;
 dest:=public.assistant_fnb_destination(p_club,link,rid);
 IF dest IS NULL THEN RETURN NULL; END IF;
 details:=public.assistant_fnb_terms(p_club,dest,p_lines);
 IF details IS NULL THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_fnb_quotes(binding,registration_id,request_id,destination,terms,expires_at)
 VALUES(link,rid,p_request,dest,details,clock_timestamp()+interval '5 minutes') ON CONFLICT(binding,request_id) DO NOTHING;
 SELECT * INTO q FROM public.assistant_fnb_quotes WHERE binding=link AND request_id=p_request;
 IF NOT FOUND OR q.destination<>dest OR q.registration_id<>rid OR q.terms<>details OR q.order_id IS NOT NULL
 OR q.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
 RETURN details||jsonb_build_object('id',q.id,'expires',q.expires_at);
END $$;

CREATE FUNCTION public.assistant_fnb_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.assistant_fnb_quotes; raw_token text; outcome jsonb; lines jsonb; actual jsonb;
BEGIN
 SELECT f.* INTO q FROM public.assistant_fnb_quotes f JOIN public.assistant_links l ON l.id=f.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE f.id=p_quote AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF f;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF q.order_id IS NULL THEN
 SELECT token INTO raw_token FROM public.fnb_table_qr_tokens WHERE id=(q.destination->>'tokenId')::uuid
 AND club_id=p_club AND is_active AND revoked_at IS NULL FOR UPDATE;
 IF NOT FOUND OR public.assistant_fnb_destination(p_club,q.binding,q.registration_id) IS DISTINCT FROM q.destination
 THEN RETURN NULL; END IF;
 IF public.assistant_fnb_terms(p_club,q.destination,q.terms->'lines') IS DISTINCT FROM q.terms
 OR clock_timestamp()>=q.expires_at THEN RETURN NULL; END IF;
 SELECT jsonb_agg(l-'name'-'price' ORDER BY l->>'menu_item_id') INTO lines FROM jsonb_array_elements(q.terms->'lines') l;
 outcome:=public.fnb_guest_create_order(raw_token,(q.destination->>'seatNumber')::smallint,NULL,NULL,lines,'cash','assistant:'||q.id::text);
 IF outcome->>'status' IS DISTINCT FROM 'ok' THEN RAISE EXCEPTION 'order unavailable'; END IF;
 SELECT o.id INTO q.order_id FROM public.fnb_orders o WHERE o.id=(outcome->>'order_id')::uuid AND o.club_id=p_club
 AND o.client_request_id='assistant:'||q.id::text AND o.payment_method='cash' AND o.status='pending'
 AND o.table_ref=(q.destination->>'table')::uuid AND o.qr_token_id=(q.destination->>'tokenId')::uuid
 AND o.guest_seat=(q.destination->>'seatNumber')::smallint AND o.subtotal_vnd=(q.terms->>'total')::numeric;
 IF NOT FOUND THEN RAISE EXCEPTION 'order mismatch'; END IF;
 SELECT jsonb_agg(jsonb_build_object('menu_item_id',i.menu_item_id,'name',i.name_snapshot,'qty',i.qty,
 'price',i.unit_price_snapshot) ORDER BY i.menu_item_id) INTO actual FROM public.fnb_order_items i
 WHERE i.club_id=p_club AND i.order_id=q.order_id;
 IF actual IS DISTINCT FROM q.terms->'lines' THEN RAISE EXCEPTION 'order lines mismatch'; END IF;
 UPDATE public.assistant_fnb_quotes SET order_id=q.order_id,confirmed_at=clock_timestamp() WHERE id=q.id;
 END IF;
 RETURN jsonb_build_object('quote',q.id,'order',q.order_id,'total',q.terms->'total','method','cash');
END $$;
REVOKE ALL ON FUNCTION public.assistant_fnb_quote(uuid,bigint,bigint,text,bigint,bigint,jsonb),
 public.assistant_fnb_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_fnb_quote(uuid,bigint,bigint,text,bigint,bigint,jsonb),
 public.assistant_fnb_confirm(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
