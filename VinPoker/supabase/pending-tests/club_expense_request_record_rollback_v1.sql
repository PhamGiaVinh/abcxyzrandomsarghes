\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='10s';
DO $$ BEGIN
 IF position('vinpoker_ops_expense_' IN current_database())<>1
 OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database')
    IS DISTINCT FROM 'vinpoker-expense-requests-disposable-v1' THEN RAISE EXCEPTION 'Owned TEST database required'; END IF;
END $$;
\ir club_expense_request_auth_fixture_v1.sql
CREATE TEMP TABLE rollback_context AS SELECT id AS club_id,owner_id AS owner,gen_random_uuid() AS id,
 gen_random_uuid() AS intent,(SELECT count(*) FROM public.club_expenses) AS expense_rows
FROM public.clubs WHERE id='e1960000-0000-4000-8000-000000000010' AND name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM rollback_context)=1; END $$;
GRANT SELECT ON rollback_context TO authenticated;
CREATE FUNCTION pg_temp.reject_owned_expense() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.description='LOCAL TEST rollback confirmation' THEN RAISE EXCEPTION 'owned_test_record_failure'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER vp_test_expense_record_failure BEFORE INSERT ON public.club_expenses
FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_owned_expense();
SELECT set_config('request.jwt.claim.sub',owner::text,true) FROM rollback_context;
SELECT set_config('request.jwt.claims',pg_temp.expense_test_claims(owner)::text,true) FROM rollback_context;
SET LOCAL ROLE authenticated;
DO $$
DECLARE c record; failed boolean:=false;
BEGIN
 SELECT * INTO c FROM rollback_context;
 PERFORM public.submit_club_expense_request_v1(c.club_id,c.id,'supplies',50000,transaction_timestamp(),'LOCAL TEST rollback confirmation');
 PERFORM public.review_club_expense_request_v1(c.club_id,c.id,1,gen_random_uuid(),'approved','');
 BEGIN
  PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'bank',true);
 EXCEPTION WHEN raise_exception THEN
  ASSERT SQLERRM='owned_test_record_failure',SQLERRM;
  failed:=true;
 END;
 ASSERT failed,'Expected canonical recorder INSERT failure';
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT state='approved' AND revision=2 AND recorded_expense_id IS NULL FROM public.club_expense_requests WHERE id=(SELECT id FROM rollback_context));
 ASSERT (SELECT count(*) FROM public.club_expense_request_events WHERE request_id=(SELECT id FROM rollback_context))=2;
 ASSERT (SELECT count(*) FROM public.club_expenses)=(SELECT expense_rows FROM rollback_context);
END $$;
DROP TRIGGER vp_test_expense_record_failure ON public.club_expenses;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c record; r jsonb; BEGIN
 SELECT * INTO c FROM rollback_context;
 r:=public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'bank',true);
 ASSERT r->>'state'='recorded' AND NOT (r->>'idempotent')::boolean,r::text;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM public.club_expenses)=(SELECT expense_rows+1 FROM rollback_context);
 ASSERT (SELECT count(*) FROM public.club_expense_request_events WHERE request_id=(SELECT id FROM rollback_context))=3;
END $$;
ROLLBACK;
