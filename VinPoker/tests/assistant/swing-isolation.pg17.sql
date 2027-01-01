-- The RPC boundaries are native. The inner rotation algorithm is a fixture.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='8s';
CREATE TEMP TABLE original_assignments AS SELECT * FROM public.dealer_assignments;
\i tests/dealerSwingAuthorization/disposableDb.integration.sql
DO $$
DECLARE a uuid:='10000000-0000-4000-8000-000000000001'; run uuid:=gen_random_uuid();
BEGIN
 IF (SELECT count(*) FROM original_assignments)<>4 OR
 (SELECT count(*) FROM public.dealer_assignments WHERE released_at IS NULL AND status='assigned')<>4
 OR EXISTS(SELECT FROM original_assignments o WHERE
    (SELECT count(*) FROM public.dealer_assignments d WHERE d.table_id=o.table_id AND d.club_id=o.club_id
      AND d.table_session_id=o.table_session_id AND d.released_at IS NULL AND d.status='assigned')<>1)
 THEN RAISE EXCEPTION 'session drift'; END IF;
 IF (SELECT count(*) FROM original_assignments o JOIN public.dealer_assignments d ON d.id=o.id
     WHERE d.released_at IS NOT NULL AND d.status='completed')<>3
 OR (SELECT count(*) FROM public.dealer_assignments)<>7
 THEN RAISE EXCEPTION 'unexpected replacement count'; END IF;
 INSERT INTO public.dealer_schedule_runs VALUES(run,a,current_date,'draft',NULL);
 INSERT INTO public.dealer_shift_assignments
 SELECT gen_random_uuid(),a,run,id,current_date,now(),now()+interval '1 hour','draft'
 FROM public.dealers WHERE club_id=a ORDER BY id LIMIT 1;
 UPDATE public.dealer_shift_assignments SET status='published' WHERE run_id=run;
 IF NOT FOUND THEN RAISE EXCEPTION 'manual assignment unavailable'; END IF;
 UPDATE public.dealer_schedule_runs SET status='published',published_at=now() WHERE id=run;
 IF NOT FOUND THEN RAISE EXCEPTION 'manual run unavailable'; END IF;
 run:='a6700000-0000-4000-8000-000000000001';
 -- Exclusive DDL contention is stronger than a disabled worker. The FK must
 -- still protect publication receipts. Both deletes must roll back together.
 BEGIN
   DELETE FROM public.dealer_shift_assignments WHERE run_id=run;
   IF NOT FOUND THEN RAISE EXCEPTION 'missing draft'; END IF;
   DELETE FROM public.dealer_schedule_runs WHERE id=run;
   RAISE EXCEPTION 'publication FK unexpectedly skipped';
 EXCEPTION WHEN lock_not_available THEN
   IF NOT EXISTS(SELECT FROM public.dealer_shift_assignments WHERE run_id=run AND status='draft')
   OR NOT EXISTS(SELECT FROM public.dealer_schedule_runs WHERE id=run AND status='draft')
   THEN RAISE EXCEPTION 'partial schedule removal'; END IF;
 END;
END $$;
ROLLBACK;
