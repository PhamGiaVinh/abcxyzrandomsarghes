-- A separate partial journey: a live room and a ride lost after preview.
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; j uuid; room uuid; ride uuid;
BEGIN
 SELECT id INTO STRICT room FROM public.assistant_inventory WHERE kind='room';
 SELECT id INTO STRICT ride FROM public.assistant_inventory WHERE kind='ride';
 UPDATE public.assistant_inventory SET capacity=1 WHERE id=ride;
 j:=(public.assistant_journey_quote(a,111,81,601,floor(extract(epoch FROM now()))::bigint,ARRAY[room,ride])->>'id')::uuid;
 UPDATE public.assistant_inventory SET capacity=0 WHERE id=ride;
 IF public.assistant_journey_confirm(a,111,81,j)->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED'
 THEN RAISE EXCEPTION 'partial room setup'; END IF;
END $$;
