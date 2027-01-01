-- Rollback: disable new quotes. Never group one room by mutable display labels.
BEGIN;
CREATE OR REPLACE FUNCTION public.assistant_journey_quote(p_club uuid,p_bot bigint,p_chat bigint,p_request bigint,p_sent bigint,p_slots uuid[])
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
 FROM (SELECT resource,kind,min(label) AS label,sum(price) amount,count(*) units,
 jsonb_agg(jsonb_build_object('id',id,'start',extract(epoch FROM starts_at),'price',price) ORDER BY starts_at) dates
 FROM public.assistant_inventory WHERE club_id=p_club AND id=ANY(p_slots)
 AND starts_at>statement_timestamp() AND reserved<capacity
 GROUP BY resource,kind
 HAVING count(DISTINCT label)=1 AND (count(*)=1 OR (kind='room' AND max(starts_at)-min(starts_at)=(count(*)-1)*interval '24 hours'
 AND count(DISTINCT (starts_at AT TIME ZONE 'UTC')::time)=1))) s;
 IF n IS DISTINCT FROM cardinality(p_slots) THEN RETURN NULL; END IF;
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at)
 VALUES(link,p_request,p_slots,jsonb_build_object('orders',items,'total',total,'currency','VND','status','AWAITING_CONFIRMATION'),
 clock_timestamp()+interval '5 minutes') ON CONFLICT(binding,request_id) DO NOTHING;
 SELECT * INTO j FROM public.assistant_journeys WHERE binding=link AND request_id=p_request;
 IF NOT FOUND OR j.slots<>p_slots OR j.result IS NOT NULL OR j.expires_at<=clock_timestamp() THEN RETURN NULL; END IF;
 RETURN j.quote||jsonb_build_object('id',j.id,'expires',j.expires_at);
END $$;

REVOKE ALL ON FUNCTION public.assistant_journey_quote(uuid,bigint,bigint,bigint,bigint,uuid[]) FROM PUBLIC,anon,authenticated;
COMMIT;
