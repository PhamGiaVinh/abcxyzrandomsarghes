\i tests/assistant/owner.pg17.sql
\i supabase/pending-migrations/20270129000016_assistant_daily_schedule.sql
\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000018_assistant_owner_delivery.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
\i supabase/pending-migrations/20270129000082_assistant_support_corrections.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
 nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
\i supabase/pending-migrations/20270129000090_assistant_case_followups.sql
\if :{?service_ratings}
-- Only the service scenario needs the V1 claim with a verified rating denominator.
-- Empty native F&B fixture as in booking-owner-http. No food writes.
CREATE TABLE public.fnb_orders(id uuid PRIMARY KEY,club_id uuid,client_request_id text,
 paid_at timestamptz, shipped_at timestamptz, cancelled_at timestamptz);
\i supabase/pending-migrations/20270129000021_assistant_registration_quotes.sql
\i supabase/pending-migrations/20270129000025_assistant_journey.sql
\i supabase/pending-migrations/20270129000031_assistant_fnb_quotes.sql
\i supabase/pending-migrations/20270129000034_assistant_bundle.sql
\i supabase/pending-migrations/20270129000123_assistant_bundle_digest.sql
\i supabase/pending-migrations/20270129000124_assistant_digest_model_costs.sql
\i supabase/pending-migrations/20270129000125_assistant_digest_rating_count.sql
\i supabase/pending-migrations/20270129000127_assistant_reply_delivery_digest.sql
\endif
\i supabase/pending-migrations/20270129000128_assistant_resolution_digest.sql
\i supabase/pending-migrations/20270129000129_assistant_queue_digest.sql
\i supabase/pending-migrations/20270129000133_assistant_staff_request_roots.sql
\i supabase/pending-migrations/20270129000134_assistant_queue_request_counts.sql
\i supabase/pending-migrations/20270129000137_assistant_intake_outcomes.sql
\i supabase/pending-migrations/20270129000138_assistant_intake_digest.sql
\if :{?service_ratings}
-- Same isolated relink marker as the period fixture. No live identity callbacks.
ALTER TABLE public.assistant_support_cases ADD COLUMN closed_for_relink boolean NOT NULL DEFAULT false
 CHECK (NOT closed_for_relink OR state='closed');
\i supabase/pending-migrations/20270129000140_assistant_staff_reopen_window.sql
\i supabase/pending-migrations/20270129000141_assistant_staff_reopen_digest.sql
\i supabase/pending-migrations/20270129000155_assistant_invitation_rating_digest.sql
\endif
\i supabase/pending-migrations/20270130000006_assistant_intake_handoffs.sql
\i supabase/pending-migrations/20270130000007_assistant_empty_intake.sql
\i supabase/pending-migrations/20270129000071_assistant_cost_controls.sql
\i supabase/pending-migrations/20270129000072_assistant_cost_report.sql
\i supabase/pending-migrations/20270130000008_assistant_metered_usage.sql
\i supabase/pending-migrations/20270130000009_assistant_intake_usage.sql
\i supabase/pending-migrations/20270130000010_assistant_direct_turns.sql
GRANT SELECT(id,club_id,start_time,status,deleted_at) ON public.tournaments TO service_role;
DO $$
DECLARE c uuid; event uuid; n int; lang text; title text; zone_name text;
BEGIN
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 9 AND 16 LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 FOR n IN 1..2 LOOP
   c:=('92000000-0000-4000-8000-00000000000'||n)::uuid;
   INSERT INTO public.club_settings(club_id,timezone) VALUES(c,zone_name)
     ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
   FOREACH title IN ARRAY ARRAY['Flight A','Flight B'] LOOP
     event:=gen_random_uuid();
     INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,status)
     VALUES(event,c,title,'2099-01-01 12:00Z',100*n,'scheduled');
     SET LOCAL ROLE authenticated;
     FOREACH lang IN ARRAY ARRAY['vi','en','zh-CN','ko','ja','th'] LOOP
       PERFORM public.assistant_publish_faq(c,'switch-'||right(title,1),lang,0,'schedule',
         ARRAY['Price?'],title||' '||(100*n)||' TEST',now()+interval '1 day',event,'2099-01-01 12:00Z');
       IF title='Flight A' THEN
         PERFORM public.assistant_publish_faq(c,'switch-air',lang,0,'transport',
           ARRAY['Giờ chuyến bay?','When is the plane due?','飞机几点到？','비행기 도착 시간은?','飛行機の到着時刻は？','เครื่องบินถึงกี่โมง'],
           lang||' '||(14+n)||':00 UTC+7',now()+interval '1 day');
       END IF;
     END LOOP;
     RESET ROLE;
   END LOOP;
 END LOOP;
 INSERT INTO public.assistant_links(club_id,actor,bot,chat,confirmed_at)
 VALUES(c,'91000000-0000-4000-8000-000000000001',712,81,clock_timestamp());
 SET LOCAL ROLE authenticated;
 IF NOT public.assistant_daily_schedule(c,true) THEN RAISE EXCEPTION 'owner opt-in'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_owner_subscribe(c,713,81,true,100) THEN RAISE EXCEPTION 'owner subscription'; END IF;
 RESET ROLE;
END $$;
