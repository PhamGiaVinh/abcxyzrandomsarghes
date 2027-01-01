-- Run only on a new local PG17 copy of the reviewed CI schema with the
-- payroll dependencies and 4836, 4850, 4861, 4863 installed. No live data.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database() NOT LIKE 'vinpoker_ops_128%' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR EXISTS (SELECT FROM public.clubs) OR EXISTS (SELECT FROM auth.users)
 THEN RAISE EXCEPTION 'empty local fixture required'; END IF;
END $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION public.u(i integer) RETURNS uuid LANGUAGE sql AS $$
 SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
$$;
INSERT INTO auth.users(id) VALUES(u(11)),(u(12));
INSERT INTO public.clubs(id,name,region,owner_id) VALUES(u(1),'Test A','HN',u(11)),(u(2),'Test B','HN',u(12));
INSERT INTO auth.users(id) SELECT u(i) FROM generate_series(201,205)i;
INSERT INTO club_cashiers(club_id,user_id) VALUES(u(1),u(201)),(u(2),u(201)),(u(1),u(203));
INSERT INTO club_dealer_controls(club_id,user_id) VALUES(u(1),u(202));
INSERT INTO club_accountants(id,club_id,user_id) VALUES(u(211),u(1),u(201)),(u(214),u(1),u(204));
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000201';
SELECT save_payroll_period_v2(u(1),2026,11,'2026-11-01','2026-11-30','[]'::jsonb,u(220)) IS NOT NULL;
SELECT id AS period_id FROM payroll_periods WHERE club_id=u(1) AND period_year=2026 AND period_month=11 \gset
SELECT transition_payroll_status_secure(:'period_id','draft','submitted');
SELECT set_config('test.period',:'period_id',true) IS NOT NULL;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
SELECT set_payroll_delegate_v1(u(1),u(211),u(201),'approve',true);
SELECT set_payroll_delegate_v1(u(1),u(214),u(204),'approve',true);
SELECT set_payroll_delegate_v1(u(1),u(214),u(204),'approve',true);
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000201';
DO $$DECLARE p uuid:=current_setting('test.period')::uuid;BEGIN
 IF payroll_actions_v1(u(1),p)->>'approve' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'maker';END IF;
 BEGIN PERFORM transition_payroll_status_secure(p,'submitted','approved');RAISE EXCEPTION 'self approval';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM payroll_actions_v1(u(2));RAISE EXCEPTION 'cross-club';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
DO $$DECLARE p uuid:=current_setting('test.period')::uuid; i int; BEGIN
 FOREACH i IN ARRAY ARRAY[202,203,205] LOOP
 PERFORM set_config('request.jwt.claim.sub',u(i)::text,true);
 IF EXISTS(SELECT FROM payroll_periods WHERE id=p) THEN RAISE EXCEPTION 'table access %',i; END IF;
 BEGIN PERFORM payroll_actions_v1(u(1),p);RAISE EXCEPTION 'privilege %',i;EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM transition_payroll_status_secure(p,'submitted','approved');RAISE EXCEPTION 'approve %',i;EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM save_payroll_period_v2(u(1),2026,12,'2026-12-01','2026-12-31','[]',u(225));RAISE EXCEPTION 'save %',i;EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 END LOOP;
END$$;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000204';
DO $$DECLARE p uuid:=current_setting('test.period')::uuid; caps jsonb:=payroll_actions_v1(u(1),p);BEGIN
 IF NOT caps @> '{"approve":true,"pay":false,"void":false,"reconcile":false}'::jsonb THEN RAISE EXCEPTION 'capabilities';END IF;
 PERFORM transition_payroll_status_secure(p,'submitted','approved');
 BEGIN PERFORM prepare_payroll_payment_secure(p,'cash');RAISE EXCEPTION 'pay';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM mark_payroll_paid_secure(p,'TEST');RAISE EXCEPTION 'mark';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM reconcile_payroll_payment_secure(p,'TEST');RAISE EXCEPTION 'reconcile';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
RESET ROLE;
DO $$BEGIN
 IF (SELECT count(*) FROM private.payroll_delegation_v1 WHERE club_id=u(1))<>2 THEN RAISE EXCEPTION 'repeat delegation';END IF;
 IF NOT EXISTS (SELECT FROM payroll_periods WHERE id=current_setting('test.period')::uuid AND calculated_by=u(201) AND submitted_by=u(201) AND approved_by=u(204) AND status='approved') THEN RAISE EXCEPTION 'audit';END IF;
END$$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
SELECT set_payroll_delegate_v1(u(1),u(214),u(204),'pay',true);
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000204';
DO $$ DECLARE p uuid:=current_setting('test.period')::uuid;BEGIN
 IF NOT payroll_actions_v1(u(1),p) @> '{"pay":true,"reconcile":false,"void":false}' THEN RAISE EXCEPTION 'delegation'; END IF;
 BEGIN PERFORM reconcile_payroll_payment_secure(p,'TEST');RAISE EXCEPTION 'pay is not reconcile';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000011';
SELECT set_payroll_delegate_v1(u(1),u(214),u(204),'pay',false);
SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000204';
DO $$ DECLARE p uuid:=current_setting('test.period')::uuid;BEGIN
 BEGIN PERFORM prepare_payroll_payment_secure(p,'cash');RAISE EXCEPTION 'revoked';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
ROLLBACK;
\echo PASS-payroll-action-enforcement
