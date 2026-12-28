\i supabase/migrations/20270129000027_assistant_journey_options.sql
\i supabase/migrations/20270129000022_assistant_registration_options.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
BEGIN
 PERFORM public.assistant_journey_cancel(a,111,81,id) FROM public.assistant_journeys WHERE request_id=99;
 INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time,buy_in,rake_amount,
 service_fee_amount,free_rake_enabled,free_rake_slots,free_rake_used)
 VALUES(gen_random_uuid(),a,'Main TEST','registering','registering',now()+interval '2 days',1000000,100000,0,false,0,0);
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 SELECT club_id,resource,kind,label,starts_at+interval '24 hours',1,500 FROM public.assistant_inventory WHERE kind='room';
 INSERT INTO public.assistant_inventory(club_id,resource,kind,label,starts_at,capacity,price)
 VALUES(a,gen_random_uuid(),'ride','Airport TEST',now()+interval '23 hours',1,80);
END $$;
