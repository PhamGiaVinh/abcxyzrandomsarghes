\i tests/assistant/journey-help.pg17.sql
\i supabase/migrations/20270129000026_assistant_journey_status.sql
RESET ROLE;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; j uuid;
BEGIN
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(a,'91000000-0000-4000-8000-000000000001',112,81,now()-interval '1 minute');
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,gen_random_uuid(),'room','Twin',current_date+2,1,500),
 (a,gen_random_uuid(),'ride','Airport',now()+interval '1 day',1,80);
 SELECT (public.assistant_journey_quote(a,112,81,99,floor(extract(epoch from now()))::bigint,array_agg(id))->>'id')::uuid
 INTO j FROM public.assistant_inventory WHERE club_id=a;
 UPDATE public.assistant_inventory SET capacity=0 WHERE club_id=a AND kind='ride';
 IF public.assistant_journey_confirm(a,112,81,j)->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED'
 THEN RAISE EXCEPTION 'missing partial'; END IF;
END $$;
-- Local PostgREST sets request.jwt.claims. Preserve the SQL-only fixture fallback.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
