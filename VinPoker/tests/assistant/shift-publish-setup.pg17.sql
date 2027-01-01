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
\i supabase/pending-migrations/20270129000065_assistant_shift_publication.sql
\i supabase/pending-migrations/20270129000066_assistant_shift_receipt.sql
\i supabase/pending-migrations/20270129000067_assistant_schedule_writer_lock.sql
