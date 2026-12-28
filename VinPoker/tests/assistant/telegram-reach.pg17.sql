-- Synthetic marketing contract, isolated from the other owner scenarios.
CREATE TABLE public.marketing_posts(id uuid PRIMARY KEY,club_id uuid);
CREATE TABLE public.post_channel_status(post_id uuid,club_id uuid,channel text,status text,sent_at timestamptz,external_message_id text);
\i supabase/pending-migrations/20270129000083_assistant_telegram_reach.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 d date:='2024-04-01'; lo timestamptz:='2024-03-31 23:00Z'; hi timestamptz:=lo+interval '24 hours';
 ids uuid[]; r jsonb;
BEGIN
 SELECT array_agg(gen_random_uuid()) INTO ids FROM generate_series(1,8);
 INSERT INTO public.marketing_posts SELECT ids[i],CASE WHEN i=7 THEN b ELSE a END FROM generate_series(1,8) i;
 INSERT INTO public.post_channel_status VALUES
 (ids[1],a,'telegram','sent',lo,'123'),(ids[1],a,'telegram','sent',lo,'123'),
 (ids[2],a,'telegram','sent',hi,'124'),(ids[3],a,'telegram','sent',lo,' '),
 (ids[4],a,'telegram','failed',lo,'126'),(ids[5],a,'facebook','sent',lo,'127'),
 (ids[6],b,'telegram','sent',lo,'128'),(ids[7],a,'telegram','sent',lo,'129'),
 (ids[8],a,'telegram','sent',lo-interval '1 microsecond','130');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES ('771:1',a,51,'vi','[]',true,'accepted',lo-interval '1 hour',lo,10),
 ('771:2',a,51,'vi','[]',true,'accepted',lo,lo+interval '1 second',11),
 ('771:3',a,52,'vi','[]',true,'accepted',lo,hi,12),
 ('771:4',a,53,'vi','[]',true,'unknown',lo,lo,NULL),
 ('771:5',b,54,'vi','[]',true,'accepted',lo,lo,13);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.assistant_owner_support(a,d)->'telegramReach';
 IF r IS DISTINCT FROM jsonb_build_object('privatePeers','["771:1"]'::jsonb,'privateReplies','["771:1","771:2"]'::jsonb,
 'channelPosts',jsonb_build_array(ids[1])) THEN RAISE EXCEPTION 'reach mismatch %',r; END IF;
 r:=public.assistant_owner_support(a,d-1)->'telegramReach';
 IF r IS DISTINCT FROM jsonb_build_object('privatePeers','[]'::jsonb,'privateReplies','[]'::jsonb,
 'channelPosts',jsonb_build_array(ids[8])) THEN RAISE EXCEPTION 'post counted as private reach'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS channel-only day, accepted private peers, repeated peer, missing receipt, tenant, cutoff';
