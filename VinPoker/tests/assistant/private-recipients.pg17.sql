\i supabase/migrations/20270129000011_assistant_identity.sql
\i supabase/migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/migrations/20270129000085_assistant_private_recipients.sql
\i supabase/migrations/20270129000086_assistant_private_schedule.sql
\i supabase/migrations/20270129000087_assistant_private_responses.sql
\i supabase/migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/migrations/20270129000004_assistant_reply_context.sql
\i supabase/migrations/20270129000005_assistant_clarifications.sql
\i supabase/migrations/20270129000006_assistant_pending_question.sql
\i supabase/migrations/20270129000007_assistant_club_calendar.sql
\i supabase/migrations/20270129000008_assistant_support_consent.sql
\i supabase/migrations/20270129000009_assistant_support_handoff.sql
\i supabase/migrations/20270129000010_assistant_staff_replies.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/migrations/20270129000013_assistant_owner_support.sql
\i supabase/migrations/20270129000014_assistant_activity.sql
\i supabase/migrations/20270129000088_assistant_private_campaign_digest.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; v uuid:='91000000-0000-4000-8000-000000000002';
 rev uuid; x uuid:=gen_random_uuid(); y uuid:=gen_random_uuid(); preview jsonb; bid uuid; job jsonb; token uuid; due timestamptz; other uuid:=gen_random_uuid(); second_token uuid:=gen_random_uuid(); d date:=current_date-7; lo timestamptz;
BEGIN
 SELECT id INTO STRICT rev FROM public.assistant_campaign_reviews WHERE post_id=current_setting('test.post')::uuid AND approved_at IS NOT NULL;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at) VALUES(x,a,u,411,81,now()),(y,a,v,411,82,now());
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 PERFORM public.assistant_marketing_choice(a,y,0,true);
 BEGIN PERFORM public.assistant_private_preview(a,rev,411); RAISE EXCEPTION 'foreign approval';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,x,0,true);
 preview:=public.assistant_private_preview(a,rev,411);
 bid:=(preview->>'batch')::uuid;
 IF preview->>'recipients' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'audience'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_private_claim_due(a,411) IS NOT NULL THEN RAISE EXCEPTION 'unapproved'; END IF;
 SET LOCAL ROLE authenticated;
 IF NOT public.assistant_private_approve(a,bid) THEN RAISE EXCEPTION 'approval'; END IF;
 PERFORM public.assistant_marketing_choice(a,x,1,false);
 SET LOCAL ROLE service_role;
 RESET ROLE;
 SELECT send_at INTO STRICT due FROM public.assistant_campaign_reviews WHERE id=rev;
 IF EXISTS(SELECT FROM public.assistant_private_due(a,411,due-interval '1 microsecond'))
 OR EXISTS(SELECT FROM public.assistant_private_due(a,411,due+interval '24 hours'))
 OR NOT EXISTS(SELECT FROM public.assistant_private_due(a,411,due) t WHERE t=bid)
 OR NOT EXISTS(SELECT FROM public.assistant_private_due(a,411,due+interval '24 hours'-interval '1 microsecond') t WHERE t=bid)
 THEN RAISE EXCEPTION 'schedule boundaries'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_private_claim_due(a,412) IS NOT NULL THEN RAISE EXCEPTION 'wrong bot'; END IF;
 FOR i IN 1..2 LOOP
   job:=public.assistant_private_claim_due(a,411);
   IF job->>'suppressed'='true' THEN CONTINUE; END IF;
   IF job->>'chat' IS DISTINCT FROM '82' OR job->>'body' IS DISTINCT FROM 'final' THEN RAISE EXCEPTION 'wrong recipient %',job; END IF;
   token:=(job->>'attempt')::uuid;
 END LOOP;
 IF token IS NULL OR public.assistant_private_claim_due(a,411) IS NOT NULL OR public.assistant_private_claim(a,bid,411) IS NOT NULL THEN RAISE EXCEPTION 'repeat'; END IF;
 FOREACH job IN ARRAY ARRAY['"failed"'::jsonb,'"unknown"'::jsonb] LOOP
   BEGIN
     IF NOT public.assistant_private_finish(a,token,job#>>'{}',NULL) OR public.assistant_private_claim(a,bid,411) IS NOT NULL
     THEN RAISE EXCEPTION 'retry'; END IF;
     RAISE SQLSTATE 'ZX005';
   EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 END LOOP;
 IF NOT public.assistant_private_finish(a,token,'accepted',42) OR NOT public.assistant_private_finish(a,token,'accepted',42)
 OR public.assistant_private_finish(a,token,'accepted',43) THEN RAISE EXCEPTION 'receipt'; END IF;
 IF public.assistant_private_response(a,411,81,42,43) OR public.assistant_private_response(a,412,82,42,43)
 OR public.assistant_private_response(a,411,82,41,43) OR public.assistant_private_response(gen_random_uuid(),411,82,42,43)
 OR public.assistant_private_response(a,411,82,42,42) THEN RAISE EXCEPTION 'false campaign response'; END IF;
 IF NOT public.assistant_private_response(a,411,82,42,43) OR NOT public.assistant_private_response(a,411,82,42,43)
 OR NOT public.assistant_private_response(a,411,82,42,44) THEN RAISE EXCEPTION 'direct reply'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_private_summary(a,bid) IS DISTINCT FROM jsonb_build_object('batch',bid,'total',2,'accepted',1,
 'responded',1,'evidence',jsonb_build_array(token)) THEN RAISE EXCEPTION 'duplicate campaign response'; END IF;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 BEGIN PERFORM public.assistant_private_summary(a,bid); RAISE EXCEPTION 'nonowner summary';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_private_recipients WHERE batch=bid AND state='suppressed' AND binding=x)<>1
 THEN RAISE EXCEPTION 'withdrawal'; END IF;
 SET LOCAL ROLE authenticated;
 job:=public.assistant_private_history(a,bid);
 IF jsonb_array_length(job) IS DISTINCT FROM 2 OR (job @> '[{"state":"accepted","message_id":42},{"state":"suppressed"}]') IS NOT TRUE
 OR job::text LIKE '%chat%' OR public.assistant_private_preview(a,rev,411) IS DISTINCT FROM preview
 THEN RAISE EXCEPTION 'history or preview replay'; END IF;
 RESET ROLE;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 lo:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 UPDATE public.assistant_private_recipients SET finished_at=lo WHERE attempt=token;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '24 hours' WHERE attempt=token;
 INSERT INTO public.assistant_private_batches(id,club_id,post_id,review,owner_id,bot,approved_at)
 VALUES(other,a,gen_random_uuid(),rev,u,411,lo);
 INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state)
 VALUES(other,y,1,second_token,lo+interval '1 hour',45,'accepted');
 INSERT INTO public.assistant_private_responses(attempt,reply_id,recorded_at)
 VALUES(second_token,46,lo+interval '2 hours');
 SET LOCAL ROLE authenticated;
 job:=public.assistant_owner_support(a,d)->'privateCampaigns';
 IF job->'accounts' IS DISTINCT FROM jsonb_build_array(token)
 OR job->'responded' IS DISTINCT FROM jsonb_build_array(second_token)
 OR job->'accepted' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k) FROM unnest(ARRAY[token,second_token]) k)
 THEN RAISE EXCEPTION 'campaign cohort %',job; END IF;
 IF public.assistant_owner_support(a,d+1)->'privateCampaigns' IS DISTINCT FROM
 '{"accounts":[],"responded":[],"accepted":[]}'::jsonb THEN RAISE EXCEPTION 'late response leaked'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS private audience, second approval, withdrawal before claim, receipt replay, failed and unknown';
