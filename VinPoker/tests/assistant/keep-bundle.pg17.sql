\i supabase/migrations/20270129000052_assistant_keep_journey.sql
\i supabase/migrations/20270129000053_assistant_keep_projection.sql
\i supabase/migrations/20270129000054_assistant_keep_preview.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; tour uuid:=gen_random_uuid();
 slot uuid:=gen_random_uuid(); ref text; j uuid; reg uuid; meal uuid; result jsonb;
 sent bigint:=floor(extract(epoch FROM statement_timestamp()));
BEGIN
 SELECT reference_code INTO STRICT ref FROM public.tournament_registrations WHERE club_id=a AND status='confirmed';
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,
 service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
 VALUES(tour,a,'Next Event','registering','registering',now()+interval '2 days',1000000,100000,0,false,0,0);
 INSERT INTO public.assistant_inventory(id,club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(slot,a,gen_random_uuid(),'ride','Airport',now()+interval '1 day',1,80);
 SET LOCAL ROLE service_role;
 meal:=(public.assistant_fnb_quote(a,111,81,ref,501,sent,'[{"menu_item_id":"91000000-0000-4000-8000-000000000003","qty":2}]')->>'id')::uuid;
 reg:=(public.assistant_register_quote(a,111,81,tour,502,sent)->>'id')::uuid;
 j:=(public.assistant_journey_quote(a,111,81,503,sent,ARRAY[slot])->>'id')::uuid;
 IF meal IS NULL OR reg IS NULL OR j IS NULL OR public.assistant_bundle_preview(a,111,81,j,reg,meal) IS NULL
 THEN RAISE EXCEPTION 'missing combined preview'; END IF;
 IF public.assistant_keep_journey(a,111,81,j,504,505,50,sent,'vi') THEN RAISE EXCEPTION 'premature keep'; END IF;
 RESET ROLE;
 UPDATE public.assistant_inventory SET capacity=0 WHERE id=slot;
 SET LOCAL ROLE service_role;
 result:=public.assistant_bundle_confirm(a,111,81,j);
 IF result->>'status' IS DISTINCT FROM 'PARTIALLY_CONFIRMED'
 OR result#>>'{services,status}' IS DISTINCT FROM 'NEEDS_REVIEW'
 OR result#>>'{registration,status}' IS DISTINCT FROM 'pending'
 OR result#>>'{food,total}' IS DISTINCT FROM '40000'
 OR result IS DISTINCT FROM public.assistant_bundle_confirm(a,111,81,j)
 THEN RAISE EXCEPTION 'unexpected combined outcome %, %, %, %',result->>'status',result#>>'{services,status}',result#>>'{registration,status}',result#>>'{food,total}'; END IF;
END $$;
