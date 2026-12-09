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
CREATE TEMP TABLE read_context AS SELECT id AS club_id,owner_id AS owner,gen_random_uuid() AS id,
 gen_random_uuid() AS intent,gen_random_uuid() AS foreign_id,
 (SELECT owner_id FROM public.clubs WHERE id='e1960000-0000-4000-8000-000000000090') AS foreign_actor,
 (SELECT u.id FROM auth.users u WHERE NOT EXISTS(SELECT 1 FROM public.clubs oc WHERE oc.owner_id=u.id) ORDER BY u.id LIMIT 1) AS staff
FROM public.clubs WHERE id='e1960000-0000-4000-8000-000000000010' AND name LIKE '%TEST%';
DO $$ BEGIN ASSERT (SELECT count(*) FROM read_context)=1; END $$;
INSERT INTO public.club_cashiers(club_id,user_id) SELECT club_id,staff FROM read_context ON CONFLICT DO NOTHING;
GRANT SELECT ON read_context TO authenticated;
SELECT set_config('request.jwt.claim.sub',owner::text,true) FROM read_context;
SELECT set_config('request.jwt.claims',pg_temp.expense_test_claims(owner)::text,true) FROM read_context;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c record; BEGIN
 SELECT * INTO c FROM read_context;
 PERFORM public.submit_club_expense_request_v1(c.club_id,c.id,'supplies',50000,transaction_timestamp(),'LOCAL TEST receipt read');
 PERFORM public.review_club_expense_request_v1(c.club_id,c.id,1,gen_random_uuid(),'approved','');
 PERFORM public.record_approved_club_expense_v1(c.club_id,c.id,2,c.intent,'bank',true);
 PERFORM public.submit_club_expense_request_v1(c.club_id,gen_random_uuid(),'supplies',10000,transaction_timestamp(),'LOCAL TEST page one');
 PERFORM public.submit_club_expense_request_v1(c.club_id,gen_random_uuid(),'supplies',20000,transaction_timestamp(),'LOCAL TEST page two');
 PERFORM set_config('request.jwt.claim.sub',c.foreign_actor::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.foreign_actor)::text,true);
 PERFORM public.submit_club_expense_request_v1('e1960000-0000-4000-8000-000000000090',c.foreign_id,'supplies',99999,transaction_timestamp(),'LOCAL TEST foreign private');
 PERFORM set_config('request.jwt.claim.sub',c.owner::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.owner)::text,true);
END $$;
RESET ROLE;
CREATE TEMP TABLE read_before AS SELECT
 (SELECT md5(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'[]')) FROM public.club_expenses e) AS expenses,
 (SELECT md5(coalesce(jsonb_agg(to_jsonb(e) ORDER BY request_id,revision)::text,'[]')) FROM public.club_expense_request_events e) AS events;
SET LOCAL ROLE authenticated;
DO $$
DECLARE c record; r jsonb; page jsonb; next_page jsonb; denied boolean;
BEGIN
 SELECT * INTO c FROM read_context;
 page:=public.list_club_expense_requests_v1(c.club_id,1,NULL,NULL);
 ASSERT page->>'kind'='club_expense_requests_v1' AND (page->>'actor_id')::uuid=c.owner;
 ASSERT (page->>'club_id')::uuid=c.club_id AND (page->>'can_review')::boolean;
 ASSERT jsonb_array_length(page->'rows')=1 AND (page->>'has_more')::boolean,page::text;
 ASSERT page::text NOT LIKE '%foreign private%';
 next_page:=public.list_club_expense_requests_v1(c.club_id,1,(page->'next_cursor'->>'created_at')::timestamptz,(page->'next_cursor'->>'id')::uuid);
 ASSERT jsonb_array_length(next_page->'rows')=1 AND next_page->'rows'->0->>'id'<>page->'rows'->0->>'id';
 r:=public.get_club_expense_request_v1(c.club_id,c.id,c.intent,NULL,1,NULL);
 ASSERT r->>'kind'='club_expense_request_v1' AND (r->>'actor_id')::uuid=c.owner;
 ASSERT r->'request'->>'state'='recorded' AND (r->'request'->>'revision')::int=3;
 ASSERT r->'intent_receipt'->>'expense_id'=r->'request'->>'recorded_expense_id';
 ASSERT jsonb_array_length(r->'events')=1 AND (r->>'events_has_more')::boolean;
 ASSERT (r->'events'->0->>'revision')::int=3 AND (r->>'next_before_revision')::int=3;
 ASSERT NOT (r->'events'->0 ? 'intent_id') AND r::text NOT LIKE '%expense-request-v1:%';
 r:=public.get_club_expense_request_v1(c.club_id,c.id,NULL,3,1,3);
 ASSERT (r->'events'->0->>'revision')::int=2;
 denied:=false;
 BEGIN
  PERFORM public.get_club_expense_request_v1(c.club_id,c.id,NULL,NULL,10,2);
 EXCEPTION WHEN SQLSTATE 'PT409' THEN denied:=true; END;
 ASSERT denied,'Expected revision drift was ignored';
 r:=public.get_club_expense_request_v1(c.club_id,gen_random_uuid(),gen_random_uuid(),NULL,10,NULL);
 ASSERT r->'request'='null'::jsonb AND r->'intent_receipt'='null'::jsonb AND r->'events'='[]'::jsonb;
 r:=public.get_club_expense_request_v1(c.club_id,c.foreign_id,NULL,NULL,10,NULL);
 ASSERT r->'request'='null'::jsonb AND r->'events'='[]'::jsonb,'A known foreign request leaked through an allowed club';
 denied:=false;
 BEGIN
  PERFORM public.list_club_expense_requests_v1(c.club_id,101,NULL,NULL);
 EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
 ASSERT denied,'Unbounded list page accepted';
 denied:=false;
 BEGIN
  PERFORM public.list_club_expense_requests_v1(c.club_id,10,transaction_timestamp(),NULL);
 EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
 ASSERT denied,'Incomplete cursor accepted';
 PERFORM set_config('request.jwt.claim.sub',c.staff::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.staff)::text,true);
 r:=public.get_club_expense_request_v1(c.club_id,c.id,c.intent,NULL,10,NULL);
 ASSERT NOT (r->>'can_review')::boolean AND r->'request'->>'state'='recorded';
 ASSERT r->'intent_receipt'='null'::jsonb,'Another actor received a private intent receipt';
 PERFORM set_config('request.jwt.claim.sub',c.foreign_actor::text,true);
 PERFORM set_config('request.jwt.claims',pg_temp.expense_test_claims(c.foreign_actor)::text,true);
 denied:=false;
 BEGIN
  PERFORM public.get_club_expense_request_v1(c.club_id,c.id,c.intent,NULL,10,NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 ASSERT denied,'Foreign owner read a request';
 denied:=false;
 BEGIN
  PERFORM public.list_club_expense_requests_v1(c.club_id,10,NULL,NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 ASSERT denied,'Foreign owner read the approval queue';
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated"}',true);
 denied:=false;
 BEGIN
  PERFORM public.get_club_expense_request_v1(c.club_id,c.id,c.intent,NULL,10,NULL);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 ASSERT denied,'A missing actor read an intent receipt';
END $$;
RESET ROLE;
-- Controlled TEST-only corruption verifies a missing audit is not presented as
-- complete history. The saved row and entire transaction are restored below.
CREATE TEMP TABLE saved_read_event AS SELECT * FROM public.club_expense_request_events
WHERE request_id=(SELECT id FROM read_context) AND revision=2;
DELETE FROM public.club_expense_request_events WHERE request_id=(SELECT id FROM read_context) AND revision=2;
SELECT set_config('request.jwt.claim.sub',owner::text,true) FROM read_context;
SELECT set_config('request.jwt.claims',pg_temp.expense_test_claims(owner)::text,true) FROM read_context;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c record; denied boolean:=false; BEGIN
 SELECT * INTO c FROM read_context;
 BEGIN
  PERFORM public.get_club_expense_request_v1(c.club_id,c.id,NULL,NULL,10,NULL);
 EXCEPTION WHEN raise_exception THEN
  ASSERT SQLERRM='expense_request_history_integrity',SQLERRM;
  denied:=true;
 END;
 ASSERT denied,'Missing audit was presented as a verified history';
END $$;
RESET ROLE;
INSERT INTO public.club_expense_request_events SELECT * FROM saved_read_event;
DO $$ BEGIN
 ASSERT (SELECT md5(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'[]')) FROM public.club_expenses e)=(SELECT expenses FROM read_before);
 ASSERT (SELECT md5(coalesce(jsonb_agg(to_jsonb(e) ORDER BY request_id,revision)::text,'[]')) FROM public.club_expense_request_events e)=(SELECT events FROM read_before);
END $$;
ROLLBACK;
