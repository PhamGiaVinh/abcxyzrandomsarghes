-- Test-only paired receipts. Both accounts respond, one responds to two campaigns.
CREATE FUNCTION pg_temp.seed_owner_responses(p_club uuid,first_link uuid,second_link uuid,hi timestamptz)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE review_id uuid; post uuid; batch_id uuid; owner_id uuid; reviewer_id uuid:='91000000-0000-4000-8000-000000000002';
  sent_at timestamptz:=hi-interval '7 hours'; attempt_id uuid; recipient uuid;
BEGIN
 IF current_database()<>'vinpoker_ops_ai_archive' OR current_user<>'postgres'
   OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>56483
   OR EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_net','pg_cron'))
 THEN RAISE EXCEPTION 'isolated archive required'; END IF;
 SELECT c.owner_id INTO STRICT owner_id FROM public.clubs c WHERE c.id=p_club;
 INSERT INTO public.assistant_marketing_choices(binding,revision,enabled,notice_version,decided_at)
 VALUES(first_link,1,true,1,sent_at-interval '30 minutes'),(second_link,1,true,1,sent_at-interval '30 minutes');
 FOR i IN 1..2 LOOP
   post:=gen_random_uuid();
   INSERT INTO public.assistant_campaign_reviews(post_id,club_id,reviewer,snapshot,revision,send_at,created_at,expires_at,approved_at)
   VALUES(post,p_club,reviewer_id,'{}',sent_at-interval '2 hours',sent_at,sent_at-interval '1 hour',hi,sent_at-interval '10 minutes')
   RETURNING id INTO review_id;
   INSERT INTO public.assistant_private_batches(club_id,post_id,review,owner_id,bot,created_at,approved_at)
   VALUES(p_club,post,review_id,owner_id,721,sent_at-interval '5 minutes',sent_at-interval '1 minute')
   RETURNING id INTO batch_id;
   FOREACH recipient IN ARRAY ARRAY[first_link,second_link] LOOP
     IF i=2 AND recipient=second_link THEN CONTINUE; END IF;
     attempt_id:=gen_random_uuid();
     INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state)
       VALUES(batch_id,recipient,1,attempt_id,sent_at+i*interval '1 minute',1800+i,'accepted');
     INSERT INTO public.assistant_private_responses(attempt,reply_id,recorded_at)
       VALUES(attempt_id,1900+i,hi-CASE WHEN i=2 THEN interval '4 hours' ELSE interval '6 hours' END);
   END LOOP;
 END LOOP;
END $$;
