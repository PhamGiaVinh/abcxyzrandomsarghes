-- Move synthetic receipt timestamps inside a rolled-back fixture transaction only.
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-3;
 lo timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 accepted uuid; expected jsonb; report jsonb;
BEGIN
 SELECT t.attempt INTO STRICT accepted FROM public.assistant_private_recipients t
 JOIN public.assistant_private_responses r ON r.attempt=t.attempt
 WHERE t.state='accepted' AND t.message_id=701 AND r.reply_id IS NULL AND r.click_update=824;
 IF (SELECT count(*) FROM public.assistant_private_responses)<>1 THEN RAISE EXCEPTION 'reply count'; END IF;
 BEGIN
   DELETE FROM public.assistant_private_responses WHERE attempt=accepted;
   IF public.assistant_private_react(gen_random_uuid(),411,82,701,accepted,825)
     OR public.assistant_private_react(a,412,82,701,accepted,825)
     OR public.assistant_private_react(a,411,82,701,accepted,-1)
     OR has_function_privilege('authenticated','public.assistant_private_react(uuid,bigint,bigint,bigint,uuid,bigint)','EXECUTE')
     OR has_function_privilege('service_role','public.assistant_private_claim_before_reaction(uuid,uuid,bigint)','EXECUTE')
     THEN RAISE EXCEPTION 'reaction scope'; END IF;
   IF NOT public.assistant_private_response(a,411,82,701,702)
     OR public.assistant_private_react(a,411,82,701,accepted,826)
     THEN RAISE EXCEPTION 'click after text'; END IF;
   DELETE FROM public.assistant_private_responses WHERE attempt=accepted;
   UPDATE public.assistant_private_recipients SET finished_at=clock_timestamp()-interval '168 hours' WHERE attempt=accepted;
   IF public.assistant_private_react(a,411,82,701,accepted,827) THEN RAISE EXCEPTION 'expired reaction'; END IF;
   IF public.assistant_private_response(a,411,82,701,702) THEN RAISE EXCEPTION 'expired text counted'; END IF;
   UPDATE public.assistant_private_recipients SET finished_at=clock_timestamp()+interval '1 minute' WHERE attempt=accepted;
   IF public.assistant_private_response(a,411,82,701,702) THEN RAISE EXCEPTION 'future receipt counted'; END IF;
   UPDATE public.assistant_private_recipients SET finished_at=clock_timestamp() WHERE attempt=accepted;
   UPDATE public.assistant_links SET revoked_at=clock_timestamp() WHERE chat=82 AND bot=411;
   IF public.assistant_private_react(a,411,82,701,accepted,828) THEN RAISE EXCEPTION 'unlinked reaction'; END IF;
   RAISE SQLSTATE 'ZX005';
 EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 UPDATE public.assistant_private_recipients SET finished_at=lo WHERE finished_at IS NOT NULL;
 UPDATE public.assistant_private_responses SET recorded_at=lo+interval '1 minute';
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 expected:=jsonb_build_object('accepted',jsonb_build_array(accepted),'accounts',jsonb_build_array(accepted),
   'responded',jsonb_build_array(accepted));
 report:=public.assistant_owner_support(a,d);
 IF report->'privateCampaigns' IS DISTINCT FROM expected OR
   public.assistant_owner_support(a,d) IS DISTINCT FROM report OR
   public.assistant_owner_support(a,d-1)->'privateCampaigns' IS DISTINCT FROM
     '{"accepted":[],"accounts":[],"responded":[]}'::jsonb THEN RAISE EXCEPTION 'private reach mismatch'; END IF;
END $$;
ROLLBACK;

-- Synthetic delivery and reply timestamps only. No sender runs here.
BEGIN;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 owner_id uuid:='91000000-0000-4000-8000-000000000001';
 d date:=current_date-12;
 lo timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 batch1 uuid:=gen_random_uuid(); batch2 uuid:=gen_random_uuid();
 guest uuid; link_id uuid; first_id uuid; second_id uuid; rev uuid;
 later jsonb; final_day jsonb;
 accounts uuid[]:='{}'; replies uuid[]:='{}'; cohort jsonb;
BEGIN
 SELECT b.review INTO STRICT rev FROM public.assistant_private_batches b
 JOIN public.assistant_private_recipients t ON t.batch=b.id
 WHERE b.club_id=a AND b.bot=411 AND t.message_id=701 AND t.state='accepted';
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 INSERT INTO public.assistant_private_batches(id,club_id,post_id,review,owner_id,bot,approved_at)
 VALUES(batch1,a,gen_random_uuid(),rev,owner_id,411,lo),(batch2,a,gen_random_uuid(),rev,owner_id,411,lo);
 FOR i IN 1..320 LOOP
   guest:=gen_random_uuid(); link_id:=gen_random_uuid(); first_id:=gen_random_uuid();
   INSERT INTO auth.users(id) VALUES(guest);
   INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
   VALUES(link_id,a,guest,411,1000+i,lo-interval '1 day');
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',guest::text,true);
   PERFORM public.assistant_marketing_choice(a,link_id,0,true);
   RESET ROLE;
   INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state)
   VALUES(batch1,link_id,1,first_id,lo,1000+i,'accepted');
   accounts:=array_append(accounts,first_id);
   IF i<=80 THEN
     second_id:=gen_random_uuid();
     INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state)
     VALUES(batch2,link_id,1,second_id,lo+interval '1 hour',2000+i,'accepted');
     INSERT INTO public.assistant_private_responses VALUES(second_id,3000+i,lo+interval '2 hours');
     replies:=array_append(replies,second_id);
   ELSIF i<=128 THEN
     replies:=array_append(replies,first_id);
   END IF;
   IF i<=132 THEN
     INSERT INTO public.assistant_private_responses VALUES(first_id,4000+i,
       lo+CASE WHEN i=129 THEN interval '24 hours' WHEN i=130 THEN interval '168 hours'
         WHEN i=131 THEN interval '168 hours' - interval '1 microsecond'
         WHEN i=132 THEN interval '48 hours' ELSE interval '3 hours' END);
   END IF;
 END LOOP;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 cohort:=public.assistant_owner_support(a,d)->'privateCampaigns';
 IF jsonb_array_length(cohort->'accepted') IS DISTINCT FROM 400
 OR cohort->'accounts' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k) FROM unnest(accounts) k)
 OR cohort->'responded' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k) FROM unnest(replies) k)
 OR jsonb_array_length(cohort->'responded')*100 IS DISTINCT FROM 40*jsonb_array_length(cohort->'accounts')
 THEN RAISE EXCEPTION 'private cohort or response attribution mismatch'; END IF;
 later:=public.assistant_owner_support(a,d+1)#>'{privateFollowup,0}';
 final_day:=public.assistant_owner_support(a,d+7)#>'{privateFollowup,0}';
 IF later->'complete' IS DISTINCT FROM 'false'::jsonb OR later->>'day' IS DISTINCT FROM d::text
 OR later->'accounts' IS DISTINCT FROM cohort->'accounts'
 OR later->'accepted' IS DISTINCT FROM cohort->'accepted'
 OR later->'responded' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k) FROM unnest(replies||accounts[129]) k)
 OR final_day->'complete' IS DISTINCT FROM 'true'::jsonb
 OR final_day->'responded' IS DISTINCT FROM (SELECT jsonb_agg(k ORDER BY k)
   FROM unnest(replies||ARRAY[accounts[129],accounts[131],accounts[132]]) k)
 OR public.assistant_owner_support(a,d)->'privateCampaigns' IS DISTINCT FROM cohort
 OR public.assistant_owner_support(a,d+9)->'privateFollowup' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'private followup cutoff, attribution or maturity'; END IF;
END $$;
ROLLBACK;
