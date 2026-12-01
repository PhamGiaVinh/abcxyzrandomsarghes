-- Run only on the isolated synthetic fixture; all mutations roll back.
BEGIN;
DO $test$
DECLARE f jsonb:=current_setting('vinpoker.test.refund387_fixture')::jsonb;
 actor uuid:=(f#>>'{refundActors,floor}')::uuid; owner_id uuid:=(f->>'owner')::uuid;
 club uuid:=(f->>'club')::uuid; tour uuid:=(f->>'flightA')::uuid;
 source jsonb:=f#>'{sources,2}'; requested jsonb; result jsonb; rid uuid; before_money text;
BEGIN
 IF current_database() NOT LIKE 'vinpoker_e08_floor387_%' THEN RAISE EXCEPTION 'isolated fixture required'; END IF;
 SELECT md5(coalesce(jsonb_agg(to_jsonb(m)ORDER BY id),'[]')::text) INTO before_money FROM public.cashier_buyin_movements m;
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 requested:=public.cashier_request_refund_v1((source->>'registration')::uuid,'TEST387 scoped native read fixture');
 IF requested->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'request failed %',requested;END IF;
 rid:=(requested->>'refund_id')::uuid;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 result:=public.cashier_floor_refunds_v1(tour);
 IF result->>'ok' IS DISTINCT FROM 'true' OR result->>'actor_id' IS DISTINCT FROM actor::text
 OR result->>'club_id' IS DISTINCT FROM club::text OR result->>'tournament_id' IS DISTINCT FROM tour::text
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'rows')r WHERE r->>'id'=rid::text AND r->>'status'='requested')
 THEN RAISE EXCEPTION 'scoped requested read failed %',result;END IF;
 result:=public.cashier_floor_clear_refund_v1(rid);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'clearance failed %',result;END IF;
 result:=public.cashier_floor_refunds_v1(tour);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'rows')r WHERE r->>'id'=rid::text AND r->>'status'='floor_cleared')
 THEN RAISE EXCEPTION 'cleared read missing';END IF;
 PERFORM set_config('request.jwt.claim.sub',(f#>>'{refundActors,cashier}'),true);
 result:=public.cashier_floor_refunds_v1(tour);
 IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'cashier must not read Floor private requests';END IF;
 PERFORM set_config('request.jwt.claim.sub',NULL,true);
 result:=public.cashier_floor_refunds_v1(tour);
 IF result->>'error' IS DISTINCT FROM 'actor_not_allowed' THEN RAISE EXCEPTION 'anonymous actor allowed';END IF;
 IF (SELECT md5(coalesce(jsonb_agg(to_jsonb(m)ORDER BY id),'[]')::text)FROM public.cashier_buyin_movements m) IS DISTINCT FROM before_money
 THEN RAISE EXCEPTION 'clearance changed money';END IF;
END $test$;
ROLLBACK;
