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
DECLARE job jsonb; n bigint; parts jsonb; split jsonb;
BEGIN
 job:=public.assistant_claim_before_followup_effort(p_club,p_bot);
 IF job IS NULL OR NOT job ? 'effort' THEN RETURN job; END IF;
 -- Match the two immutable sources by delivery, club, business day and revision.
 WITH snapshot AS (
   SELECT s.report,e.evidence
   FROM public.assistant_owner_deliveries d
   JOIN public.assistant_delivery_effort e USING(attempt)
   JOIN public.assistant_owner_support_days s USING(club_id,business_day,revision)
   WHERE d.attempt=(job->>'attempt')::uuid AND d.club_id=p_club AND d.bot=p_bot
     AND d.business_day=(job->>'day')::date AND d.revision=(job->>'revision')::integer
     AND e.evidence->>'club'=p_club::text AND e.evidence->>'day'=job->>'day'
     AND e.evidence->'revision'=job->'revision' AND jsonb_typeof(s.report->'verifiedCases')='object'
 ), expected AS (
   SELECT id,true AS ai FROM snapshot, jsonb_object_keys(report->'verifiedCases') k(id)
   UNION ALL
   SELECT id,false FROM snapshot, jsonb_array_elements_text(report#>'{sources,closed}') k(id)
   WHERE NOT coalesce((report->'closedForRelink') ? id,false)
 ), measured AS (
   SELECT c->>'id' AS id,c,CASE WHEN c ? 'previous' THEN 0 ELSE (c->>'median')::numeric END AS baseline,
     (c->>'handling')::numeric AS handling,(c->>'rework')::numeric AS rework,(c->>'saved')::numeric AS saved
   FROM snapshot,jsonb_array_elements(evidence->'cases') c
 )
 SELECT count(*) FILTER (WHERE c ? 'previous'),jsonb_build_object(
   'manual',sum(baseline),'handling',sum(handling),'rework',sum(rework)),
   jsonb_build_object('ai',coalesce(sum(saved) FILTER(WHERE ai),0),
     'staff',coalesce(sum(saved) FILTER(WHERE NOT ai),0))
 INTO n,parts,split FROM expected FULL JOIN measured USING(id)
 HAVING count(*)=(job#>>'{effort,cases}')::bigint AND count(*)>0
   AND count(*)=count(DISTINCT expected.id) AND count(*)=count(DISTINCT measured.id)
   AND count(*) FILTER(WHERE ai)=(job->>'verifiedCases')::bigint
   AND count(*) FILTER(WHERE NOT ai)=(job->>'closed')::bigint-(job->>'closedForRelink')::bigint
   AND count(*)=count(c->>'median') AND count(*)=count(handling) AND count(*)=count(rework)
   AND count(*)=count(saved) AND bool_and(saved=baseline-handling-rework AND NOT (ai AND c ? 'previous'));
 IF parts IS NULL OR (parts->>'manual')::numeric-(parts->>'handling')::numeric-(parts->>'rework')::numeric
   IS DISTINCT FROM (job#>>'{effort,savedSeconds}')::numeric THEN RETURN job-'effort'; END IF;
 IF n>0 THEN job:=jsonb_set(job,'{effort,followups}',to_jsonb(n)); END IF;
 job:=jsonb_set(job,'{effort,bySource}',split);
 RETURN jsonb_set(job,'{effort,seconds}',parts);
END $$;
COMMIT;
