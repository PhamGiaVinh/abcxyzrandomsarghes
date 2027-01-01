-- Synthetic expired draft and confirmed pickup on the same ride.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; slot_id uuid; journey_id uuid; ride_id uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,gen_random_uuid(),'ride','TEST',now()+interval '1 day',1,0) RETURNING id INTO slot_id;
 INSERT INTO public.assistant_journeys(binding,request_id,slots,quote,expires_at)
 SELECT id,1,ARRAY[slot_id],'{}',now() FROM public.assistant_links WHERE bot=111 AND chat=81 RETURNING id INTO STRICT journey_id;
 INSERT INTO public.assistant_arrivals(journey,ride,slot,request_id,flight,eta,proposed_at,confirmed_at)
 SELECT journey_id,ride_id,slot_id,n,'VN123',now(),now()-interval '10 minutes',CASE WHEN n=1 THEN now() END FROM generate_series(1,2) n;
END $$;
