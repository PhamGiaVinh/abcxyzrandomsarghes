-- Empty, schema-only PG17 clone. No external requests, scheduled jobs or production data.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 OR EXISTS(SELECT FROM public.clubs) THEN RAISE EXCEPTION 'empty local archive required'; END IF;
END $$;
CREATE SCHEMA vault;
CREATE VIEW vault.decrypted_secrets AS SELECT NULL::text AS name,NULL::text AS decrypted_secret WHERE false;
CREATE SCHEMA IF NOT EXISTS net;
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}',params jsonb DEFAULT '{}',
 headers jsonb DEFAULT '{}',timeout_milliseconds integer DEFAULT 1000)
 RETURNS bigint LANGUAGE sql AS 'SELECT 1::bigint';
-- PostgREST 14 populates request.jwt.claims. Preserve direct SQL test identities too.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $auth$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$auth$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 owner_a uuid:='91000000-0000-4000-8000-000000000001'; owner_b uuid:='91000000-0000-4000-8000-000000000003';
 agent uuid:='91000000-0000-4000-8000-000000000002'; zone_name text; old_ticket uuid; cutoff timestamptz;
BEGIN
 INSERT INTO auth.users(id) VALUES(owner_a),(agent),(owner_b);
 INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES
 (a,owner_a,'AI TEST A','TEST','approved'),(b,owner_b,'AI TEST B','TEST','approved');
 SELECT name INTO STRICT zone_name FROM pg_timezone_names WHERE name LIKE 'Etc/GMT%'
 AND extract(hour FROM statement_timestamp() AT TIME ZONE name) BETWEEN 9 AND 16 LIMIT 1;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,zone_name),(b,zone_name)
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 -- Same day, distinct V1 totals. Only the owning account may read each artifact.
 INSERT INTO public.owner_daily_digest_reports(artifact_id,event_id,club_id,business_date,generated_at,
   expires_at,freshness_state,money_state,registrations,attendance,entries,staff_count,
   rake_retained_vnd,fnb_net_revenue_vnd,pending_liabilities_vnd,payroll_provisional_vnd,content_sha256)
 SELECT gen_random_uuid(),gen_random_uuid(),id,(now() AT TIME ZONE zone_name)::date-1,now(),
   now()+interval '1 day','FRESH','PROVISIONAL',CASE WHEN id=a THEN 137 ELSE 283 END,91,96,6,
   200000,120000,0,50000,encode(sha256(id::text::bytea),'hex') FROM public.clubs WHERE id IN (a,b);
 INSERT INTO public.club_cashiers(club_id,user_id) VALUES(a,agent);
 IF public.assistant_digest_payout_due(a) IS NOT NULL THEN RAISE EXCEPTION 'missing payout became zero'; END IF;
 DECLARE tour uuid:=gen_random_uuid();
 BEGIN
   INSERT INTO public.tournaments(id,club_id,name,start_time,buy_in,live_status)
     VALUES(tour,a,'TEST payout',now()-interval '10 days',100000,'finished');
   INSERT INTO public.tournament_entries(tournament_id,player_id,entry_no,status,finished_place)
     VALUES(tour,owner_a,1,'finished',1),(tour,agent,1,'finished',2);
   INSERT INTO public.tournament_prizes(tournament_id,position,percentage,amount)
     VALUES(tour,1,60,600000),(tour,2,40,400000);
   IF public.assistant_digest_payout_due(a) IS NOT NULL THEN RAISE EXCEPTION 'unapplied payout'; END IF;
   INSERT INTO public.tournament_payout_runs(tournament_id,status,entries_snapshot,buy_in_snapshot,prize_pool_snapshot,
     effective_floor,itm_percent,archetype,min_cash_x,rounding_unit,itm_places,source)
     VALUES(tour,'applied',10,100000,1000000,0,20,'DAILY',1,1000,2,'close');
   IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 1000000 THEN RAISE EXCEPTION 'payout total'; END IF;
   INSERT INTO public.tournament_prize_payments(tournament_id,club_id,finished_place,prize_amount,status)
     VALUES(tour,a,1,600000,'paid'),(tour,a,2,400000,'returned');
   IF public.assistant_digest_payout_due(a) IS DISTINCT FROM 400000 OR public.assistant_digest_payout_due(b) IS NOT NULL
   THEN RAISE EXCEPTION 'payout tenant or return'; END IF;
 END;
 IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'missing payroll became zero'; END IF;
 DECLARE period uuid:=gen_random_uuid(); dealer uuid:=gen_random_uuid();
 BEGIN
   INSERT INTO public.dealers(id,club_id,user_id,full_name,status)
     VALUES(dealer,a,NULL,'TEST private dealer','active');
   INSERT INTO public.payroll_periods(id,club_id,period_year,period_month,period_start,period_end,status,locked_at,payment_prepared_at)
     VALUES(period,a,2026,11,'2026-11-01','2026-11-30','payment_prepared',now(),now());
   INSERT INTO public.dealer_payroll(dealer_id,club_id,period_id,employment_type,net_pay_vnd)
     VALUES(dealer,a,period,'full_time',450000);
   IF public.assistant_digest_dealer_due(a) IS NOT NULL THEN RAISE EXCEPTION 'missing receipt accepted'; END IF;
   INSERT INTO public.payment_records(period_id,club_id,total_net_vnd,dealer_count,prepared_by)
     VALUES(period,a,450000,1,owner_a);
   IF public.assistant_digest_dealer_due(a) IS DISTINCT FROM 450000 OR public.assistant_digest_dealer_due(b) IS NOT NULL
     THEN RAISE EXCEPTION 'payroll amount or tenant drift'; END IF;
 END;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_a::text,true);
 IF public.get_latest_owner_daily_digest_artifact(a)#>>'{content_payload,metrics,registrations}' IS DISTINCT FROM '137'
 OR public.get_latest_owner_daily_digest_artifact(b) IS NOT NULL THEN RAISE EXCEPTION 'owner_a V1 isolation'; END IF;
 PERFORM public.assistant_set_agent(a,agent,true);
 IF (SELECT array_agg(club_id) FROM public.list_owner_daily_digest_clubs()) IS DISTINCT FROM ARRAY[a]
 THEN RAISE EXCEPTION 'owner A scope'; END IF;
 PERFORM set_config('request.jwt.claim.sub',owner_b::text,true);
 IF public.get_latest_owner_daily_digest_artifact(b)#>>'{content_payload,metrics,registrations}' IS DISTINCT FROM '283'
 OR public.get_latest_owner_daily_digest_artifact(a) IS NOT NULL THEN RAISE EXCEPTION 'owner_b V1 isolation'; END IF;
 IF (SELECT array_agg(club_id) FROM public.list_owner_daily_digest_clubs()) IS DISTINCT FROM ARRAY[b]
 THEN RAISE EXCEPTION 'owner B scope'; END IF;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.get_latest_owner_daily_digest_artifact(a) IS NOT NULL
 OR public.get_latest_owner_daily_digest_artifact(b) IS NOT NULL THEN RAISE EXCEPTION 'agent V1 isolation'; END IF;
 IF EXISTS(SELECT FROM public.list_owner_daily_digest_clubs()) THEN RAISE EXCEPTION 'cashier granted digest'; END IF;
 RESET ROLE;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:1',a,82,'vi','[]',true,'accepted',10,now()-interval '3 days',now()-interval '3 days');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at,offer_key,support_outcome)
 VALUES('422:2',a,82,'vi','[]',false,'accepted',12,now()-interval '3 days',now()-interval '3 days','422:1','waiting');
 INSERT INTO public.assistant_support_cases(club_id,bot_id,chat_id,offer_key,decision_key,opened_at)
 VALUES(a,422,82,'422:1','422:2',now()-interval '3 days') RETURNING id INTO old_ticket;
 -- Queue activity may include unconfirmed replies. Never count them as accepted.
 cutoff:=((now() AT TIME ZONE zone_name)::date+time '06:00') AT TIME ZONE zone_name;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,message_id,queued_at,finished_at)
 VALUES('422:11',a,902,'vi','[]',true,'accepted',25,cutoff-interval '1 minute',cutoff),
       ('422:12',a,903,'vi','[]',true,'unknown',NULL,cutoff-interval '2 minutes',cutoff-interval '1 minute'),
       ('422:13',a,904,'vi','[]',true,'queued',NULL,cutoff-interval '2 minutes',NULL),
       ('423:14',b,903,'vi','[]',true,'accepted',26,cutoff-interval '2 minutes',cutoff-interval '1 minute');
 -- Two historical bindings for one account and one for a second account.
 WITH links AS (
   INSERT INTO public.assistant_links(club_id,actor,bot,chat,created_at,confirmed_at,revoked_at)
   SELECT a,CASE WHEN n=3 THEN owner_a ELSE agent END,721,CASE WHEN n=1 THEN 9489 ELSE 900+n END,
     now()-interval '25 hours'+n*interval '5 minutes',now()-interval '25 hours'+n*interval '5 minutes',
     now()-interval '25 hours'+n*interval '5 minutes'+interval '4 minutes'
   FROM generate_series(1,3) n RETURNING id,chat,confirmed_at
 )
 INSERT INTO public.assistant_lookup_receipts(club_id,binding,bot,update_id,message_id,kind,recorded_at)
 SELECT a,id,721,chat,chat+100,CASE chat WHEN 9489 THEN 'ticket' WHEN 902 THEN 'food' ELSE 'journey' END,
   confirmed_at+interval '1 minute' FROM links;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_case_action(a,old_ticket,'take','0');
END $$;
COMMIT;
SELECT 'PASS archived digest scope for two separate owners and one excluded cashier';
