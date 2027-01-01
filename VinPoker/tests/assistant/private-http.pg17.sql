\i supabase/pending-migrations/20270129000011_assistant_identity.sql
\i supabase/pending-migrations/20270129000084_assistant_marketing_choices.sql
\i supabase/pending-migrations/20270130000089_assistant_marketing_conflict.sql
\i supabase/pending-migrations/20270129000111_assistant_private_recipients.sql
\i supabase/pending-migrations/20270129000086_assistant_private_schedule.sql
\i supabase/pending-migrations/20270129000126_assistant_private_authorize.sql
\i supabase/pending-migrations/20270129000087_assistant_private_responses.sql
\i supabase/pending-migrations/20270129000003_assistant_reply_outbox.sql
\i supabase/pending-migrations/20270129000004_assistant_reply_context.sql
\i supabase/pending-migrations/20270129000005_assistant_clarifications.sql
\i supabase/pending-migrations/20270129000006_assistant_pending_question.sql
\i supabase/pending-migrations/20270129000007_assistant_club_calendar.sql
\i supabase/pending-migrations/20270129000136_assistant_request_intake.sql
\i supabase/pending-migrations/20270129000008_assistant_support_consent.sql
\i supabase/pending-migrations/20270129000009_assistant_support_handoff.sql
\i supabase/pending-migrations/20270129000010_assistant_staff_replies.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/pending-migrations/20270129000013_assistant_owner_support.sql
\i supabase/pending-migrations/20270129000014_assistant_activity.sql
\i supabase/pending-migrations/20270129000088_assistant_private_campaign_digest.sql
\i supabase/pending-migrations/20270129000150_assistant_private_followup.sql
\i supabase/pending-migrations/20270129000152_assistant_private_reaction.sql
\i supabase/pending-migrations/20270129000153_assistant_private_response_consent.sql
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub',
   nullif(current_setting('request.jwt.claim.sub',true),''))::uuid
$$;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000001'; v uuid:='91000000-0000-4000-8000-000000000002';
 x uuid:='93000000-0000-4000-8000-000000000001'; y uuid:='93000000-0000-4000-8000-000000000002';
 rev uuid; preview jsonb; guest uuid; link_id uuid;
BEGIN
 SELECT id INTO STRICT rev FROM public.assistant_campaign_reviews
 WHERE post_id=current_setting('test.post')::uuid AND approved_at IS NOT NULL;
 INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
 VALUES(x,a,u,411,81,now()),(y,a,v,411,82,now());
 FOR i IN 3..6 LOOP
   guest:=CASE WHEN i=6 THEN '91000000-0000-4000-8000-000000000086'::uuid ELSE gen_random_uuid() END;
   link_id:=('93000000-0000-4000-8000-00000000000'||i)::uuid;
   INSERT INTO auth.users(id) VALUES(guest);
   INSERT INTO public.assistant_links(id,club_id,actor,bot,chat,confirmed_at)
   VALUES(link_id,a,guest,411,80+i,now());
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claim.sub',guest::text,true);
   PERFORM public.assistant_marketing_choice(a,link_id,0,true);
   RESET ROLE;
 END LOOP;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 PERFORM public.assistant_marketing_choice(a,y,0,true);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM public.assistant_marketing_choice(a,x,0,true);
 -- Reject retryable conflicts before starting PostgREST.
 BEGIN
   PERFORM public.assistant_marketing_choice(a,x,0,false);
   RAISE EXCEPTION 'accepted stale marketing choice';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
 END;
 preview:=public.assistant_private_preview(a,rev,411);
 PERFORM set_config('request.jwt.claim.sub',v::text,true);
 IF public.assistant_private_approve_reaction(a,(preview->>'batch')::uuid)
 THEN RAISE EXCEPTION 'non-owner approved reaction'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 BEGIN
   IF public.assistant_private_approve(a,(preview->>'batch')::uuid) IS NOT TRUE OR
     public.assistant_private_approve_reaction(a,(preview->>'batch')::uuid) IS NOT FALSE
   THEN RAISE EXCEPTION 'changed plain approval'; END IF;
   RAISE SQLSTATE 'ZX005';
 EXCEPTION WHEN SQLSTATE 'ZX005' THEN NULL; END;
 IF preview->>'recipients' IS DISTINCT FROM '6' OR
 public.assistant_private_approve_reaction(a,(preview->>'batch')::uuid) IS NOT TRUE OR
 public.assistant_private_approve_reaction(a,(preview->>'batch')::uuid) IS NOT TRUE THEN
   RAISE EXCEPTION 'private audience or approval';
 END IF;
END $$;
\i supabase/pending-migrations/20270129000131_assistant_private_stop.sql
\i supabase/pending-migrations/20270129000132_assistant_private_stop_result.sql
BEGIN;
DO $$
DECLARE b public.assistant_private_batches; first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO STRICT b FROM public.assistant_private_batches;
 UPDATE public.assistant_private_recipients SET state='sending',claimed_at=now(),
 attempt=CASE WHEN right(binding::text,1)='1' THEN first_id ELSE second_id END,
 authorized_at=CASE WHEN right(binding::text,1)='1' THEN now() END
 WHERE batch=b.id AND right(binding::text,1) IN ('1','2');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 BEGIN PERFORM public.assistant_private_stop(b.club_id,b.id); RAISE EXCEPTION 'wrong owner';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',b.owner_id::text,true);
 BEGIN PERFORM public.assistant_private_stop(gen_random_uuid(),b.id); RAISE EXCEPTION 'wrong club';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.assistant_private_stop(b.club_id,b.id);
 PERFORM public.assistant_private_stop(b.club_id,b.id);
 IF public.assistant_private_summary(b.club_id,b.id)->>'stopped' IS DISTINCT FROM '5'
 THEN RAISE EXCEPTION 'stop replay'; END IF;
 RESET ROLE;
 IF public.assistant_private_authorize(b.club_id,b.bot,second_id,82,'test') IS DISTINCT FROM false
 OR public.assistant_private_authorize(b.club_id,b.bot,second_id,81,'test') IS NOT NULL
 OR public.assistant_private_authorize(b.club_id,b.bot+1,second_id,82,'test') IS NOT NULL
 OR public.assistant_private_authorize(gen_random_uuid(),b.bot,second_id,82,'test') IS NOT NULL
 OR public.assistant_private_authorize(b.club_id,b.bot,gen_random_uuid(),82,'test') IS NOT NULL
 OR has_function_privilege('service_role','public.assistant_private_authorize_before_stop(uuid,bigint,uuid,bigint,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.assistant_private_authorize(uuid,bigint,uuid,bigint,text)','EXECUTE')
 OR public.assistant_private_claim(b.club_id,b.id,b.bot) IS NOT NULL
 OR (SELECT count(*) FROM public.assistant_private_recipients WHERE batch=b.id AND state='suppressed')<>5
 OR NOT EXISTS(SELECT FROM public.assistant_private_recipients WHERE attempt=first_id AND state='sending')
 OR NOT EXISTS(SELECT FROM public.assistant_private_stops WHERE batch=b.id AND actor=b.owner_id AND suppressed=5)
 THEN RAISE EXCEPTION 'wrong recipient states'; END IF;
END $$;
ROLLBACK;
