-- Rollback: drop only assistant_link_case_costs. Retain existing snapshots.
BEGIN;
CREATE FUNCTION public.assistant_link_case_costs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE links jsonb;
BEGIN
 -- Use the same cohort as assistant_work_report. Only the initiating question
 -- is attributable. A different day, unrelated call or ambiguous match stays unallocated.
 WITH candidates AS (
  SELECT c.id,c.offer_key AS event_key
  FROM jsonb_array_elements_text(NEW.report#>'{sources,closed}') k(id)
  JOIN public.assistant_support_cases c ON c.id=k.id::uuid AND c.club_id=NEW.club_id
  WHERE NOT coalesce((NEW.report->'closedForRelink') ? k.id,false)
  UNION ALL
  SELECT v.id,v.event_key FROM jsonb_each_text(NEW.report->'verifiedCases') k(id,event_key)
  JOIN public.assistant_verified_cases v ON v.id=k.id::uuid AND v.event_key=k.event_key
 ), fingerprints AS (
  -- budgetSelector.ts requestId: compact JSON array, first 16 digest bytes, UUID v8.
  SELECT c.id,c.event_key,substring(sha256(convert_to(
    '["concierge","'||NEW.club_id::text||'","'||c.event_key||'"]','UTF8')) FROM 1 FOR 16) AS digest
  FROM candidates c JOIN public.assistant_replies r ON r.event_key=c.event_key AND r.club_id=NEW.club_id
  WHERE c.event_key ~ '^[0-9]+:[0-9]+$'
 ), mapped AS (
  SELECT id,event_key,encode(set_byte(set_byte(digest,6,(get_byte(digest,6)&15)|128),
    8,(get_byte(digest,8)&63)|128),'hex')::uuid AS request_id FROM fingerprints
 ), matched AS (
  SELECT m.*,count(*) OVER(PARTITION BY request_id) AS matches
  FROM mapped m JOIN jsonb_array_elements(NEW.report#>'{modelCosts,calls}') item
  ON item->>'dept'='concierge' AND (item->>'request')::uuid=m.request_id
 )
 SELECT coalesce(jsonb_object_agg(request_id,jsonb_build_object('caseId',id,'event',event_key)),'{}')
 INTO links FROM matched WHERE matches=1;
 NEW.report:=jsonb_set(NEW.report,'{modelCosts,links}',links);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.assistant_link_case_costs() FROM PUBLIC,anon,authenticated,service_role;
-- Runs after assistant_capture_model_costs and assistant_capture_verified_cases.
CREATE TRIGGER assistant_link_case_costs BEFORE INSERT ON public.assistant_owner_support_days
FOR EACH ROW EXECUTE FUNCTION public.assistant_link_case_costs();
COMMIT;
