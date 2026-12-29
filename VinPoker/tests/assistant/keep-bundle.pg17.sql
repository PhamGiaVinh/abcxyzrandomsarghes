\i supabase/pending-migrations/20270129000121_assistant_expired_bundle_selection.sql
\i supabase/pending-migrations/20270129000122_assistant_bundle_component_status.sql
\i supabase/pending-migrations/20270129000052_assistant_keep_journey.sql
\i supabase/pending-migrations/20270129000053_assistant_keep_projection.sql
\i supabase/pending-migrations/20270129000054_assistant_keep_preview.sql
\i supabase/pending-migrations/20270130000013_assistant_quote_scope.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; tour uuid:=gen_random_uuid();
 slot uuid:=gen_random_uuid(); ref text; j uuid; reg uuid; meal uuid; result jsonb;
 fresh_j uuid; fresh_reg uuid; fresh_meal uuid; first_kind text; deadline timestamptz; later timestamptz; offer jsonb; expired jsonb;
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
 RESET ROLE;
 IF public.assistant_journey_status(a,111,81,j)->>'scope' IS DISTINCT FROM 'standalone'
 OR public.assistant_journey_status(a,111,82,j) IS NOT NULL
 OR public.assistant_journey_status(gen_random_uuid(),111,81,j) IS NOT NULL
 THEN RAISE EXCEPTION 'wrong standalone scope'; END IF;
 -- Roll back each synthetic clock change before testing the real partial outcome.
 FOREACH first_kind IN ARRAY ARRAY['ride','registration','food','tie'] LOOP
   BEGIN
     deadline:=clock_timestamp()+interval '1 minute';
     later:=deadline+interval '1 minute';
     UPDATE public.assistant_journeys SET expires_at=CASE WHEN first_kind IN ('ride','tie') THEN deadline ELSE later END WHERE id=j;
     UPDATE public.assistant_registration_quotes SET expires_at=CASE WHEN first_kind IN ('registration','tie') THEN deadline ELSE later END WHERE id=reg;
     UPDATE public.assistant_fnb_quotes SET expires_at=CASE WHEN first_kind IN ('food','tie') THEN deadline ELSE later END WHERE id=meal;
     SET LOCAL ROLE service_role;
     offer:=public.assistant_bundle_preview(a,111,81,j,reg,meal);
     IF (offer->>'expires')::timestamptz IS DISTINCT FROM deadline OR
       public.assistant_bundle_status(a,111,81,j)->'preview' IS DISTINCT FROM offer
     THEN RAISE EXCEPTION 'wrong earliest deadline %',first_kind; END IF;
     IF public.assistant_journey_status(a,111,81,j)->>'scope' IS DISTINCT FROM 'bundle'
     OR public.assistant_journey_status(a,111,82,j) IS NOT NULL
     OR public.assistant_journey_status(gen_random_uuid(),111,81,j) IS NOT NULL
     OR (public.assistant_journey_status(a,111,81,j)->>'expires')::timestamptz IS DISTINCT FROM deadline
     THEN RAISE EXCEPTION 'standalone service deadline mismatch %',first_kind; END IF;
     RESET ROLE;
     UPDATE public.assistant_bundles SET expires_at=statement_timestamp() WHERE journey=j AND expires_at=deadline;
     IF NOT FOUND THEN RAISE EXCEPTION 'missing stored deadline %',first_kind; END IF;
     SET LOCAL ROLE service_role;
     expired:=jsonb_build_object('id',j,'status','EXPIRED');
     result:=public.assistant_bundle_status(a,111,81,j);
     IF result->'result' IS DISTINCT FROM expired OR result#>'{preview,food,seatNumber}' IS NOT NULL
       OR result#>'{preview,food,tableNumber}' IS NOT NULL
       OR public.assistant_bundle_confirm(a,111,81,j) IS DISTINCT FROM expired
       OR public.assistant_bundle_confirm(a,111,81,j) IS DISTINCT FROM expired
     THEN RAISE EXCEPTION 'expired bundle replay %',first_kind; END IF;
     RESET ROLE;
     IF EXISTS(SELECT FROM public.tournament_registrations WHERE tournament_id=tour)
       OR EXISTS(SELECT FROM public.assistant_fnb_quotes WHERE id=meal AND order_id IS NOT NULL)
       OR EXISTS(SELECT FROM public.assistant_inventory WHERE id=slot AND reserved<>0)
       OR EXISTS(SELECT FROM public.assistant_journeys x WHERE x.id=j AND x.result IS NOT NULL)
     THEN RAISE EXCEPTION 'expired bundle wrote an order %',first_kind; END IF;
     -- Age unrelated fixture quotes and just the first expiring component(s).
     UPDATE public.assistant_journeys SET expires_at=statement_timestamp()
       WHERE id<>j OR first_kind IN ('ride','tie');
     UPDATE public.assistant_registration_quotes SET expires_at=statement_timestamp()
       WHERE id<>reg OR first_kind IN ('registration','tie');
     UPDATE public.assistant_fnb_quotes SET expires_at=statement_timestamp()
       WHERE id<>meal OR first_kind IN ('food','tie');
     SET LOCAL ROLE service_role;
     fresh_meal:=(public.assistant_fnb_quote(a,111,81,ref,601,sent,'[{"menu_item_id":"91000000-0000-4000-8000-000000000003","qty":2}]')->>'id')::uuid;
     fresh_reg:=(public.assistant_register_quote(a,111,81,tour,602,sent)->>'id')::uuid;
     fresh_j:=(public.assistant_journey_quote(a,111,81,603,sent,ARRAY[slot])->>'id')::uuid;
     IF fresh_meal IS NULL OR fresh_reg IS NULL OR fresh_j IS NULL OR fresh_j=j OR fresh_reg=reg OR fresh_meal=meal
     THEN RAISE EXCEPTION 'replacement quotes missing %',first_kind; END IF;
     offer:=public.assistant_bundle_select(a,111,81,sent,'register+food');
     IF offer->>'id' IS DISTINCT FROM fresh_j::text OR offer#>>'{registration,id}' IS DISTINCT FROM fresh_reg::text
       OR offer#>>'{food,id}' IS DISTINCT FROM fresh_meal::text
       OR public.assistant_bundle_select(a,111,81,sent,'register+food') IS DISTINCT FROM offer
       OR public.assistant_bundle_confirm(a,111,81,j) IS DISTINCT FROM expired
     THEN RAISE EXCEPTION 'replacement bundle blocked or mixed %',first_kind; END IF;
     IF public.assistant_fnb_status(a,111,81,meal)->>'status' IS DISTINCT FROM 'quote_expired'
     THEN RAISE EXCEPTION 'old meal remains actionable %',first_kind; END IF;
     IF public.assistant_fnb_status(a,111,82,meal) IS NOT NULL
       OR public.assistant_fnb_status(gen_random_uuid(),111,81,meal) IS NOT NULL
       OR public.assistant_bundle_select(a,111,82,sent,'register+food') IS NOT NULL
       OR public.assistant_bundle_select(gen_random_uuid(),111,81,sent,'register+food') IS NOT NULL
       OR public.assistant_fnb_status(a,111,81,fresh_meal)->>'status' IS DISTINCT FROM 'quoted'
     THEN RAISE EXCEPTION 'replacement scope or status %',first_kind; END IF;
     IF public.assistant_journey_quote(a,111,81,604,sent,ARRAY[slot]) IS NULL
       OR public.assistant_bundle_select(a,111,81,sent,'register+food') IS NOT NULL
     THEN RAISE EXCEPTION 'ambiguous live quotes accepted %',first_kind; END IF;
     RESET ROLE;
     SET LOCAL ROLE service_role;
     IF public.assistant_journey_status(a,111,81,j) IS DISTINCT FROM expired
       OR public.assistant_journey_status(a,111,82,j) IS NOT NULL
       OR public.assistant_journey_status(gen_random_uuid(),111,81,j) IS NOT NULL
     THEN RAISE EXCEPTION 'service status after expiry %',first_kind; END IF;
     IF public.assistant_bundle_cancel(a,111,81,j)->>'status' IS DISTINCT FROM 'EXPIRED'
       OR public.assistant_fnb_status(a,111,81,meal)->>'status' IS DISTINCT FROM 'quote_expired'
     THEN RAISE EXCEPTION 'meal revived after expiry was recorded %',first_kind; END IF;
     RESET ROLE;
     RAISE SQLSTATE 'ZX091';
   EXCEPTION WHEN SQLSTATE 'ZX091' THEN NULL;
   END;
 END LOOP;
 SET LOCAL ROLE service_role;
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
