-- Only in the disposable two-club fixture. RESTART is transactional.
BEGIN;
ALTER TABLE public.assistant_case_events ALTER COLUMN id RESTART WITH 99;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 ticket uuid; rev text;
BEGIN
 SELECT id INTO STRICT ticket FROM public.assistant_support_cases WHERE decision_key='721:1489';
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 PERFORM public.assistant_case_action(a,ticket,'take','0');
 PERFORM public.assistant_case_action(a,ticket,'return','99');
 SELECT item->>'actionRevision' INTO STRICT rev FROM jsonb_array_elements(public.assistant_inbox(a)) item
   WHERE item->>'id'=ticket::text;
 IF rev IS DISTINCT FROM '100' THEN RAISE EXCEPTION 'missing numeric revision'; END IF;
 BEGIN
   PERFORM public.assistant_case_action(a,ticket,'take','99');
   RAISE EXCEPTION 'stale revision 99 accepted after 100';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'refresh ticket' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.assistant_case_action(b,ticket,'take',rev);
   RAISE EXCEPTION 'wrong tenant accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.assistant_case_action(a,ticket,'take',rev);
 IF public.assistant_staff_send(a,ticket,gen_random_uuid(),'stale TEST','99') IS DISTINCT FROM 'stale'
 THEN RAISE EXCEPTION 'stale reply'; END IF;
 BEGIN
   PERFORM public.assistant_case_action(a,ticket,'close','99');
   RAISE EXCEPTION 'stale close after reassignment';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'refresh ticket' THEN RAISE; END IF; END;
 PERFORM public.assistant_case_action(a,ticket,'close','101');
 RESET ROLE;
 IF (SELECT array_agg(action ORDER BY id) FROM public.assistant_case_events WHERE case_id=ticket)
    IS DISTINCT FROM ARRAY['take','return','take','close']
    OR EXISTS(SELECT FROM public.assistant_staff_outbox WHERE case_id=ticket)
 THEN RAISE EXCEPTION 'unexpected side effects'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS handoff 99 to 100, stale take, cross-club, reassignment, stale send and close';
