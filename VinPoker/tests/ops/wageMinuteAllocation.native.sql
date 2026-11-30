\set ON_ERROR_STOP on
BEGIN;
DO $local$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_wage374_%' OR current_setting('port')<>'5549'
 OR current_setting('data_directory') NOT LIKE '/tmp/vinpoker-realtime373-%' THEN
  RAISE EXCEPTION 'isolated_wage_allocation_test_required';END IF;
END $local$;
-- BASE_FIXTURE: existing payroll authority seed, with a private test prefix.
-- PT_FIXTURE: existing dealer PT fixture adapted to one100-minute/500k source.
INSERT INTO public.tournaments(id,club_id,name,status,live_status) VALUES
 ('37410000-0000-4000-8000-000000000101','37410000-0000-4000-8000-000000000011','Wage A TEST','active','registering'),
 ('37410000-0000-4000-8000-000000000102','37410000-0000-4000-8000-000000000011','Wage B TEST','active','registering');
INSERT INTO public.game_tables(id,club_id,table_name) VALUES
 ('37410000-0000-4000-8000-000000000201','37410000-0000-4000-8000-000000000011','Wage A TEST'),
 ('37410000-0000-4000-8000-000000000202','37410000-0000-4000-8000-000000000011','Wage B TEST');
INSERT INTO public.table_sessions(id,club_id,game_table_id,session_type,tournament_id,control_mode,
 opened_by,opened_at,closed_by,closed_at,close_reason) VALUES
 ('37410000-0000-4000-8000-000000000301','37410000-0000-4000-8000-000000000011','37410000-0000-4000-8000-000000000201','tournament','37410000-0000-4000-8000-000000000101','manual','37410000-0000-4000-8000-000000000001',now()-interval '3 hours','37410000-0000-4000-8000-000000000001',now()-interval '10 minutes','TEST historical source'),
 ('37410000-0000-4000-8000-000000000302','37410000-0000-4000-8000-000000000011','37410000-0000-4000-8000-000000000202','tournament','37410000-0000-4000-8000-000000000102','manual','37410000-0000-4000-8000-000000000001',now()-interval '3 hours','37410000-0000-4000-8000-000000000001',now()-interval '10 minutes','TEST historical source');
INSERT INTO public.dealer_assignments(id,club_id,dealer_id,attendance_id,table_id,table_session_id,
 status,version,assigned_at,released_at,should_audit_version) VALUES
 ('37410000-0000-4000-8000-000000000401','37410000-0000-4000-8000-000000000011','37410000-0000-4000-8000-000000000023','37410000-0000-4000-8000-000000000061','37410000-0000-4000-8000-000000000201','37410000-0000-4000-8000-000000000301','completed',3,now()-interval '120 minutes',now()-interval '60 minutes',true),
 ('37410000-0000-4000-8000-000000000402','37410000-0000-4000-8000-000000000011','37410000-0000-4000-8000-000000000023','37410000-0000-4000-8000-000000000061','37410000-0000-4000-8000-000000000202','37410000-0000-4000-8000-000000000302','completed',3,now()-interval '60 minutes',now()-interval '40 minutes',true);
-- Synthetic archived execution history, not inferred from completed status.
INSERT INTO public.dealer_assignment_version_audit(row_id,old_version,new_version,old_status,new_status,changed_at,app_state_reason) VALUES
 ('37410000-0000-4000-8000-000000000401',1,2,'reserved','assigned',now()-interval '120 minutes','TEST executed reservation'),
 ('37410000-0000-4000-8000-000000000401',2,3,'assigned','completed',now()-interval '60 minutes','TEST released execution'),
 ('37410000-0000-4000-8000-000000000402',1,2,'reserved','assigned',now()-interval '60 minutes','TEST executed reservation'),
 ('37410000-0000-4000-8000-000000000402',2,3,'assigned','completed',now()-interval '40 minutes','TEST released execution');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','37410000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"37410000-0000-4000-8000-000000000001","role":"authenticated"}',true);
CREATE TEMP TABLE wage_paid AS SELECT public.pay_part_time_balance(
 '37410000-0000-4000-8000-000000000023','LOCAL_TEST','NO_REAL_TRANSFER','wage374-500k','K04 TEST') receipt;
RESET ROLE;
DO $paid$ BEGIN
 ASSERT (SELECT (receipt->>'amount_vnd')::bigint=500000 FROM wage_paid),'source PT writer must pay exactly500k';
 ASSERT (SELECT (receipt->>'minutes_paid')::integer=100 FROM wage_paid),'source PT writer must pay100minutes';
END $paid$;
CREATE TEMP TABLE wage_financial_before AS
 SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY id)::text)digest FROM public.dealer_pt_wage_payments p
 WHERE club_id='37410000-0000-4000-8000-000000000011';
DO $seam$ BEGIN
 ASSERT to_regprocedure('public.finance_capture_wage_allocation_v1(uuid,timestamptz,timestamptz,bigint,uuid)')IS NOT NULL,
  'K04_MISSING_SERVER_ALLOCATION_SEAM';
END $seam$;
-- The new server gate is TEST-only; a client cannot activate it.
INSERT INTO floor_private.wage_allocation_policy_v1(club_id,capture_enabled)
 VALUES('37410000-0000-4000-8000-000000000011',true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE wage_capture AS SELECT public.finance_capture_wage_allocation_v1(
 '37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',0,
 '37410000-0000-4000-8000-000000000501') receipt;
RESET ROLE;
SELECT receipt FROM wage_capture;
DO $result$ DECLARE r jsonb; BEGIN
 SELECT receipt INTO r FROM wage_capture;
 ASSERT (r->'totals'->>'source_cost_vnd')::bigint=500000,'source cost remains500k';
 ASSERT (r->'totals'->>'allocated_vnd')::bigint=400000,'allocated cost400k';
 ASSERT (r->'totals'->>'unallocated_vnd')::bigint=100000,'unknown20minutes remain100k';
 ASSERT (SELECT sum((g->>'amount_vnd')::bigint)=500000 FROM jsonb_array_elements(r->'groups')g),'exact conservation';
 ASSERT (SELECT (g->>'amount_vnd')::bigint=300000 FROM jsonb_array_elements(r->'groups')g WHERE g->>'tournament_id'='37410000-0000-4000-8000-000000000101'),'A300k';
 ASSERT (SELECT (g->>'amount_vnd')::bigint=100000 FROM jsonb_array_elements(r->'groups')g WHERE g->>'tournament_id'='37410000-0000-4000-8000-000000000102'),'B100k';
 ASSERT (SELECT digest=(SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY id)::text)FROM public.dealer_pt_wage_payments p WHERE club_id='37410000-0000-4000-8000-000000000011')FROM wage_financial_before),'allocation never changes employee payment';
END $result$;
CREATE FUNCTION pg_temp.wage_as(actor uuid,command text)RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;BEGIN
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 PERFORM set_config('role','authenticated',true);EXECUTE command INTO r;
 PERFORM set_config('role','none',true);RETURN r;
END $$;
CREATE FUNCTION pg_temp.wage_denied(actor uuid,command text,expected_state text DEFAULT '42501')RETURNS void LANGUAGE plpgsql AS $$
DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM pg_temp.wage_as(actor,command);
 EXCEPTION WHEN OTHERS THEN IF SQLSTATE=expected_state THEN denied:=true;ELSE RAISE;END IF;END;
 PERFORM set_config('role','none',true);ASSERT denied,'unexpected wage authority/revision result';
END $$;
DO $replay$ DECLARE r jsonb;finance jsonb;BEGIN
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',0,'37410000-0000-4000-8000-000000000501')$$);
 ASSERT r=(SELECT receipt FROM wage_capture),'same UUID returns exact original receipt';
 ASSERT NOT(r?'sources'),'public capture must not expose private employee sources';
 finance:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.get_club_finance_summary(now()-interval '1 hour',now()+interval '1 hour','37410000-0000-4000-8000-000000000011')$$);
 ASSERT(finance->'cost'->>'payrollNet')::bigint=500000,'allocation source basis matches existing Finance cost';
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000002',
 $$SELECT public.finance_get_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour')$$);
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000005',
 $$SELECT public.finance_get_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour')$$);
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000002',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000504')$$);
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '2 hours',now()+interval '1 hour',0,'37410000-0000-4000-8000-000000000501')$$,'22023');
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',0,'37410000-0000-4000-8000-000000000502')$$,'40001');
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000004',
 $$SELECT public.finance_get_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour')$$);
 ASSERT(r->>'revision')::bigint=1 AND(r->>'source_current')::boolean,'accountant sees current saved revision';
END $replay$;
SAVEPOINT untrusted_audit_boundary;
CREATE POLICY wage374_fixture_client_audit_write ON public.dealer_assignment_version_audit
 FOR INSERT TO authenticated WITH CHECK(true);
DO $audit_boundary$ DECLARE r jsonb;BEGIN
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000506')$$);
 ASSERT(r->'totals'->>'allocated_vnd')::bigint=0 AND(r->'totals'->>'unallocated_vnd')::bigint=500000,
  'client-writable audit history cannot prove a financial allocation';
END $audit_boundary$;
ROLLBACK TO SAVEPOINT untrusted_audit_boundary;
SAVEPOINT client_owned_audit;
ALTER TABLE public.dealer_assignment_version_audit OWNER TO authenticated;
DO $audit_owner$ DECLARE r jsonb;BEGIN
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000510')$$);
 ASSERT(r->'totals'->>'allocated_vnd')::bigint=0 AND(r->'totals'->>'unallocated_vnd')::bigint=500000,
  'client-owned audit bypasses ordinary RLS and cannot prove allocation';
END $audit_owner$;
ROLLBACK TO SAVEPOINT client_owned_audit;
SAVEPOINT post_completion_context;
-- The existing dealer trigger may skip a version bump when context correction
-- arrives with a swing-lock toggle. An old closing audit must not bless it.
UPDATE public.dealer_assignments SET swing_in_progress=NOT coalesce(swing_in_progress,false),
 table_id='37410000-0000-4000-8000-000000000202',table_session_id='37410000-0000-4000-8000-000000000302'
 WHERE id='37410000-0000-4000-8000-000000000401';
DO $correction$ DECLARE r jsonb;BEGIN
 ASSERT(SELECT version=3 FROM public.dealer_assignments WHERE id='37410000-0000-4000-8000-000000000401'),'exercise actual skip-version producer';
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000503')$$);
 ASSERT(r->'totals'->>'allocated_vnd')::bigint=100000 AND(r->'totals'->>'unallocated_vnd')::bigint=400000,
  'post-completion context correction cannot inherit old work proof';
END $correction$;
ROLLBACK TO SAVEPOINT post_completion_context;
-- Reservation completed at checkout is insufficient. Removing only the positive
-- execution provenance must move its cost to unknown without changing pay.
DELETE FROM public.dealer_assignment_version_audit WHERE row_id='37410000-0000-4000-8000-000000000401' AND new_status='assigned';
DO $revision$ DECLARE old jsonb;fresh jsonb;BEGIN
 old:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_get_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1)$$);
 ASSERT(old->'totals'->>'allocated_vnd')::bigint=400000 AND NOT(old->>'source_current')::boolean,'old revision retained and source drift explicit';
 fresh:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000502')$$);
 ASSERT(fresh->>'revision')::bigint=2 AND(fresh->'totals'->>'allocated_vnd')::bigint=100000
  AND(fresh->'totals'->>'unallocated_vnd')::bigint=400000,'unexecuted reservation cannot claim60minutes';
 ASSERT(SELECT digest=(SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY id)::text)FROM public.dealer_pt_wage_payments p WHERE club_id='37410000-0000-4000-8000-000000000011')FROM wage_financial_before),'revision adjustment never changes employee payment';
 BEGIN UPDATE floor_private.wage_allocation_snapshots_v1 SET snapshot='{}' WHERE club_id='37410000-0000-4000-8000-000000000011';
  RAISE EXCEPTION 'immutable snapshot update unexpectedly allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $revision$;
INSERT INTO floor_private.wage_allocation_policy_v1(club_id,capture_enabled)VALUES('37410000-0000-4000-8000-000000000012',true);
DO $empty$ DECLARE r jsonb;BEGIN
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000002',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000012',now()-interval '1 hour',now()+interval '1 hour',0,'37410000-0000-4000-8000-000000000505')$$);
 ASSERT(r->>'source_count')::integer=0 AND r->'groups'='[]'::jsonb AND(r->'totals'->>'source_cost_vnd')::bigint=0,'explicit zero activity remains distinct from missing snapshot';
 ASSERT NOT has_table_privilege('authenticated','floor_private.wage_allocation_snapshots_v1','SELECT,INSERT,UPDATE,DELETE'),'no raw snapshot grants';
 ASSERT NOT has_table_privilege('authenticated','floor_private.wage_allocation_policy_v1','SELECT,INSERT,UPDATE,DELETE'),'client cannot activate capture';
 ASSERT NOT has_function_privilege('authenticated','floor_private.wage_allocation_candidate_v1(uuid,timestamptz,timestamptz)','EXECUTE'),'no raw candidate helper grants';
END $empty$;
SAVEPOINT future_month_cost;
-- A stable calendar month is only a report identity. Future-dated saved costs
-- must not be pulled forward merely because its requested upper bound is fixed.
UPDATE public.payroll_periods SET
 period_year=extract(year FROM(now()AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1),
 period_month=extract(month FROM(now()AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1),
 period_start=(now()AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1,
 period_end=(now()AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1
 WHERE id='37410000-0000-4000-8000-000000000031';
DO $as_of$ DECLARE r jsonb;BEGIN
 r:=pg_temp.wage_as('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '45 days',0,'37410000-0000-4000-8000-000000000508')$$);
 ASSERT(r->'totals'->>'source_cost_vnd')::bigint=500000,'fixed future month boundary must cap source recognition at server statement time';
 PERFORM pg_temp.wage_denied('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()+interval '1 hour',now()+interval '2 hours',0,'37410000-0000-4000-8000-000000000509')$$,'22023');
END $as_of$;
ROLLBACK TO SAVEPOINT future_month_cost;
UPDATE floor_private.wage_allocation_policy_v1 SET capture_enabled=false WHERE club_id='37410000-0000-4000-8000-000000000011';
SELECT pg_temp.wage_denied('37410000-0000-4000-8000-000000000001',
 $$SELECT public.finance_capture_wage_allocation_v1('37410000-0000-4000-8000-000000000011',now()-interval '1 hour',now()+interval '1 hour',1,'37410000-0000-4000-8000-000000000502')$$);
SELECT jsonb_build_object('result','PASS','fixture','saved-paid-segments-and-proof','production',false,
 'source_amount_vnd',(SELECT receipt->'amount_vnd'FROM wage_paid),'paid_minutes',(SELECT receipt->'minutes_paid'FROM wage_paid),
 'initial_allocation',(SELECT receipt FROM wage_capture),
 'cases','conservation,Finance parity,replay,scope,stale/mismatched intent,accountant read,source drift,revision history,reservation provenance,immutable snapshots,HOLD');
ROLLBACK;
