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
-- CRM fixture has no delivery worker. Only the queue reader is exercised here.
CREATE FUNCTION public.assistant_owner_claim(uuid,bigint) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';
\i supabase/pending-migrations/20270129000129_assistant_queue_digest.sql
\i supabase/pending-migrations/20270129000134_assistant_queue_request_counts.sql
\i supabase/pending-migrations/20270129000138_assistant_intake_digest.sql
\i supabase/pending-migrations/20270130000006_assistant_intake_handoffs.sql
BEGIN;
\i tests/assistant/support-checks.pg17.sql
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
 PERFORM pg_temp.support_check(437,'followup visible for agent',to_jsonb(public.assistant_case_followup(a,link,new_id,old_id) IS NOT NULL),'false');
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM pg_temp.support_check(438,'followup visible for club',to_jsonb(public.assistant_case_followup(gen_random_uuid(),link,new_id,old_id) IS NOT NULL),'false');
 PERFORM pg_temp.support_check(439,'followup visible for stale',to_jsonb(public.assistant_case_followup(a,link,new_id,gen_random_uuid()) IS NOT NULL),'false');
 PERFORM pg_temp.support_check(440,'implicitly linked',public.assistant_case_followup(a,link,new_id)->'linked','false');
 v:=public.assistant_case_followup(a,link,new_id,old_id);
 PERFORM pg_temp.support_check(441,'explicit followup replay',
   jsonb_build_object('linked',v->'linked','same',public.assistant_case_followup(a,link,new_id,old_id)=v),
   '{"linked":true,"same":true}');
 PERFORM pg_temp.support_check(442,'sharing after followup',public.assistant_my_sharing(a,link)->'shared','false');
 RESET ROLE;
 PERFORM pg_temp.support_check(443,'original closure and link count',jsonb_build_object(
   'original',EXISTS(SELECT FROM public.assistant_support_cases WHERE id=old_id AND state='closed' AND closed_at=stamp),
   'links',(SELECT count(*) FROM public.assistant_case_followups)), '{"original":true,"links":1}');
 DECLARE rid uuid:=gen_random_uuid();
 BEGIN
 INSERT INTO public.assistant_case_inbound(event_key,case_id) VALUES('422:901',old_id),('422:902',new_id);
 INSERT INTO public.assistant_case_content VALUES('422:901','old'),('422:902','keep');
 INSERT INTO public.assistant_staff_outbox(request_id,case_id,actor) VALUES(rid,old_id,agent);
 INSERT INTO public.assistant_staff_content VALUES(rid,'reply');
 SET LOCAL ROLE authenticated;
 PERFORM pg_temp.support_check(451,'erase allowed for active',to_jsonb(public.assistant_erase_transcript(a,link,new_id)),'false');
 PERFORM pg_temp.support_check(452,'erase allowed for queued',to_jsonb(public.assistant_erase_transcript(a,link,old_id)),'false');
 RESET ROLE;
 UPDATE public.assistant_staff_outbox SET state='sending' WHERE request_id=rid;
 SET LOCAL ROLE authenticated;
 PERFORM pg_temp.support_check(453,'erase allowed for sending',to_jsonb(public.assistant_erase_transcript(a,link,old_id)),'false');
 RESET ROLE;
 UPDATE public.assistant_staff_outbox SET state='accepted',message_id=777,finished_at=now() WHERE request_id=rid;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM pg_temp.support_check(454,'foreign actor',jsonb_build_object(
   'erased',public.assistant_erase_transcript(a,link,old_id),'visible',public.assistant_closed_transcripts(a,link)),
   '{"erased":false,"visible":[]}');
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM pg_temp.support_check(455,'erase allowed for club',to_jsonb(public.assistant_erase_transcript(gen_random_uuid(),link,old_id)),'false');
 PERFORM pg_temp.support_check(456,'erase allowed for binding',to_jsonb(public.assistant_erase_transcript(a,gen_random_uuid(),old_id)),'false');
 RESET ROLE;
 IF (SELECT body FROM public.assistant_case_content WHERE event_key='422:901') IS DISTINCT FROM 'old'
 OR (SELECT body FROM public.assistant_staff_content WHERE request_id=rid) IS DISTINCT FROM 'reply'
 OR EXISTS(SELECT FROM public.assistant_transcript_erased WHERE ticket IN (old_id,new_id))
 THEN RAISE EXCEPTION 'denied erasure changed transcript or audit'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_closed_transcripts(a,link)#>>'{0,ticket}' IS DISTINCT FROM old_id::text
 THEN RAISE EXCEPTION 'T457 missing ticket'; END IF;
 PERFORM pg_temp.support_check(457,'erase closed ticket',to_jsonb(public.assistant_erase_transcript(a,link,old_id)),'true');
 v:=to_jsonb(public.assistant_erase_transcript(a,link,old_id));
 PERFORM pg_temp.support_check(458,'repeat erase',jsonb_build_object(
   'erased',v,'remaining',public.assistant_closed_transcripts(a,link)), '{"erased":true,"remaining":[]}');
 RESET ROLE;
 PERFORM pg_temp.support_check(459,'retained content',jsonb_build_object(
   'oldInbound',EXISTS(SELECT FROM public.assistant_case_content WHERE event_key='422:901'),
   'oldReply',EXISTS(SELECT FROM public.assistant_staff_content WHERE request_id=rid),
   'other',EXISTS(SELECT FROM public.assistant_case_content WHERE event_key='422:902' AND body='keep')),
   '{"oldInbound":false,"oldReply":false,"other":true}');
 PERFORM pg_temp.support_check(460,'retained receipt and audit',jsonb_build_object(
   'accepted',EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=rid AND message_id=777 AND state='accepted'),
   'inbound',EXISTS(SELECT FROM public.assistant_case_inbound WHERE event_key='422:901' AND case_id=old_id),
   'audits',(SELECT count(*) FROM public.assistant_transcript_erased WHERE ticket=old_id AND binding=link AND inbound_count=1 AND outbound_count=1)),
   '{"accepted":true,"inbound":true,"audits":1}');
 END;
 UPDATE public.assistant_links SET revoked_at=now() WHERE id=link;
 SET LOCAL ROLE authenticated;
 PERFORM pg_temp.support_check(444,'followup visible for unlink',to_jsonb(public.assistant_case_followup(a,link,new_id) IS NOT NULL),'false');
 RESET ROLE;
 INSERT INTO public.club_settings(club_id,timezone) VALUES(a,'Asia/Ho_Chi_Minh')
 ON CONFLICT(club_id) DO UPDATE SET timezone=excluded.timezone;
 UPDATE public.assistant_case_followups SET recorded_at=((current_date-5)+time '06:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 PERFORM pg_temp.support_check(445,'06:00 attribution',jsonb_build_object(
   'sameDay',public.assistant_owner_support(a,current_date-5)->'followups'=jsonb_build_object(new_id::text,old_id),
   'priorEmpty',public.assistant_owner_support(a,current_date-6)->'followups'='{}'::jsonb),
   '{"sameDay":true,"priorEmpty":true}');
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
 IF v->'intakeHandoffs' IS DISTINCT FROM jsonb_build_object((SELECT key FROM jsonb_each(v->'standaloneCases')),old_id)
 OR (public.assistant_queue_counts(v) @> '{"intakeStaff":1,"intakeStaffOpen":1,"intakeStaffClosed":0}') IS NOT TRUE
 OR public.assistant_queue_counts(v-'intakeHandoffs') ? 'intakeStaffOpen'
 OR public.assistant_queue_counts(jsonb_set(v,'{intakeHandoffs}','{}')) ? 'intakeStaffOpen'
 OR public.assistant_queue_counts(jsonb_set(v,'{intakeHandoffs}',jsonb_build_object(
   (SELECT key FROM jsonb_each(v->'standaloneCases')),new_id))) ? 'intakeStaffOpen'
 THEN RAISE EXCEPTION 'handoff evidence mismatch %',public.assistant_queue_counts(v); END IF;
 IF (public.assistant_queue_counts(v||jsonb_build_object('waiting',0,'assigned',0,'closed',2,'backlog',0,
   'sources',v->'sources'||jsonb_build_object('waiting','[]'::jsonb,'assigned','[]'::jsonb,
   'closed',jsonb_build_array(old_id,new_id)))) @> '{"intakeStaffOpen":0,"intakeStaffClosed":1}') IS NOT TRUE
 THEN RAISE EXCEPTION 'closed followup counted twice'; END IF;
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
SELECT 'SUPPORT_CHECKS='||current_setting('fixture.support_checks');
ROLLBACK;
SELECT 'PASS T437-T445 and T451-T460 explicit followup, consent, closure and erasure';
