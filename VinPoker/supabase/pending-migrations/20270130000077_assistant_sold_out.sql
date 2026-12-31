-- Keep all receipts immutable. DRAFT requires a new quote, never retry the old write.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_journey_confirm_item(uuid,bigint,bigint,uuid)'::regprocedure)
     IS DISTINCT FROM '93e74fce558af5c7280846bd7fcf6b2c1eebb6592eaf1d7e48fe94b56bedb0e0'
 THEN RAISE EXCEPTION 'journey confirmation drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_journey_confirm_item(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.assistant_journeys; item jsonb; orders jsonb:='[]'; ok boolean; full_slot boolean; sold_out integer:=0; successes integer:=0;
 amount bigint:=0; outcome jsonb; checked timestamptz;
BEGIN
 SELECT q.* INTO j FROM public.assistant_journeys q JOIN public.assistant_links l ON l.id=q.binding
 JOIN public.clubs c ON c.id=l.club_id WHERE q.id=p_journey AND c.id=p_club AND c.status='approved'
 AND l.bot=p_bot AND l.chat=p_chat AND l.confirmed_at IS NOT NULL AND l.revoked_at IS NULL
 FOR SHARE OF l,c FOR UPDATE OF q;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF j.result IS NOT NULL THEN RETURN j.result; END IF;
 PERFORM id FROM public.assistant_inventory WHERE club_id=p_club AND id=ANY(j.slots) ORDER BY id FOR UPDATE;
 checked:=clock_timestamp();
 IF j.expires_at<=checked THEN
 outcome:=jsonb_build_object('id',j.id,'status','EXPIRED');
 ELSE
 FOR item IN SELECT value FROM jsonb_array_elements(j.quote->'orders') LOOP
 SELECT count(*)=jsonb_array_length(item->'slots')  ,bool_or(i.reserved>=i.capacity) INTO ok,full_slot
 FROM public.assistant_inventory i JOIN jsonb_array_elements(item->'slots') s ON i.id=(s->>'id')::uuid
 WHERE i.club_id=p_club AND i.kind=item->>'kind' AND i.label=item->>'label' AND i.resource=(item->>'resource')::uuid
 AND i.starts_at>checked AND extract(epoch FROM i.starts_at)=(s->>'start')::numeric
 AND i.price=(s->>'price')::bigint;
 -- Pre-upgrade quotes may split a single stay across multiple labels.
 IF item->>'kind'='room' AND (SELECT count(*) FROM jsonb_array_elements(j.quote->'orders') o
 WHERE o->>'kind'='room' AND o->>'resource'=item->>'resource')>1 THEN
   ok:=false;
 END IF;
 IF ok AND full_slot THEN
   item:=item||jsonb_build_object('reason','SOLD_OUT');
   sold_out:=sold_out+1;
   ok:=false;
 END IF;
 IF ok THEN
 UPDATE public.assistant_inventory SET reserved=reserved+1 WHERE club_id=p_club
 AND id IN (SELECT (value->>'id')::uuid FROM jsonb_array_elements(item->'slots'));
 successes:=successes+1;
 amount:=amount+(item->>'price')::bigint;
 END IF;
 orders:=orders||jsonb_build_array(item||jsonb_build_object('status',CASE WHEN ok THEN 'CONFIRMED' ELSE 'NEEDS_REVIEW' END));
 END LOOP;
 outcome:=jsonb_build_object('id',j.id,'orders',orders,'confirmed_total',amount,'currency','VND','checked_at',checked,
 'status',CASE WHEN sold_out>0 AND sold_out=jsonb_array_length(orders) THEN 'DRAFT'
 WHEN successes=0 THEN 'NEEDS_REVIEW' WHEN successes=jsonb_array_length(orders) THEN 'CONFIRMED' ELSE 'PARTIALLY_CONFIRMED' END);
 END IF;
 UPDATE public.assistant_journeys SET result=outcome WHERE id=j.id;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_confirm_item(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
