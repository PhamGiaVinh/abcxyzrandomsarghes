\i supabase/pending-migrations/20270129000055_assistant_ride_manifest.sql
DO $$
DECLARE a uuid:='92000000-0000-4000-8000-000000000001'; b uuid:='92000000-0000-4000-8000-000000000002';
 checks jsonb:='{}'; manifest jsonb;
 sent bigint:=floor(extract(epoch FROM now())); ride uuid; slot_id uuid; old_link uuid; draft uuid; first_id uuid; second_id uuid; v jsonb;
BEGIN
 SELECT (result#>>'{orders,0,id}')::uuid,(result#>>'{orders,0,slots,0,id}')::uuid INTO STRICT ride,slot_id
 FROM public.assistant_journeys WHERE request_id=3;
 SET LOCAL ROLE service_role;
 IF public.assistant_arrival_preview(a,411,82,ride,1,sent,'VN123',now()) IS NOT NULL
 OR public.assistant_arrival_preview(b,411,81,ride,1,sent,'VN123',now()) IS NOT NULL
 OR public.assistant_arrival_preview(a,411,81,ride,1,sent,'Flight A',now()) IS NOT NULL
 THEN RAISE EXCEPTION 'scope'; END IF;
 checks:=checks||jsonb_build_object('T253','wrong peer, club and invalid flight refused');
 first_id:=(public.assistant_arrival_preview(a,411,81,ride,1,sent,'VN123',now())->>'id')::uuid;
 IF first_id IS NULL OR public.assistant_arrival_confirm(a,411,82,first_id)
 OR public.assistant_arrival_preview(a,411,81,ride,1,sent,'VN124',now()) IS NOT NULL
 THEN RAISE EXCEPTION 'draft'; END IF;
 checks:=checks||jsonb_build_object('T254',first_id);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF public.assistant_arrival_list(a,slot_id)<>'[]'::jsonb THEN RAISE EXCEPTION 'draft exposed'; END IF;
 v:=public.assistant_ride_manifest(a,slot_id);
 IF v->'orders' IS DISTINCT FROM jsonb_build_array(jsonb_build_object('ride',ride,'pending',false,'arrival',NULL))
 THEN RAISE EXCEPTION 'draft or missing order'; END IF;
 checks:=checks||jsonb_build_object('T255',jsonb_build_object('ride',v#>'{orders,0,ride}','arrivalHidden',v#>'{orders,0,arrival}'='null'::jsonb));
 BEGIN
 PERFORM public.assistant_ride_manifest(b,slot_id);
 RAISE EXCEPTION 'cross club manifest'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 checks:=checks||jsonb_build_object('T256','42501');
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_arrival_confirm(a,411,81,first_id) OR NOT public.assistant_arrival_confirm(a,411,81,first_id)
 THEN RAISE EXCEPTION 'confirm'; END IF;
 checks:=checks||jsonb_build_object('T257',first_id);
 second_id:=(public.assistant_arrival_preview(a,411,81,ride,2,sent,'VN123',now()+interval '26 hours')->>'id')::uuid;
 IF second_id IS NULL OR public.assistant_arrival_confirm(a,411,81,first_id)
 THEN RAISE EXCEPTION 'stale'; END IF;
 checks:=checks||jsonb_build_object('T258','old confirmation rejected');
 SET LOCAL ROLE authenticated;
 IF public.assistant_arrival_list(a,slot_id)#>>'{0,needs_review}' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'prior lost'; END IF;
 checks:=checks||jsonb_build_object('T259','prior ETA still current');
 SET LOCAL ROLE service_role;
 IF NOT public.assistant_arrival_confirm(a,411,81,second_id) THEN RAISE EXCEPTION 'update'; END IF;
 checks:=checks||jsonb_build_object('T260',second_id);
 SET LOCAL ROLE authenticated;
 v:=public.assistant_arrival_list(a,slot_id);
 IF jsonb_array_length(v)<>1 OR NOT v @> '[{"needs_review":true,"flight":"VN123","source":"player"}]'
 THEN RAISE EXCEPTION 'latest'; END IF;
 checks:=checks||jsonb_build_object('T261',v#>'{0,needs_review}');
 IF public.assistant_ride_manifest(a,slot_id)#>'{orders,0,arrival}' IS DISTINCT FROM v->0
 THEN RAISE EXCEPTION 'manifest ETA'; END IF;
 checks:=checks||jsonb_build_object('T262',jsonb_build_object('matchesLatest',true,'ride',ride));
 BEGIN
 SET LOCAL ROLE service_role;
 PERFORM public.assistant_service_cancel_request(a,411,81,ride,sent,true);
 SET LOCAL ROLE authenticated;
 manifest:=public.assistant_ride_manifest(a,slot_id);
 IF manifest#>>'{orders,0,pending}' IS DISTINCT FROM 'true' OR manifest#>>'{orders,0,ride}' IS DISTINCT FROM ride::text
 THEN RAISE EXCEPTION 'pending pickup'; END IF;
 PERFORM public.assistant_service_cancel_decide(a,ride,true,'TEST-REF');
 checks:=checks||jsonb_build_object('T263',manifest#>'{orders,0,pending}');
 manifest:=public.assistant_ride_manifest(a,slot_id);
 IF manifest->'orders' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'cancelled pickup'; END IF;
 checks:=checks||jsonb_build_object('T264',manifest->'orders');
 RAISE EXCEPTION 'rollback test cancellation' USING ERRCODE='P0550';
 EXCEPTION WHEN SQLSTATE 'P0550' THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
 BEGIN
 PERFORM public.assistant_ride_manifest(a,slot_id);
 RAISE EXCEPTION 'foreign owner'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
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
 SELECT id INTO STRICT old_link FROM public.assistant_links WHERE bot=411 AND chat=81 AND revoked_at IS NULL;
 draft:=(public.assistant_arrival_preview(a,411,81,ride,5,sent,'VN125',now())->>'id')::uuid;
 IF draft IS NULL THEN RAISE EXCEPTION 'missing draft'; END IF;
 UPDATE public.assistant_arrivals SET proposed_at=now()-interval '10 minutes' WHERE id IN (draft,second_id);
 IF public.assistant_arrival_confirm(a,411,81,draft) THEN RAISE EXCEPTION 'expired draft confirmed'; END IF;
 IF public.assistant_expire_arrival_drafts()<>1 THEN RAISE EXCEPTION 'first cleanup'; END IF;
 IF public.assistant_expire_arrival_drafts()<>0 THEN RAISE EXCEPTION 'repeated cleanup'; END IF;
 IF NOT EXISTS(SELECT FROM public.assistant_arrivals WHERE id=second_id AND confirmed_at IS NOT NULL)
 OR EXISTS(SELECT FROM public.assistant_arrivals WHERE id=draft) THEN RAISE EXCEPTION 'expiry scope'; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r
 WHERE has_function_privilege(r,'public.assistant_expire_arrival_drafts()','EXECUTE'))
 THEN RAISE EXCEPTION 'worker exposed'; END IF;
 draft:=(public.assistant_arrival_preview(a,411,81,ride,6,sent,'VN126',now())->>'id')::uuid;
 IF draft IS NULL OR public.assistant_expire_arrival_drafts()<>0 THEN RAISE EXCEPTION 'fresh draft'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.assistant_unlink(a,old_link) THEN RAISE EXCEPTION 'foreign unlink'; END IF;
 PERFORM set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
 IF NOT public.assistant_unlink(a,old_link) THEN RAISE EXCEPTION 'unlink'; END IF;
 IF public.assistant_ride_manifest(a,slot_id)->'orders' IS DISTINCT FROM jsonb_build_array(jsonb_build_object('ride',ride,'pending',false,'arrival',NULL))
 THEN RAISE EXCEPTION 'unlink changed booking or leaked flight'; END IF;
 IF public.assistant_arrival_list(a,slot_id)<>'[]'::jsonb THEN RAISE EXCEPTION 'old arrival still visible'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.assistant_arrivals WHERE id IN (draft,second_id))
 THEN RAISE EXCEPTION 'arrival details retained'; END IF;
 IF EXISTS(SELECT FROM public.assistant_journeys j WHERE j.request_id=5 AND
 (public.assistant_journey_confirm(a,411,81,j.id) IS NOT NULL OR public.assistant_journey_status(a,411,81,j.id) IS NOT NULL))
 THEN RAISE EXCEPTION 'revoked'; END IF;
 IF public.assistant_arrival_confirm(a,411,81,second_id)
 OR (SELECT reserved FROM public.assistant_inventory WHERE id=slot_id)<>1 THEN RAISE EXCEPTION 'revocation or stock'; END IF;
 PERFORM set_config('test.arrival_checks',checks::text,false);
END $$;
SELECT 'JOURNEY='||current_setting('test.arrival_checks');
SELECT 'PASS scoped arrival consent, replay, delayed flight review, revocation and unchanged seat capacity';
