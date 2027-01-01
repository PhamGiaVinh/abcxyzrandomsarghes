\i tests/assistant/handoff.pg17.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
INSERT INTO public.club_settings(club_id,timezone) VALUES
 ('92000000-0000-4000-8000-000000000001','Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
\i supabase/pending-migrations/20270129000013_assistant_owner_support.sql
\i supabase/pending-migrations/20270129000118_assistant_assignment_history.sql
\i supabase/pending-migrations/20270129000014_assistant_activity.sql
\i supabase/pending-migrations/20270129000015_assistant_feedback.sql
\i supabase/pending-migrations/20270129000068_assistant_quality.sql
\i supabase/pending-migrations/20270129000069_assistant_faq_review.sql
\i supabase/pending-migrations/20270129000075_assistant_feedback_invitation.sql
\i supabase/pending-migrations/20270129000076_assistant_invitation_cohort.sql
\i supabase/pending-migrations/20270129000077_assistant_timing.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 d date:=current_date-4; start_at timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 r jsonb; t uuid; agent uuid:='91000000-0000-4000-8000-000000000002';
BEGIN
 SELECT id INTO STRICT t FROM public.assistant_support_cases WHERE decision_key='422:2';
 UPDATE public.assistant_support_cases SET opened_at=start_at WHERE id=t;
 UPDATE public.assistant_support_cases SET opened_at=start_at-interval '1 day',closed_at=start_at+interval '2 hours' WHERE decision_key='411:2';
 UPDATE public.assistant_staff_outbox SET queued_at=start_at,claimed_at=start_at,finished_at=start_at+interval '1 minute' WHERE state='unknown';
 INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
 VALUES(t,agent,'take',start_at+interval '1 hour'),(t,agent,'return',start_at+interval '23 hours');
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 VALUES ('882:1',a,51,'vi','[{"id":"hours","version":1}]',false,'accepted',start_at,start_at+interval '2 seconds',1),
 ('882:2',a,51,'vi','[]',true,'accepted',start_at,start_at+interval '3 seconds',2),
 ('882:3',a,52,'en','[]',true,'accepted',start_at,start_at+interval '1 day',3),
 ('882:4',a,53,'vi','[]',true,'queued',start_at+interval '1 day',NULL,NULL),
 ('883:5',b,54,'vi','[]',true,'queued',start_at,NULL,NULL);
 SET LOCAL ROLE service_role;
 IF public.assistant_feedback(a,882,52,1,'yes') OR public.assistant_feedback(b,882,51,1,'yes')
 OR public.assistant_feedback(a,882,51,2,'yes') THEN RAISE EXCEPTION 'wrong receipt'; END IF;
 IF NOT public.assistant_feedback(a,882,51,1,'yes') OR NOT public.assistant_feedback(a,882,51,1,'4') THEN RAISE EXCEPTION 'missing vote'; END IF;
 IF public.assistant_feedback(a,882,51,1,'no') OR public.assistant_feedback(a,882,51,1,'5') THEN RAISE EXCEPTION 'vote changed'; END IF;
 RESET ROLE;
 UPDATE public.assistant_feedback_events SET received_at=start_at+interval '1 hour';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
 PERFORM public.assistant_owner_support(a,d);
 RAISE EXCEPTION 'cashier read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN
 PERFORM public.assistant_owner_support(b,d);
 RAISE EXCEPTION 'missing zone'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
 PERFORM public.assistant_owner_support(a,current_date+1);
 RAISE EXCEPTION 'future'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.assistant_owner_support(a,d);
 IF (r#>>'{timing,take}')::numeric IS DISTINCT FROM 3600 OR (r#>>'{timing,close}')::numeric IS DISTINCT FROM 93600
 OR r#>'{timing,reply}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'timing cutoff'; END IF;
 IF r#>'{invitations,unknown}' IS DISTINCT FROM '["882:1"]'::jsonb OR r#>'{invitations,sent}' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'legacy denominator'; END IF;
 IF r->'quality' IS DISTINCT FROM '{"vi":{"answers":1,"offers":1,"clarifications":0,"resolved":1,"unresolved":0,"medianMs":2500,"timed":2,"events":["882:1","882:2"]}}'::jsonb THEN RAISE EXCEPTION 'quality scope or timing'; END IF;
 IF r->'feedback' IS DISTINCT FROM '{"resolved":["882:1"],"unresolved":[],"ratings":{"882:1":4},"csat":4}'::jsonb THEN RAISE EXCEPTION 'feedback'; END IF;
 IF r->'activity' IS DISTINCT FROM '{"contacts":["882:1","882:3"],"answers":["882:1"],"offers":["882:2"],"clarifications":[],"decisions":[],"unconfirmed":["882:3"]}'::jsonb THEN RAISE EXCEPTION 'activity scope or receipt boundary'; END IF;
 IF r IS NULL OR NOT (r @> '{"opened":1,"closed":1,"backlog":1,"waiting":1,"assigned":0,"oldestWaitingSeconds":3600}'::jsonb)
 OR r->'sources'->'opened' IS DISTINCT FROM jsonb_build_array(t)
 OR jsonb_array_length(r->'sources'->'uncertainStaff')<1
 OR r->>'uncertainStaff' IS NULL OR r::text LIKE '%chat_id%' THEN RAISE EXCEPTION 'support counts'; END IF;
 IF (public.assistant_owner_support(a,d-1)->>'opened')::int IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'cutoff'; END IF;
 PERFORM public.assistant_case_action(a,t,'take');
 IF public.assistant_owner_support(a,d) IS DISTINCT FROM r THEN RAISE EXCEPTION 'snapshot drift'; END IF;
 IF has_table_privilege('authenticated','public.assistant_owner_support_days','SELECT') THEN RAISE EXCEPTION 'table access'; END IF;
END $$;
SELECT 'PASS owner-only support snapshot, missing zone, cutoff, backlog, uncertainty and source IDs';
\i supabase/pending-migrations/20270129000070_assistant_answer_reviews.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-2;
 t timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'; r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 INSERT INTO public.assistant_faq_versions(club_id,article_id,locale,revision,approved_by,approved_at,topic,questions,answer,expires_at)
 SELECT a,'airport-review','vi',n,auth.uid(),t-interval '1 day','transport',ARRAY['ride'],'fixture',now()+interval '1 day'
 FROM generate_series(1,2) n;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id)
 SELECT '889:'||n,a,56,'vi','[{"id":"airport-review","version":1},{"id":"airport-review","version":1}]',
 false,'accepted',t-interval '1 hour',t-interval '30 minutes',n FROM generate_series(1,3) n;
 UPDATE public.assistant_replies SET feedback_invited=true WHERE event_key IN ('889:1','889:2','889:3');
 INSERT INTO public.assistant_feedback_events SELECT '889:'||n,'resolution',0,
 CASE WHEN n=3 THEN t+interval '1 day' ELSE t END FROM generate_series(1,3) n;
 SET LOCAL ROLE authenticated;
 r:=public.assistant_owner_support(a,d);
 IF r->'faqReview' IS DISTINCT FROM '[{"article_id":"airport-review","revision":1,"locale":"vi","topic":"transport","events":["889:1","889:2"]}]'::jsonb
 THEN RAISE EXCEPTION 'faq review attribution'; END IF;
 IF r#>'{invitations,unresolved}' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'late response in wrong cohort'; END IF;
 IF public.assistant_review_answer(a,'889:1',NULL)#>>'{articles,0,version}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'wrong revision'; END IF;
 IF public.assistant_review_answer(a,'889:1','incorrect')->>'verdict' IS DISTINCT FROM 'incorrect'
 THEN RAISE EXCEPTION 'decision'; END IF;
 IF public.assistant_review_answer(a,'889:1','incorrect') IS DISTINCT FROM public.assistant_review_answer(a,'889:1',NULL)
 OR public.assistant_owner_support(a,d) IS DISTINCT FROM r THEN RAISE EXCEPTION 'replay drift'; END IF;
 BEGIN PERFORM public.assistant_review_answer(a,'889:1','correct'); RAISE EXCEPTION 'overwrite';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.assistant_review_answer(a,'882:2','incorrect'); RAISE EXCEPTION 'offer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN PERFORM public.assistant_review_answer(a,'889:2','incorrect'); RAISE EXCEPTION 'staff';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT 'PASS late feedback, original FAQ revision, duplicate reference and cutoff';
ROLLBACK;
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=current_date-2;
 t timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'; r jsonb;
BEGIN
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff,state,queued_at,finished_at,message_id,feedback_invited)
 SELECT '886:'||n,a,56,'vi','[{"id":"hours","version":1}]',false,'accepted',t-interval '1 minute',t,n,true FROM generate_series(1,3) n;
 INSERT INTO public.assistant_feedback_events VALUES ('886:1','resolution',1,t),('886:1','rating',4,t),
 ('886:2','resolution',0,t),('886:3','rating',5,t+interval '1 day');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 r:=public.assistant_owner_support(a,d);
 IF r->'invitations' IS DISTINCT FROM '{"sent":["886:1","886:2","886:3"],"unknown":[],"confirmed":["886:1"],"unresolved":["886:2"],"rated":["886:1"]}'::jsonb
 THEN RAISE EXCEPTION 'invite cohort'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS invitation receipt cohort, independent ratings and resolution, cutoff and legacy exclusion';
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; d date:=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-3;
 t timestamptz:=(d+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'; r jsonb; ticket uuid; receipt uuid:=gen_random_uuid();
BEGIN
 UPDATE public.assistant_support_cases SET opened_at=t WHERE decision_key='422:2' RETURNING id INTO STRICT ticket;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 SELECT gen_random_uuid(),ticket,gen_random_uuid(),t,'accepted',t+interval '1 day',2;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_support(a,d)#>'{timing,reply}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'cutoff'; END IF;
 UPDATE public.assistant_support_cases SET opened_at=t+interval '1 day' WHERE id=ticket;
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor,queued_at,state,finished_at,message_id)
 SELECT receipt,ticket,gen_random_uuid(),t+interval '1 day','accepted',t+interval '1 day 61 seconds',3;
 r:=public.assistant_owner_support(a,d+1);
 IF (r#>>'{timing,reply}')::numeric IS DISTINCT FROM 61 OR r#>>'{timing,cases,0,request_id}' IS DISTINCT FROM receipt::text
 THEN RAISE EXCEPTION 'reply attribution'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS timing cohort, cutoff and accepted staff receipt';
-- Downstream fixtures still install their own subset of migrations.
\if :{?current_handoff}
\i supabase/pending-migrations/20270129000145_assistant_case_categories.sql
\i supabase/pending-migrations/20270129000147_assistant_staff_assignment.sql
\i supabase/pending-migrations/20270129000148_assistant_handoff_revision.sql
\i supabase/pending-migrations/20270130000036_assistant_case_revision_order.sql
\endif
\i tests/assistant/tenant-access.pg17.sql
\i tests/assistant/owner-boundaries.pg17.sql
\i tests/assistant/telegram-reach.pg17.sql
