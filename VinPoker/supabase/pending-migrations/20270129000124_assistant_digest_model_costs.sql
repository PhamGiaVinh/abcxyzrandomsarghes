-- Rollback: restore only assistant_owner_claim from 123, then drop
-- assistant_digest_model_costs(jsonb). Preserve all snapshots and receipts.
BEGIN;
CREATE FUNCTION public.assistant_digest_model_costs(costs jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE summary jsonb;
BEGIN
 IF costs->>'currency' IS DISTINCT FROM 'USD' OR costs->>'unit' IS DISTINCT FROM 'micros'
 OR jsonb_typeof(costs->'calls') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
 WITH items AS (
   SELECT item->>'request' AS ref, item->>'reserved' AS held, item->>'actual' AS paid,
     jsonb_typeof(item->'actual') AS paid_type, jsonb_typeof(item->'reserved') AS held_type
   FROM jsonb_array_elements(costs->'calls') item
 )
 SELECT jsonb_build_object('calls',count(*),'settled',count(paid),
   'actual',sum(CASE WHEN paid ~ '^(0|[1-9][0-9]{0,15})$' THEN paid::numeric END)::text,
   'held',coalesce(sum(CASE WHEN paid IS NULL AND held ~ '^[1-9][0-9]{0,15}$' THEN held::numeric END),0)::text)
 INTO summary FROM items
 HAVING count(*)=count(DISTINCT ref) AND count(*)=count(*) FILTER (WHERE
   ref ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   AND held_type='string' AND held ~ '^[1-9][0-9]{0,15}$'
   AND (paid_type='null' OR (paid_type='string' AND paid ~ '^(0|[1-9][0-9]{0,15})$')));
 RETURN summary;
END $$;
REVOKE ALL ON FUNCTION public.assistant_digest_model_costs(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; counts jsonb; amounts jsonb;
BEGIN
 job:=public.assistant_claim_before_bundles(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report#>'{bundles,counts}',public.assistant_digest_model_costs(report->'modelCosts')
 INTO STRICT counts,amounts FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF counts IS NOT NULL THEN job:=job||jsonb_build_object('bundles',counts); END IF;
 IF amounts IS NOT NULL THEN job:=job||jsonb_build_object('modelCosts',amounts); END IF;
 RETURN job;
END $$;
COMMIT;
