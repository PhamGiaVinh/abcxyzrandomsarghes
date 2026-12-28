-- Rollback: disable assistant_capture_telegram_reach. Preserve historical evidence.
BEGIN;
CREATE FUNCTION public.assistant_snapshot_telegram_reach() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lo timestamptz:=(NEW.report->>'start')::timestamptz;
 hi timestamptz:=(NEW.report->>'endExclusive')::timestamptz;
 reach jsonb;
BEGIN
 -- Direct replies are positive private peers. Count on provider acceptance,
 -- independently of the inbound activity cohort and campaign channel size.
 WITH receipts AS (
   SELECT event_key,row_number() OVER (PARTITION BY chat_id ORDER BY finished_at,event_key) AS ordinal
   FROM public.assistant_replies
   WHERE club_id=NEW.club_id AND state='accepted' AND message_id>0 AND chat_id>0
     AND finished_at>=lo AND finished_at<hi AND queued_at<=finished_at
 ), posts AS (
   SELECT DISTINCT s.post_id FROM public.post_channel_status s
   JOIN public.marketing_posts p ON p.id=s.post_id AND p.club_id=s.club_id
   WHERE s.club_id=NEW.club_id AND s.channel::text='telegram' AND s.status='sent'
     AND s.sent_at>=lo AND s.sent_at<hi AND nullif(btrim(s.external_message_id),'') IS NOT NULL
 )
 SELECT jsonb_build_object(
   'privatePeers',coalesce(jsonb_agg(event_key ORDER BY event_key) FILTER(WHERE ordinal=1),'[]'),
   'privateReplies',coalesce(jsonb_agg(event_key ORDER BY event_key),'[]'),
   'channelPosts',coalesce((SELECT jsonb_agg(post_id ORDER BY post_id) FROM posts),'[]')
 ) INTO reach FROM receipts;
 NEW.report:=NEW.report||jsonb_build_object('telegramReach',reach);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_snapshot_telegram_reach() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER assistant_capture_telegram_reach BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_snapshot_telegram_reach();
COMMIT;
