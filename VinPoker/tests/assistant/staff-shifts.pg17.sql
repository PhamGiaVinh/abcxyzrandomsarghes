\i tests/assistant/owner-http.pg17.sql
CREATE TABLE public.dealers(id uuid PRIMARY KEY,club_id uuid,user_id uuid,status text,deleted_at timestamptz);
CREATE TABLE public.dealer_schedule_runs(id uuid PRIMARY KEY,club_id uuid,work_date date,status text,published_at timestamptz);
CREATE TABLE public.dealer_shift_assignments(id uuid PRIMARY KEY,club_id uuid,run_id uuid,dealer_id uuid,
 work_date date,scheduled_start_at timestamptz,scheduled_end_at timestamptz,status text);
\i supabase/migrations/20270129000062_assistant_staff_shifts.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 actor uuid:='91000000-0000-4000-8000-000000000002'; d uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 old uuid:=gen_random_uuid(); draft uuid:=gen_random_uuid(); night uuid:=gen_random_uuid();
 zone_name text:=(SELECT timezone FROM public.club_settings WHERE club_id=a);
 day0 date:=(now() AT TIME ZONE zone_name)::date;
 start0 timestamptz:=(day0+time '09:00') AT TIME ZONE zone_name; v jsonb;
 ts bigint:=floor(extract(epoch FROM now()));
BEGIN
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,actor,111,82,now()-interval '1 minute');
 INSERT INTO public.dealers VALUES(d,a,actor,'active',NULL);
 INSERT INTO public.dealer_schedule_runs VALUES(r,a,day0,'published',now()-interval '2 hours'),
 (old,a,day0,'published',now()-interval '3 hours'),(draft,a,day0,'draft',now()),
 (night,a,day0-1,'published',now()-interval '1 day');
 INSERT INTO public.dealer_shift_assignments SELECT gen_random_uuid(),a,r,d,day0,start0,start0+interval '8 hours',s
 FROM unnest(ARRAY['confirmed','draft','no_show','cancelled']) s;
 INSERT INTO public.dealer_shift_assignments VALUES
 (gen_random_uuid(),a,old,d,day0,start0,start0+interval '2 hours','published'),
 (gen_random_uuid(),a,draft,d,day0,start0,start0+interval '2 hours','published'),
 (gen_random_uuid(),b,r,d,day0,start0,start0+interval '3 hours','published'),
 (gen_random_uuid(),a,r,gen_random_uuid(),day0,start0,start0+interval '1 hour','published'),
 (gen_random_uuid(),a,night,d,day0-1,now()-interval '2 hours',now()+interval '1 hour','checked_in');
 IF has_function_privilege('authenticated','public.assistant_owner_shifts(uuid,bigint,bigint,bigint,bigint,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'grant'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_owner_shifts(a,111,111,82,1,ts) IS NOT NULL OR public.assistant_owner_shifts(b,117,111,82,1,ts) IS NOT NULL
 OR public.assistant_owner_shifts(a,117,111,81,1,ts) IS NOT NULL OR public.assistant_owner_shifts(a,117,111,82,1,ts-300) IS NOT NULL
 THEN RAISE EXCEPTION 'scope'; END IF;
 v:=public.assistant_owner_shifts(a,117,111,82,1,ts);
 IF jsonb_array_length(v->'shifts') IS DISTINCT FROM 2 OR NOT v->'shifts' @> '[{"state":"confirmed"},{"state":"checked_in"}]'
 OR v::text LIKE '%'||actor::text||'%' OR public.assistant_owner_shifts(a,117,111,82,1,ts) IS DISTINCT FROM '{"duplicate":true}'::jsonb
 THEN RAISE EXCEPTION 'visibility'; END IF;
 RESET ROLE;
 UPDATE public.dealers SET status='inactive';
 IF public.assistant_owner_shifts(a,117,111,82,2,ts) IS NOT NULL THEN RAISE EXCEPTION 'inactive'; END IF;
 UPDATE public.dealers SET status='active';
 UPDATE public.assistant_links SET revoked_at=now() WHERE chat=82;
 IF public.assistant_owner_shifts(a,117,111,82,2,ts) IS NOT NULL THEN RAISE EXCEPTION 'revoked'; END IF;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at) VALUES(a,actor,111,82,clock_timestamp());
 IF public.assistant_owner_shifts(a,117,111,82,2,ts-1) IS NOT NULL THEN RAISE EXCEPTION 'old message'; END IF;

END $$;
SELECT 'PASS published personal shifts, rollover, actor, tenant, inactive, revoked and replay';
