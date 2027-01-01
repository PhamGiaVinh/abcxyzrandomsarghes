-- Owner aggregates only. Leave delivery receipts and existing grants unchanged.
BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_claim_before_food_margin(uuid,bigint)'::regprocedure)
     IS DISTINCT FROM '02a9018c02008e5e232fdd6d31cc9f313157efe57c1ab091b8ed58d1ea245d3f'
 THEN RAISE EXCEPTION 'effort claim definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_claim_before_food_margin(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; n bigint;
BEGIN
 job:=public.assistant_claim_before_followup_effort(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'effort' THEN RETURN job; END IF;
 SELECT count(*) INTO n FROM public.assistant_delivery_effort e
 CROSS JOIN LATERAL jsonb_array_elements(e.evidence->'cases') c
 WHERE e.attempt=(job->>'attempt')::uuid AND e.evidence->>'club'=p_club::text
 AND e.evidence->>'day'=job->>'day' AND e.evidence->'revision'=job->'revision' AND c ? 'previous';
 IF n>0 THEN RETURN jsonb_set(job,'{effort,followups}',to_jsonb(n)); END IF;
 RETURN job;
END $$;
COMMIT;
