DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 sent bigint:=floor(extract(epoch FROM now())); ride uuid; slot_id uuid; first_id uuid; second_id uuid; v jsonb;
BEGIN
 SELECT (result#>>'{orders,0,id}')::uuid,(result#>>'{orders,0,slots,0,id}')::uuid INTO STRICT ride,slot_id
 FROM public.assistant_journeys WHERE request_id=3;
 SET LOCAL ROLE service_role;
 IF public.assistant_arrival_preview(a,411,82,ride,1,sent,'VN123',now()) IS NOT NULL
 OR public.assistant_arrival_preview(b,411,81,ride,1,sent,'VN123',now()) IS NOT NULL
 OR public.assistant_arrival_preview(a,411,81,ride,1,sent,'Flight A',now()) IS NOT NULL
 THEN RAISE EXCEPTION 'scope'; END IF;
 first_id:=(public.assistant_arrival_preview(a,411,81,ride,1,sent,'VN123',now())->>'id')::uuid;
 IF first_id IS NULL OR public.assistant_arrival_confirm(a,411,82,first_id)
 OR public.assistant_arrival_preview(a,411,81,ride,1,sent,'VN124',now()) IS NOT NULL
 THEN RAISE EXCEPTION 'draft'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_arrival_list(a,slot_id)<>'[]'::jsonb THEN RAISE EXCEPTION 'draft exposed'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_arrival_confirm(a,411,81,first_id) OR NOT public.assistant_arrival_confirm(a,411,81,first_id)
 THEN RAISE EXCEPTION 'confirm'; END IF;
 second_id:=(public.assistant_arrival_preview(a,411,81,ride,2,sent,'VN123',now()+interval '26 hours')->>'id')::uuid;
 IF second_id IS NULL OR public.assistant_arrival_confirm(a,411,81,first_id)
 THEN RAISE EXCEPTION 'stale'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_arrival_list(a,slot_id)#>>'{0,needs_review}' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'prior lost'; END IF;
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_arrival_confirm(a,411,81,second_id) THEN RAISE EXCEPTION 'update'; END IF;
 SET LOCAL ROLE authenticated;
 v:=public.assistant_arrival_list(a,slot_id);
 IF jsonb_array_length(v)<>1 OR NOT v @> '[{"needs_review":true,"flight":"VN123","source":"player"}]'
 THEN RAISE EXCEPTION 'latest'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
 PERFORM public.assistant_arrival_list(a,slot_id);
 RAISE EXCEPTION 'unauthorized'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL ROLE service_role;
 IF public.assistant_arrival_withdraw(a,411,82,ride,3,sent)
 OR public.assistant_arrival_withdraw(b,411,81,ride,3,sent)
 OR public.assistant_arrival_withdraw(a,411,81,ride,3,sent-600)
 OR NOT public.assistant_arrival_withdraw(a,411,81,ride,3,sent)
 OR NOT public.assistant_arrival_withdraw(a,411,81,ride,3,sent)
 OR public.assistant_arrival_confirm(a,411,81,second_id)
 OR public.assistant_arrival_preview(a,411,81,ride,2,sent,'VN123',now()) IS NOT NULL
 THEN RAISE EXCEPTION 'withdrawal scope or replay'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.assistant_arrivals WHERE id IN (first_id,second_id))
 OR (SELECT count(*) FROM public.assistant_arrival_withdrawals)<>1 THEN RAISE EXCEPTION 'withdrawal storage'; END IF;
 second_id:=(public.assistant_arrival_preview(a,411,81,ride,4,sent,'VN124',now())->>'id')::uuid;
 IF second_id IS NULL OR NOT public.assistant_arrival_confirm(a,411,81,second_id)
 OR public.assistant_arrival_withdraw(a,411,81,ride,3,sent) THEN RAISE EXCEPTION 'old withdrawal'; END IF;
 UPDATE public.assistant_links SET revoked_at=now() WHERE bot=411;
 IF EXISTS(SELECT FROM public.assistant_journeys j WHERE j.request_id=5 AND
 (public.assistant_journey_confirm(a,411,81,j.id) IS NOT NULL OR public.assistant_journey_status(a,411,81,j.id) IS NOT NULL))
 THEN RAISE EXCEPTION 'revoked'; END IF;
 IF public.assistant_arrival_confirm(a,411,81,second_id)
 OR (SELECT reserved FROM public.assistant_inventory WHERE id=slot_id)<>1 THEN RAISE EXCEPTION 'revocation or stock'; END IF;
END $$;
SELECT 'PASS scoped arrival consent, replay, delayed flight review, revocation and unchanged seat capacity';
