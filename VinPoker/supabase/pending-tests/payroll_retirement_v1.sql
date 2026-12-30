\set ON_ERROR_STOP on
-- Local PG17 only. Use the setup from payroll_actions_fixture.cjs through 4836.
INSERT INTO public.club_accountants VALUES(u(23),u(2),u(31));
SET test.actor='00000000-0000-4000-8000-000000000011';
SET ROLE authenticated;
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),cap,true) FROM unnest(ARRAY['approve','pay','void']) cap;
SELECT public.set_payroll_delegate_v1(u(1),u(22),u(32),'pay',true);
SET test.actor='00000000-0000-4000-8000-000000000012';
SELECT public.set_payroll_delegate_v1(u(2),u(23),u(31),'pay',true);
RESET ROLE;
UPDATE public.club_accountants SET user_id=user_id WHERE id=u(21);
DO $$ BEGIN
 IF NOT private.payroll_can_v1(u(1),u(31),'pay') THEN RAISE EXCEPTION 'no-op retired grant'; END IF;
END $$;
UPDATE public.club_accountants SET user_id=u(33) WHERE id=u(21);
DO $$ BEGIN
 IF private.payroll_can_v1(u(1),u(33),'pay') THEN RAISE EXCEPTION 'new actor inherited'; END IF;
END $$;
UPDATE public.club_accountants SET user_id=u(31) WHERE id=u(21);
DO $$ BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['approve','pay','void']) cap WHERE private.payroll_can_v1(u(1),u(31),cap))
 THEN RAISE EXCEPTION 'accountant grant revived'; END IF;
 IF NOT private.payroll_can_v1(u(1),u(31),'submit') OR NOT private.payroll_can_v1(u(1),u(32),'pay')
 OR NOT private.payroll_can_v1(u(2),u(31),'pay') THEN RAISE EXCEPTION 'unrelated access lost'; END IF;
END $$;
UPDATE public.clubs SET owner_id=u(13) WHERE id=u(1);
UPDATE public.clubs SET owner_id=u(11) WHERE id=u(1);
DO $$ BEGIN
 IF private.payroll_can_v1(u(1),u(32),'pay') THEN RAISE EXCEPTION 'owner grant revived'; END IF;
 IF NOT private.payroll_can_v1(u(1),u(11),'pay') OR NOT private.payroll_can_v1(u(2),u(31),'pay')
 THEN RAISE EXCEPTION 'owner or tenant'; END IF;
END $$;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',true);
SELECT public.set_payroll_delegate_v1(u(1),u(21),u(31),'pay',true);
DO $$ BEGIN
 IF NOT private.payroll_can_v1(u(1),u(31),'pay') OR private.payroll_can_v1(u(1),u(31),'approve')
 THEN RAISE EXCEPTION 'explicit regrant'; END IF;
END $$;
DELETE FROM public.club_accountants WHERE id=u(21);
INSERT INTO public.club_accountants VALUES(u(21),u(1),u(31));
DO $$ BEGIN
 IF private.payroll_can_v1(u(1),u(31),'pay') THEN RAISE EXCEPTION 'reinsert revived'; END IF;
 IF (SELECT count(*) FROM private.payroll_delegation_v1 WHERE enabled)<>6
 OR (SELECT count(*) FROM private.payroll_delegation_v1 WHERE NOT enabled)<>5
 THEN RAISE EXCEPTION 'audit or idempotency'; END IF;
END $$;
\echo PASS-relink-owner-delete-and-independent-tenant
