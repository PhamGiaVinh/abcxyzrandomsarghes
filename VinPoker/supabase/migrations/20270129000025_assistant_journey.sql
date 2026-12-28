-- Club-managed allotments only. Quotes do not hold stock. Disable RPC grants to roll back.
BEGIN;
CREATE TABLE public.assistant_inventory(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club_id uuid NOT NULL REFERENCES public.clubs(id),
 resource uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('room','ride')),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
 starts_at timestamptz NOT NULL, capacity integer NOT NULL CHECK(capacity>=0),
 reserved integer NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND capacity),
 price bigint NOT NULL CHECK(price BETWEEN 0 AND 1000000000000),
 UNIQUE(club_id,resource,starts_at)
);
CREATE TABLE public.assistant_journeys(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), binding uuid NOT NULL REFERENCES public.assistant_links(id),
 request_id bigint NOT NULL, slots uuid[] NOT NULL, quote jsonb NOT NULL,
 expires_at timestamptz NOT NULL, result jsonb, UNIQUE(binding,request_id)
);
ALTER TABLE public.assistant_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assistant_journeys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assistant_inventory,public.assistant_journeys FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.assistant_journey_quote(p_club uuid,p_bot bigint,p_chat bigint,p_request bigint,p_sent bigint,p_slots uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE link uuid; j public.assistant_journeys; items jsonb; total bigint; n integer;
BEGIN
 IF p_sent IS NULL OR p_sent NOT BETWEEN extract(epoch FROM statement_timestamp())-120 AND extract(epoch FROM statement_timestamp())+5
 OR p_request IS NULL OR p_request<1 OR p_slots IS NULL OR cardinality(p_slots) NOT BETWEEN 1 AND 32 THEN RETURN NULL; END IF;
 SELECT l.id INTO link FROM public.assistant_links l JOIN public.clubs c ON c.id=l.club_id
 WHERE c.id=p_club AND c.status='approved' AND l.bot=p_bot AND l.chat=p_chat
 AND l.confirmed_at<=to_timestamp(p_sent) AND l.revoked_at IS NULL FOR SHARE OF l,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'resource',resource,'kind',kind,'label',label,
 'slots',dates,'price',amount) ORDER BY resource),sum(amount),sum(units) INTO items,total,n
 FROM (SELECT resource,kind,label,sum(price) amount,count(*) units,
 jsonb_agg(jsonb_build_object('id',id,'start',extract(epoch FROM starts_at),'price',price) ORDER BY starts_at) dates
 FROM public.assistant_inventory WHERE club_id=p_club AND id=ANY(p_slots)
 AND starts_at>statement_timestamp() AND reserved<capacity
 GROUP BY resource,kind,label
 HAVING count(*)=1 OR (kind='room' AND max(starts_at)-min(starts_at)=(count(*)-1)*interval '24 hours'
 AND count(DISTINCT (starts_at AT TIME ZONE 'UTC')::time)=1)) s;
 IF n IS DISTINCT FROM cardinality(p_slots) THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at)
 VALUES(link,p_request,p_slots,jsonb_build_object('orders',items,'total',total,'currency','VND','status','AWAITING_CONFIRMATION'),
 clock_timestamp()+interval '5 minutes') ON CONFLICT(binding,request_id) DO NOTHING;
 SELECT * INTO j FROM public.assistant_journeys WHERE binding=link AND request_id=p_request;
 IF NOT FOUND OR j.slots<>p_slots OR j.result IS NOT NULL OR j.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
 RETURN j.quote||jsonb_build_object('id',j.id,'expires',j.expires_at);
END $$;

CREATE FUNCTION public.assistant_journey_confirm(p_club uuid,p_bot bigint,p_chat bigint,p_journey uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.assistant_journeys; item jsonb; orders jsonb:='[]'; ok boolean; successes integer:=0;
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
 SELECT count(*)=jsonb_array_length(item->'slots') INTO ok
 FROM public.assistant_inventory i JOIN jsonb_array_elements(item->'slots') s ON i.id=(s->>'id')::uuid
 WHERE i.club_id=p_club AND i.kind=item->>'kind' AND i.label=item->>'label' AND i.resource=(item->>'resource')::uuid
 AND i.starts_at>checked AND extract(epoch FROM i.starts_at)=(s->>'start')::numeric
 AND i.price=(s->>'price')::bigint AND i.reserved<i.capacity;
 IF ok THEN
 UPDATE public.assistant_inventory SET reserved=reserved+1 WHERE club_id=p_club
 AND id IN (SELECT (value->>'id')::uuid FROM jsonb_array_elements(item->'slots'));
 successes:=successes+1;
 amount:=amount+(item->>'price')::bigint;
 END IF;
 orders:=orders||jsonb_build_array(item||jsonb_build_object('status',CASE WHEN ok THEN 'CONFIRMED' ELSE 'NEEDS_REVIEW' END));
 END LOOP;
 outcome:=jsonb_build_object('id',j.id,'orders',orders,'confirmed_total',amount,'currency','VND','checked_at',checked,
 'status',CASE WHEN successes=0 THEN 'NEEDS_REVIEW' WHEN successes=jsonb_array_length(orders) THEN 'CONFIRMED' ELSE 'PARTIALLY_CONFIRMED' END);
 END IF;
 UPDATE public.assistant_journeys SET result=outcome WHERE id=j.id;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.assistant_journey_quote(uuid,bigint,bigint,bigint,bigint,uuid[]),
 public.assistant_journey_confirm(uuid,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assistant_journey_quote(uuid,bigint,bigint,bigint,bigint,uuid[]),
 public.assistant_journey_confirm(uuid,bigint,bigint,uuid) TO service_role;
COMMIT;
