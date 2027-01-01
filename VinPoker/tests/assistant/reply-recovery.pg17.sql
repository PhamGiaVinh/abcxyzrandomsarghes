-- Disposable two-club handoff fixture. Leave all original jobs for the browser probes.
BEGIN;
DO $$
DECLARE
 a uuid:='92000000-0000-4000-8000-000000000001';
 b uuid:='92000000-0000-4000-8000-000000000002';
 agent uuid:='91000000-0000-4000-8000-000000000002';
 job jsonb; k uuid; token uuid; ticket uuid; rev text; peer bigint; other uuid;
BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
   CROSS JOIN unnest(ARRAY['public.assistant_claim_reply_before_recovery(uuid,bigint)',
    'public.assistant_claim_staff_reply_before_recovery(uuid,bigint)']) fn
   WHERE has_function_privilege(role_name,fn,'EXECUTE'))
 THEN RAISE EXCEPTION 'claim bypass grant'; END IF;
 SET LOCAL ROLE service_role;
 job:=public.assistant_claim_staff_reply(a,721);
 k:=(job->>'key')::uuid; token:=(job->>'attempt')::uuid; peer:=(job->>'chatId')::bigint;
 RESET ROLE;
 SELECT case_id INTO STRICT ticket FROM public.assistant_staff_outbox WHERE request_id=k;
 SELECT max(id)::text INTO STRICT rev FROM public.assistant_case_events WHERE case_id=ticket;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',agent::text,true);
 BEGIN
   PERFORM public.assistant_case_action(a,ticket,'return',rev);
   RAISE EXCEPTION 'released live staff attempt';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
 RESET ROLE;
 UPDATE public.assistant_staff_outbox SET claimed_at=statement_timestamp()-interval '6 minutes' WHERE request_id=k;
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_claim_staff_reply(b,721);
 PERFORM public.assistant_claim_staff_reply(a,722);
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=k AND state='sending')
 THEN RAISE EXCEPTION 'wrong club or bot recovered staff'; END IF;
 SET LOCAL ROLE service_role;
 job:=public.assistant_claim_staff_reply(a,721);
 other:=(job->>'key')::uuid;
 PERFORM public.assistant_claim_staff_reply(a,721);
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=k AND state='unknown'
    AND attempt=token AND message_id IS NULL AND finished_at IS NOT NULL)
 THEN RAISE EXCEPTION 'stranded staff claim'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_staff_outbox WHERE request_id=other AND state='sending')
 OR public.assistant_authorize_staff_reply(a,721,peer,k,token)
 THEN RAISE EXCEPTION 'fresh claim lost or old attempt still valid'; END IF;
 BEGIN
   PERFORM public.assistant_finish_staff_reply(a,k,token,999);
   RAISE EXCEPTION 'late staff receipt accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'attempt mismatch' THEN RAISE; END IF; END;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_case_action(a,ticket,'return',rev);
 RESET ROLE;
 SELECT max(id)::text INTO STRICT rev FROM public.assistant_case_events WHERE case_id=ticket;
 INSERT INTO public.assistant_replies(event_key,club_id,chat_id,locale,sources,needs_staff)
 VALUES('721:88001',a,peer,'vi','[]',true);
 SET LOCAL ROLE service_role;
 job:=public.assistant_claim_reply(a,721);
 IF job->>'key' IS DISTINCT FROM '721:88001' THEN RAISE EXCEPTION 'missing auto claim'; END IF;
 token:=(job->>'attempt')::uuid;
 RESET ROLE;
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.assistant_case_action(a,ticket,'take',rev);
   RAISE EXCEPTION 'overlapping auto and staff';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
 RESET ROLE;
 UPDATE public.assistant_replies SET claimed_at=statement_timestamp()-interval '6 minutes' WHERE event_key='721:88001';
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_claim_reply(b,721);
 PERFORM public.assistant_claim_reply(a,722);
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_replies WHERE event_key='721:88001' AND state='sending')
 THEN RAISE EXCEPTION 'wrong club or bot recovered auto'; END IF;
 SET LOCAL ROLE service_role;
 IF public.assistant_claim_reply(a,721) IS NOT NULL THEN RAISE EXCEPTION 'replayed auto'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_replies WHERE event_key='721:88001' AND state='unknown'
    AND attempt=token AND message_id IS NULL AND finished_at IS NOT NULL)
 THEN RAISE EXCEPTION 'stranded auto claim'; END IF;
 BEGIN
   PERFORM public.assistant_finish_reply(a,'721:88001',token,999);
   RAISE EXCEPTION 'late auto receipt accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'attempt mismatch' THEN RAISE; END IF; END;
 SET LOCAL ROLE authenticated;
 PERFORM public.assistant_case_action(a,ticket,'take',rev);
 RESET ROLE;
 IF NOT EXISTS(SELECT FROM public.assistant_support_cases WHERE id=ticket AND assigned_to=agent AND state='assigned')
 THEN RAISE EXCEPTION 'staff cannot resume'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS recovery after missing receipts, active guard, correct bot and club, no replay, staff return and takeover';
