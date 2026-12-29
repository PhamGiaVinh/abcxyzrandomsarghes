\i supabase/pending-migrations/20270129000090_assistant_case_followups.sql
ALTER TABLE public.club_settings ADD COLUMN timezone text;
\i supabase/pending-migrations/20270129000013_assistant_owner_support.sql
\i supabase/pending-migrations/20270129000014_assistant_activity.sql
\i supabase/pending-migrations/20270129000091_assistant_followup_digest.sql
\i supabase/pending-migrations/20270129000092_assistant_transcript_erasure.sql
\i supabase/pending-migrations/20270129000133_assistant_staff_request_roots.sql
\i supabase/pending-migrations/20270129000135_assistant_handoff_evidence.sql
\i supabase/pending-migrations/20270129000015_assistant_feedback.sql
\i supabase/pending-migrations/20270129000073_assistant_work_measurement.sql
\i supabase/pending-migrations/20270129000074_assistant_verified_cases.sql
\i supabase/pending-migrations/20270129000137_assistant_intake_outcomes.sql
-- Only the relink marker from 040 is needed in this isolated CRM fixture.
ALTER TABLE public.assistant_support_cases ADD COLUMN closed_for_relink boolean NOT NULL DEFAULT false;
\i supabase/pending-migrations/20270129000140_assistant_staff_reopen_window.sql
BEGIN;
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001';
 u uuid:='91000000-0000-4000-8000-000000000003'; agent uuid:='91000000-0000-4000-8000-000000000002';
 old_id uuid; new_id uuid; link uuid; v jsonb; stamp timestamptz;
BEGIN
 SELECT id INTO STRICT link FROM public.assistant_links WHERE actor=u AND club_id=a;
 SELECT id INTO STRICT old_id FROM public.assistant_support_cases WHERE decision_key='422:2';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,old_id,'close');
 RESET ROLE;
 SELECT closed_at INTO STRICT stamp FROM public.assistant_support_cases WHERE id=old_id;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_queue_reply(a,'422:101',82,'vi','[]',true);
 v:=public.assistant_claim_reply(a,422);
 PERFORM public.assistant_finish_reply(a,'422:101',(v->>'attempt')::uuid,101);
 PERFORM public.assistant_support_decision(a,'422:102',82,102,101,'vi',true);
 RESET ROLE;
 SELECT id INTO STRICT new_id FROM public.assistant_support_cases WHERE decision_key='422:102';
 SET LOCAL ROLE authenticated;
 IF public.assistant_case_followup(a,link,new_id,old_id) IS NOT NULL THEN RAISE EXCEPTION 'T437 agent'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_case_followup(gen_random_uuid(),link,new_id,old_id) IS NOT NULL THEN RAISE EXCEPTION 'T438 club'; END IF;
 IF public.assistant_case_followup(a,link,new_id,gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'T439 stale'; END IF;
 IF public.assistant_case_followup(a,link,new_id)->>'linked' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'T440 implicit'; END IF;
 v:=public.assistant_case_followup(a,link,new_id,old_id);
 IF v->>'linked' IS DISTINCT FROM 'true' OR public.assistant_case_followup(a,link,new_id,old_id) IS DISTINCT FROM v
 THEN RAISE EXCEPTION 'T441 replay'; END IF;
 IF public.assistant_my_sharing(a,link)->>'shared' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'T442 consent'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=old_id AND state='closed' AND closed_at=stamp)
 OR (SELECT count(*) FROM public.assistant_case_followups)<>1 THEN RAISE EXCEPTION 'T443 history'; END IF;
 DECLARE rid uuid:=gen_random_uuid();
 BEGIN
 INSERT INTO public.assistant_case_inbound(event_key,case_id) VALUES('422:901',old_id),('422:902',new_id);
 INSERT INTO public.assistant_case_content VALUES('422:901','old'),('422:902','keep');
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor) VALUES(rid,old_id,agent);
 INSERT INTO public.assistant_staff_content VALUES(rid,'reply');
 SET LOCAL ROLE authenticated;
 IF public.assistant_erase_transcript(a,link,new_id) THEN RAISE EXCEPTION 'T451 active'; END IF;
 IF public.assistant_erase_transcript(a,link,old_id) THEN RAISE EXCEPTION 'T452 queued'; END IF;
 RESET ROLE;
 UPDATE public.assistant_staff_outbox SET state='sending' WHERE request_id=rid;
 IF public.assistant_erase_transcript(a,link,old_id) THEN RAISE EXCEPTION 'T453 sending'; END IF;
 UPDATE public.assistant_staff_outbox SET state='accepted',message_id=777,finished_at=now() WHERE request_id=rid;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 IF public.assistant_erase_transcript(a,link,old_id) OR public.assistant_closed_transcripts(a,link)<>'[]'::jsonb
 THEN RAISE EXCEPTION 'T454 foreign actor'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 IF public.assistant_erase_transcript(gen_random_uuid(),link,old_id) THEN RAISE EXCEPTION 'T455 club'; END IF;
 IF public.assistant_erase_transcript(a,gen_random_uuid(),old_id) THEN RAISE EXCEPTION 'T456 binding'; END IF;
 IF public.assistant_closed_transcripts(a,link)#>>'{0,ticket}' IS DISTINCT FROM old_id::text
 OR NOT public.assistant_erase_transcript(a,link,old_id) THEN RAISE EXCEPTION 'T457 erase'; END IF;
 IF NOT public.assistant_erase_transcript(a,link,old_id) OR public.assistant_closed_transcripts(a,link)<>'[]'::jsonb
 THEN RAISE EXCEPTION 'T458 replay'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.assistant_case_content WHERE event_key='422:901')
 OR EXISTS(SELECT FROM public.assistant_staff_content WHERE request_id=rid)
 OR NOT EXISTS(SELECT FROM public.assistant_case_content WHERE event_key='422:902')
 THEN RAISE EXCEPTION 'T459 isolation'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=rid AND message_id=777)
 OR NOT EXISTS(SELECT FROM public.assistant_case_inbound WHERE event_key='422:901')
 OR NOT EXISTS(SELECT FROM public.assistant_transcript_erased WHERE ticket=old_id AND inbound_count=1 AND outbound_count=1)
 THEN RAISE EXCEPTION 'T460 evidence'; END IF;
 END;
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
 SET LOCAL ROLE authenticated;
 IF public.assistant_case_followup(a,link,new_id) IS NOT NULL THEN RAISE EXCEPTION 'T444 unlink'; END IF;
 RESET ROLE;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 UPDATE public.assistant_case_followups SET recorded_at=((current_date-5)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_owner_support(a,current_date-5)->'followups' IS DISTINCT FROM jsonb_build_object(new_id::text,old_id)
 OR public.assistant_owner_support(a,current_date-6)->'followups' IS DISTINCT FROM '{}'::jsonb
 THEN RAISE EXCEPTION 'T445 confirmation cutoff'; END IF;
 RESET ROLE;
 -- Move only these synthetic cases. Both opened during one operating day.
 stamp:=((current_date-4)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 UPDATE public.assistant_support_cases SET opened_at=stamp,closed_at=stamp+interval '1 hour' WHERE id=old_id;
 UPDATE public.assistant_support_cases SET opened_at=stamp+interval '2 hours' WHERE id=new_id;
 UPDATE public.assistant_replies r SET queued_at=c.opened_at-interval '1 minute',
   finished_at=CASE WHEN r.event_key=c.offer_key THEN c.opened_at-interval '30 seconds' END
 FROM public.assistant_support_cases c WHERE c.id IN (old_id,new_id) AND r.event_key=c.offer_key;
 UPDATE public.assistant_replies r SET queued_at=c.opened_at
 FROM public.assistant_support_cases c WHERE c.id IN (old_id,new_id) AND r.event_key=c.decision_key;
 INSERT INTO public.assistant_request_intake(event_key) VALUES('422:1'),('422:101');
 UPDATE public.assistant_replies SET queued_at=stamp,finished_at=stamp WHERE event_key='422:1';
 UPDATE public.assistant_case_followups SET recorded_at=stamp+interval '3 hours' WHERE ticket=new_id;
 SET LOCAL ROLE authenticated;
 v:=public.assistant_owner_support(a,current_date-4);
 IF v->'staffRequestRoots' IS DISTINCT FROM jsonb_build_object(old_id::text,old_id,new_id::text,old_id)
 THEN RAISE EXCEPTION 'explicit reopening counted as a new request'; END IF;
 IF (SELECT jsonb_agg(value) FROM jsonb_each(v->'standaloneCases'))
 IS DISTINCT FROM '[{"source":"422:1","outcome":"staff"}]'::jsonb
 THEN RAISE EXCEPTION 'reopened standalone handoff'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.assistant_handoff_evidence WHERE club_id=a AND business_day=current_date-4
   AND revision=1 AND request_id=old_id AND ((ticket=old_id AND offer_key='422:1' AND decision_key='422:2')
   OR (ticket=new_id AND offer_key='422:101' AND decision_key='422:102')))<>2
 OR has_table_privilege('authenticated','public.assistant_handoff_evidence','SELECT')
 THEN RAISE EXCEPTION 'handoff evidence mapping or privacy'; END IF;
 UPDATE public.assistant_replies SET chat_id=83 WHERE event_key='422:102';
 UPDATE public.assistant_case_followups SET recorded_at=stamp+interval '24 hours' WHERE ticket=new_id;
 SET LOCAL ROLE authenticated;
 IF public.assistant_owner_support(a,current_date-4) IS DISTINCT FROM v
 THEN RAISE EXCEPTION 'old request roots changed'; END IF;
 RESET ROLE;
 UPDATE public.assistant_support_cases SET opened_at=opened_at+interval '1 day',
   closed_at=closed_at+interval '1 day' WHERE id IN (old_id,new_id);
 UPDATE public.assistant_case_followups SET recorded_at=stamp+interval '48 hours' WHERE ticket=new_id;
 SET LOCAL ROLE authenticated;
 v:=public.assistant_owner_support(a,current_date-3);
 IF v->'staffRequestRoots' IS DISTINCT FROM jsonb_build_object(old_id::text,old_id,new_id::text,new_id)
 THEN RAISE EXCEPTION 'same chat merged before explicit confirmation'; END IF;
 RESET ROLE;
 IF NOT EXISTS (SELECT FROM public.assistant_handoff_evidence WHERE club_id=a AND business_day=current_date-3
    AND ticket=new_id AND offer_key IS NULL AND decision_key IS NULL)
 OR NOT EXISTS (SELECT FROM public.assistant_handoff_evidence WHERE club_id=a AND business_day=current_date-4
    AND ticket=new_id AND decision_key='422:102' AND request_id=old_id)
 THEN RAISE EXCEPTION 'foreign chat accepted or prior evidence mutated'; END IF;

 -- Move only synthetic timestamps. Each subtransaction uses a fresh day
 -- snapshot and rolls back without touching the original immutable rows.
 DECLARE expected jsonb; result jsonb; cutoff timestamptz;
 BEGIN
   stamp:=((current_date-20)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
   cutoff:=stamp+interval '168 hours';
   UPDATE public.assistant_support_cases SET opened_at=stamp-interval '1 hour',closed_at=stamp WHERE id=old_id;
   UPDATE public.assistant_case_events SET happened_at=stamp WHERE case_id=old_id AND action='close';
   UPDATE public.assistant_support_cases SET opened_at=stamp+interval '1 hour' WHERE id=new_id;
   UPDATE public.assistant_links SET confirmed_at=stamp-interval '2 hours',revoked_at=cutoff WHERE id=link;
   UPDATE public.assistant_case_followups SET recorded_at=cutoff-interval '1 microsecond' WHERE ticket=new_id;
   FOR n IN 1..7 LOOP
     BEGIN
       expected:='{"eligible":[],"reopened":{},"unobserved":[]}'::jsonb;
       IF n=1 THEN
         expected:=jsonb_build_object('eligible',jsonb_build_array(old_id),'reopened',
           jsonb_build_object(old_id::text,new_id),'unobserved','[]'::jsonb);
       ELSIF n=2 THEN
         UPDATE public.assistant_case_followups SET recorded_at=cutoff WHERE ticket=new_id;
         expected:=jsonb_set(expected,'{eligible}',jsonb_build_array(old_id));
       ELSIF n=3 THEN
         UPDATE public.assistant_links SET revoked_at=cutoff-interval '1 hour' WHERE id=link;
         expected:=jsonb_set(expected,'{unobserved}',jsonb_build_array(old_id));
       ELSIF n=4 THEN
         UPDATE public.assistant_support_cases SET chat_id=83 WHERE id=new_id;
         expected:=jsonb_set(expected,'{unobserved}',jsonb_build_array(old_id));
       ELSIF n=5 THEN
         UPDATE public.assistant_support_cases SET closed_for_relink=true WHERE id=old_id;
       ELSIF n=6 THEN
         UPDATE public.assistant_support_cases SET closed_at=stamp+interval '24 hours' WHERE id=old_id;
       ELSE
         UPDATE public.assistant_support_cases SET state='closed',closed_at=stamp+interval '2 hours' WHERE id=new_id;
         INSERT INTO public.assistant_case_events(case_id,actor,action,happened_at)
         VALUES(new_id,agent,'close',stamp+interval '2 hours');
         UPDATE public.assistant_case_followups SET recorded_at=stamp+interval '90 minutes' WHERE ticket=new_id;
         expected:=jsonb_build_object('eligible',jsonb_build_array(old_id),'reopened',
           jsonb_build_object(old_id::text,new_id),'unobserved','[]'::jsonb);
       END IF;
       SET LOCAL ROLE authenticated;
       result:=public.assistant_owner_support(a,current_date-13)->'staffReopen7';
       IF result IS DISTINCT FROM expected THEN RAISE EXCEPTION 'reopen cohort mismatch %',n; END IF;
       RESET ROLE;
       UPDATE public.assistant_links SET revoked_at=stamp WHERE id=link;
       SET LOCAL ROLE authenticated;
       IF public.assistant_owner_support(a,current_date-13)->'staffReopen7' IS DISTINCT FROM expected
       THEN RAISE EXCEPTION 'reopen snapshot mutated'; END IF;
       RAISE EXCEPTION 'restore fixture' USING ERRCODE='P0501';
     EXCEPTION WHEN SQLSTATE 'P0501' THEN NULL; END;
   END LOOP;
 END;
END $$;
ROLLBACK;
SELECT 'PASS T437-T444 explicit followup, consent and closure preservation';
