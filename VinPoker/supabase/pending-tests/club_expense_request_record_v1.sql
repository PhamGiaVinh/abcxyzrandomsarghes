\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout='10s';
DO $$ BEGIN
 IF position('vinpoker_ops_expense_' IN current_database())<>1
 OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database')
    IS DISTINCT FROM 'vinpoker-expense-requests-disposable-v1'
 THEN RAISE EXCEPTION 'Owned TEST fixture required'; END IF;
END $$;
\ir club_expense_request_auth_fixture_v1.sql
CREATE TEMP TABLE record_context AS SELECT c.id AS club_id,c.owner_id AS owner,gen_random_uuid() AS id,
 gen_random_uuid() AS intent,
 (SELECT count(*) FROM public.club_expenses) AS expense_rows,
 (SELECT coalesce(sum(amount_vnd),0) FROM public.club_expenses) AS expense_amount
FROM public.clubs c WHERE c.id='e1960000-0000-4000-8000-000000000010' AND c.name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM record_context)=1; END $$;
GRANT SELECT ON record_context TO authenticated;
SELECT set_config('request.jwt.claim.sub',owner::text,true) FROM record_context;
SELECT set_config('request.jwt.claims',pg_temp.expense_test_claims(owner)::text,true) FROM record_context;
SET LOCAL ROLE authenticated;
DO $$
DECLARE c record; r jsonb; rejected boolean;
BEGIN
 SELECT * INTO c FROM record_context;
 PERFORM public.submit_club_expense_request_v1(c.club_id,c.id,'supplies',50000,transaction_timestamp(),'LOCAL TEST approved expense');
 rejected:=false;
 BEGIN
   PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,1,c.intent,'cash',true);
 EXCEPTION WHEN invalid_parameter_value THEN rejected:=true; END;
 ASSERT rejected,'Unapproved expense was recorded';
 PERFORM public.review_club_expense_request_v1(c.club_id,c.id,1,gen_random_uuid(),'approved','');
 rejected:=false;
 BEGIN
   PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'cash',false);
 EXCEPTION WHEN invalid_parameter_value THEN rejected:=true; END;
 ASSERT rejected,'Approval was treated as payment confirmation';
 r:=public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'cash',true);
 ASSERT r->>'state'='recorded' AND (r->>'revision')::int=3 AND NOT (r->>'idempotent')::boolean,r::text;
 ASSERT (r->>'expense_id')::uuid IS NOT NULL,r::text;
 ASSERT public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'cash',true)
   = (r || '{"idempotent":true}'::jsonb),'Repeated confirmation created a different receipt';
 rejected:=false;
 BEGIN
   PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'bank',true);
 EXCEPTION WHEN unique_violation THEN rejected:=true; END;
 ASSERT rejected,'Same intent changed payment method';
 rejected:=false;
 BEGIN
   PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,2,gen_random_uuid(),'cash',true);
 EXCEPTION WHEN SQLSTATE 'PT409' THEN rejected:=true; END;
 ASSERT rejected,'A new intent recorded the old approval twice';
END $$;
RESET ROLE;
DO $$
DECLARE e public.club_expenses%ROWTYPE; q public.club_expense_requests%ROWTYPE;
BEGIN
 SELECT * INTO q FROM public.club_expense_requests WHERE id=(SELECT id FROM record_context);
 SELECT * INTO e FROM public.club_expenses WHERE id=q.recorded_expense_id;
 ASSERT e.id IS NOT NULL AND e.club_id=q.club_id AND e.amount_vnd=q.amount_vnd AND e.category=q.category;
 ASSERT e.incurred_at=q.incurred_at AND e.description=q.description;
 ASSERT e.payment_status='paid' AND e.payment_source='cash' AND e.entered_by=(SELECT owner FROM record_context);
 ASSERT (SELECT count(*) FROM public.club_expenses)=(SELECT expense_rows+1 FROM record_context);
 ASSERT (SELECT coalesce(sum(amount_vnd),0) FROM public.club_expenses)=(SELECT expense_amount+50000 FROM record_context);
 ASSERT (SELECT count(*) FROM public.club_expense_request_events WHERE request_id=q.id)=3;
END $$;
ROLLBACK;
