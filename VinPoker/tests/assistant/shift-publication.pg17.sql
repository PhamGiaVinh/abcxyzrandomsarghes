DO $$
DECLARE v public.assistant_shift_proposals; r jsonb; manual uuid:=gen_random_uuid();
BEGIN
 SELECT * INTO STRICT v FROM public.assistant_shift_proposals WHERE revision=4;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 BEGIN PERFORM public.assistant_publish_shifts(v.club_id,v.work_date,(SELECT id FROM public.assistant_shift_proposals WHERE revision=1),1);
 RAISE EXCEPTION 'obsolete'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 INSERT INTO public.dealer_schedule_runs VALUES(manual,v.club_id,v.work_date,'draft',NULL);
 BEGIN PERFORM public.assistant_publish_shifts(v.club_id,v.work_date,v.id,4);
 RAISE EXCEPTION 'draft lost'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 DELETE FROM public.dealer_schedule_runs WHERE id=manual AND status='draft';
 IF NOT FOUND THEN RAISE EXCEPTION 'manual draft changed'; END IF;
 BEGIN
 UPDATE public.dealer_shift_templates SET active=false WHERE club_id=v.club_id;
 PERFORM public.assistant_publish_shifts(v.club_id,v.work_date,v.id,4);
 RAISE EXCEPTION 'inactive'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('fixture.bad','yes',true);
 BEGIN PERFORM public.assistant_publish_shifts(v.club_id,v.work_date,v.id,4);
 RAISE EXCEPTION 'wrong time accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'publication mismatch' THEN RAISE; END IF; END;
 IF EXISTS(SELECT FROM public.dealer_schedule_runs WHERE work_date=v.work_date) THEN RAISE EXCEPTION 'partial write'; END IF;
 PERFORM set_config('fixture.bad','no',true);
 SET LOCAL ROLE authenticated;
 IF public.assistant_shift_review_state(v.club_id,v.work_date)->>'can_publish' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'missing permission'; END IF;
 r:=public.assistant_publish_shifts(v.club_id,v.work_date,v.id,4);
 IF r->>'proposal_id' IS DISTINCT FROM v.id::text OR public.assistant_publish_shifts(v.club_id,v.work_date,v.id,4) IS DISTINCT FROM r
 THEN RAISE EXCEPTION 'replay'; END IF;
 IF public.assistant_shift_review_state(v.club_id,v.work_date)->'publication' IS DISTINCT FROM r
 OR public.assistant_shift_review_state(v.club_id,v.work_date)->>'can_publish' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'receipt recovery'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.dealer_schedule_runs WHERE work_date=v.work_date AND status='published')<>1 THEN RAISE EXCEPTION 'publication count'; END IF;
END $$;
SELECT 'PASS manual draft, stale revision, inactive template, mismatch rollback, publication replay';

\i supabase/pending-migrations/20270129000119_assistant_shift_activity.sql
BEGIN;
DO $$
DECLARE v public.assistant_shift_proposals; d date:=current_date-15; lo timestamptz;
 first_day jsonb; next_day jsonb; receipt public.assistant_shift_publications;
BEGIN
 SELECT * INTO STRICT v FROM public.assistant_shift_proposals WHERE revision=4;
 SELECT * INTO STRICT receipt FROM public.assistant_shift_publications WHERE proposal_id=v.id;
 SELECT (d+time '06:00') AT TIME ZONE timezone INTO STRICT lo FROM public.club_settings WHERE club_id=v.club_id;
 -- Place actual test decisions on opposite sides of the business-day boundary.
 UPDATE public.assistant_shift_reviews SET reviewed_at=lo WHERE proposal_id=v.id;
 UPDATE public.assistant_shift_publications SET published_at=lo+interval '24 hours' WHERE proposal_id=v.id;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 first_day:=public.assistant_owner_support(v.club_id,d)->'shiftActivity';
 next_day:=public.assistant_owner_support(v.club_id,d+1)->'shiftActivity';
 IF first_day IS DISTINCT FROM jsonb_build_array(jsonb_build_object('proposal',v.id,'workDate',v.work_date,
   'revision',4,'action','approved','at',lo,'actor',receipt.publisher,'run',NULL))
 OR next_day IS DISTINCT FROM jsonb_build_array(jsonb_build_object('proposal',v.id,'workDate',v.work_date,
   'revision',4,'action','published','at',lo+interval '24 hours','actor',receipt.publisher,'run',receipt.run_id))
 THEN RAISE EXCEPTION 'shift receipt mismatch % %',first_day,next_day; END IF;
 RESET ROLE;
 UPDATE public.assistant_shift_publications SET published_at=now() WHERE proposal_id=v.id;
 IF public.assistant_owner_support(v.club_id,d+1)->'shiftActivity' IS DISTINCT FROM next_day
 THEN RAISE EXCEPTION 'historical shift report changed'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS shift approval, next-day publication, revision, owner and frozen run receipt';
