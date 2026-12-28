-- Synthetic manual RPCs. Deliberately corrupt one assignment to verify rollback.
ALTER TABLE public.dealer_shift_assignments ADD COLUMN template_id uuid, ADD COLUMN role text;
CREATE FUNCTION public.save_shift_run(uuid,date,text,jsonb,jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.dealer_schedule_runs VALUES(r,$1,$2,'draft',NULL);
 INSERT INTO public.dealer_shift_assignments
 SELECT gen_random_uuid(),$1,r,x.dealer_id,$2,x.scheduled_start_at,
 x.scheduled_end_at+CASE WHEN current_setting('fixture.bad',true)='yes' THEN interval '1 minute' ELSE interval '0' END,
 'draft',x.template_id,x.role FROM jsonb_to_recordset($5)
 x(dealer_id uuid,template_id uuid,role text,scheduled_start_at timestamptz,scheduled_end_at timestamptz);
 RETURN jsonb_build_object('run_id',r,'outcome','saved','count',1);
END $$;
CREATE FUNCTION public.publish_shift_run(uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
 UPDATE public.dealer_schedule_runs SET status='published',published_at=now() WHERE id=$1;
 UPDATE public.dealer_shift_assignments SET status='published' WHERE run_id=$1;
 RETURN jsonb_build_object('run_id',$1,'outcome','published','count',1);
END $$;
\i supabase/migrations/20270129000065_assistant_shift_publication.sql
\i supabase/migrations/20270129000066_assistant_shift_receipt.sql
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
