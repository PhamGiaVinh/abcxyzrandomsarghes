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
CREATE TEMP TABLE resubmit_context AS SELECT c.id AS club_id,c.owner_id AS owner,gen_random_uuid() AS id,
 gen_random_uuid() AS intent,(SELECT count(*) FROM public.club_expenses) AS expense_rows,
 (SELECT u.id FROM auth.users u WHERE NOT EXISTS(SELECT 1 FROM public.clubs oc WHERE oc.owner_id=u.id) ORDER BY u.id LIMIT 1) AS staff
FROM public.clubs c WHERE c.id='e1960000-0000-4000-8000-000000000010' AND c.name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM resubmit_context)=1; END $$;
INSERT INTO public.club_cashiers(club_id,user_id) SELECT club_id,staff FROM resubmit_context ON CONFLICT DO NOTHING;
GRANT SELECT ON resubmit_context TO authenticated;
SET LOCAL ROLE authenticated;
DO $$
DECLARE c record; r jsonb; original jsonb; rejected boolean;
BEGIN
 SELECT * INTO c FROM resubmit_context;
 PERFORM set_config('request.jwt.claim.sub',c.staff::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.staff)::text,true);
 original:=public.submit_club_expense_request_v1(c.club_id,c.id,'supplies',50000,transaction_timestamp(),'LOCAL TEST original');
 PERFORM set_config('request.jwt.claim.sub',c.owner::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.owner)::text,true);
 PERFORM public.review_club_expense_request_v1(c.club_id,c.id,1,gen_random_uuid(),'needs_info','Add invoice');
 rejected:=false;
 BEGIN
   PERFORM public.resubmit_club_expense_request_v1(c.club_id,c.id,2,c.intent,'maintenance',60000,transaction_timestamp(),'LOCAL TEST invoice provided');
 EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
 ASSERT rejected,'Owner edited another requester proposal';
 PERFORM set_config('request.jwt.claim.sub',c.staff::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.staff)::text,true);
 r:=public.resubmit_club_expense_request_v1(c.club_id,c.id,2,c.intent,'maintenance',60000,transaction_timestamp(),'LOCAL TEST invoice provided');
 ASSERT r->>'state'='submitted' AND (r->>'revision')::int=3 AND NOT (r->>'idempotent')::boolean,r::text;
 PERFORM set_config('request.jwt.claim.sub',c.owner::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.owner)::text,true);
 PERFORM public.review_club_expense_request_v1(c.club_id,c.id,3,gen_random_uuid(),'approved','');
 PERFORM set_config('request.jwt.claim.sub',c.staff::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.staff)::text,true);
 ASSERT public.resubmit_club_expense_request_v1(c.club_id,c.id,2,c.intent,'maintenance',60000,transaction_timestamp(),'LOCAL TEST invoice provided')
   = (r || '{"idempotent":true}'::jsonb),'Old resubmission ACK changed after approval';
 ASSERT public.submit_club_expense_request_v1(c.club_id,c.id,'supplies',50000,transaction_timestamp(),'LOCAL TEST original')
   = (original || '{"idempotent":true}'::jsonb),'Original submit ACK changed after resubmission';
 rejected:=false;
 BEGIN
   PERFORM public.resubmit_club_expense_request_v1(c.club_id,c.id,4,gen_random_uuid(),'maintenance',70000,transaction_timestamp(),'LOCAL TEST forbidden edit');
 EXCEPTION WHEN invalid_parameter_value THEN rejected:=true; END;
 ASSERT rejected,'Approved amount was editable';
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT amount_vnd=60000 AND state='approved' AND revision=4 FROM public.club_expense_requests WHERE id=(SELECT id FROM resubmit_context));
 ASSERT (SELECT (snapshot->>'amount_vnd')::bigint=50000 FROM public.club_expense_request_events WHERE request_id=(SELECT id FROM resubmit_context) AND revision=1);
 ASSERT (SELECT count(*) FROM public.club_expense_request_events WHERE request_id=(SELECT id FROM resubmit_context))=4;
 ASSERT (SELECT count(*) FROM public.club_expenses)=(SELECT expense_rows FROM resubmit_context),'Resubmission posted an expense';
END $$;
ROLLBACK;
