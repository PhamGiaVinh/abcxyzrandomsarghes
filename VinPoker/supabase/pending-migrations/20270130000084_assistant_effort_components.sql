-- Owner aggregates only. Leave delivery receipts and existing grants unchanged.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_claim_before_food_margin(uuid,bigint)'::regprocedure)
     IS DISTINCT FROM '735535f965ddbe92df18451e66de607cb3ea5a8ed74b851f314943c860f1468c'
 THEN RAISE EXCEPTION 'effort claim definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_claim_before_food_margin(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; n bigint; parts jsonb;
BEGIN
 job:=public.assistant_claim_before_followup_effort(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'effort' THEN RETURN job; END IF;
 -- Use the frozen delivery evidence. A follow-up incurs time but no second manual credit.
 SELECT count(*) FILTER (WHERE c ? 'previous'), jsonb_build_object(
   'manual',sum(CASE WHEN c ? 'previous' THEN 0 ELSE (c->>'median')::numeric END),
   'handling',sum((c->>'handling')::numeric),'rework',sum((c->>'rework')::numeric))
 INTO n,parts FROM public.assistant_delivery_effort e
 CROSS JOIN LATERAL jsonb_array_elements(e.evidence->'cases') c
 WHERE e.attempt=(job->>'attempt')::uuid AND e.evidence->>'club'=p_club::text
 AND e.evidence->>'day'=job->>'day' AND e.evidence->'revision'=job->'revision'
 HAVING count(*)=(job#>>'{effort,cases}')::bigint AND count(*)>0
 AND count(*)=count(DISTINCT c->>'id')
 AND count(*)=count(c->>'median') AND count(*)=count(c->>'handling') AND count(*)=count(c->>'rework');
 IF parts IS NULL OR (parts->>'manual')::numeric-(parts->>'handling')::numeric-(parts->>'rework')::numeric
   IS DISTINCT FROM (job#>>'{effort,savedSeconds}')::numeric THEN RETURN job-'effort'; END IF;
 IF n>0 THEN job:=jsonb_set(job,'{effort,followups}',to_jsonb(n)); END IF;
 RETURN jsonb_set(job,'{effort,seconds}',parts);
END $$;
COMMIT;
