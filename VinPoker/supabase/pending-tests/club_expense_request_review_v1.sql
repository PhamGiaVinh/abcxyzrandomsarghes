\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='10s';
DO $$ BEGIN
  IF position('vinpoker_ops_expense_' IN current_database())<>1
  OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'vinpoker-expense-requests-disposable-v1'
  THEN RAISE EXCEPTION 'Owned TEST database required'; END IF;
END $$;
\ir club_expense_request_auth_fixture_v1.sql
CREATE TEMP TABLE review_context AS SELECT
  c.id AS club_id, c.owner_id AS actor, gen_random_uuid() AS request_id,
  (SELECT u.id FROM auth.users u WHERE NOT EXISTS(SELECT 1 FROM public.clubs oc WHERE oc.owner_id=u.id) ORDER BY u.id LIMIT 1) AS staff,
  (SELECT count(*) FROM public.club_expenses) AS expense_rows
FROM public.clubs c WHERE c.id='e1960000-0000-4000-8000-000000000010' AND c.name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM review_context)=1; END $$;
INSERT INTO public.club_cashiers(club_id,user_id) SELECT club_id,staff FROM review_context ON CONFLICT DO NOTHING;
GRANT SELECT ON review_context TO authenticated;
SELECT set_config('request.jwt.claim.sub',actor::text,true) FROM review_context;
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT set_config('request.jwt.claims',pg_temp.expense_test_claims(actor)::text,true) FROM review_context;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  c record; r jsonb; again jsonb; k uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid(); rejected boolean;
BEGIN
  SELECT * INTO c FROM review_context;
  PERFORM public.submit_club_expense_request_v1(c.club_id,c.request_id,'supplies',50000,transaction_timestamp(),'LOCAL TEST review');
  r:=public.review_club_expense_request_v1(c.club_id,c.request_id,1,k,'approved','');
  ASSERT r->>'state'='approved' AND (r->>'revision')::int=2 AND NOT (r->>'idempotent')::boolean,r::text;
  again:=public.review_club_expense_request_v1(c.club_id,c.request_id,1,k,'approved','');
  ASSERT again = r || '{"idempotent":true}'::jsonb,again::text;
  again:=public.submit_club_expense_request_v1(c.club_id,c.request_id,'supplies',50000,transaction_timestamp(),'LOCAL TEST review');
  ASSERT again->>'state'='submitted' AND (again->>'revision')::int=1 AND (again->>'idempotent')::boolean,
    'Lost submission ACK must return its original immutable receipt';
  rejected:=false;
  BEGIN
    PERFORM public.review_club_expense_request_v1(c.club_id,c.request_id,1,k,'rejected','different intent');
  EXCEPTION WHEN unique_violation THEN rejected:=true; END;
  ASSERT rejected,'Same review key accepted a different decision';
  rejected:=false;
  BEGIN
    PERFORM public.review_club_expense_request_v1(c.club_id,c.request_id,1,gen_random_uuid(),'rejected','stale');
  EXCEPTION WHEN SQLSTATE 'PT409' THEN rejected:=true; END;
  ASSERT rejected,'Stale review revision accepted';
  PERFORM public.submit_club_expense_request_v1(c.club_id,other,'supplies',60000,transaction_timestamp(),'LOCAL TEST more information');
  rejected:=false;
  BEGIN
    PERFORM public.review_club_expense_request_v1(c.club_id,other,1,gen_random_uuid(),'needs_info',' ');
  EXCEPTION WHEN invalid_parameter_value THEN rejected:=true; END;
  ASSERT rejected,'Missing clarification reason accepted';
  r:=public.review_club_expense_request_v1(c.club_id,other,1,gen_random_uuid(),'needs_info','Provide supplier invoice');
  ASSERT r->>'state'='needs_info' AND (r->>'revision')::int=2,r::text;
  -- A cashier may submit, but cannot act as the club owner or read old review receipts.
  PERFORM set_config('request.jwt.claim.sub',c.staff::text,true);
  PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.staff)::text,true);
  rejected:=false;
  BEGIN
    PERFORM public.review_club_expense_request_v1(c.club_id,c.request_id,1,k,'approved','');
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  ASSERT rejected,'Cashier received owner decision receipt';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT state FROM public.club_expense_requests WHERE id=(SELECT request_id FROM review_context))='approved';
  ASSERT (SELECT count(*) FROM public.club_expense_request_events WHERE request_id=(SELECT request_id FROM review_context))=2;
  ASSERT (SELECT count(*) FROM public.club_expenses)=(SELECT expense_rows FROM review_context),'Approval posted an expense';
END $$;
ROLLBACK;
