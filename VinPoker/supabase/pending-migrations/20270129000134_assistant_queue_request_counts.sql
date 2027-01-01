-- After 129 and 133. Roll back together by dropping the new queue_counts
-- wrapper and restoring the original name of assistant_queue_before_roots.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_roots;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE summary jsonb:=public.assistant_queue_before_roots(r);
 roots jsonb:=r->'staffRequestRoots'; distinct_requests bigint;
BEGIN
 IF summary IS NULL OR jsonb_typeof(roots) IS DISTINCT FROM 'object' THEN RETURN summary; END IF;
 -- Match the web reader: complete opened ticket coverage and canonical
 -- roots. A previous-day root need not itself be in the opening cohort.
 IF (SELECT count(*) FROM jsonb_object_keys(roots))<>jsonb_array_length(r#>'{sources,opened}')
 OR EXISTS(SELECT FROM jsonb_array_elements_text(r#>'{sources,opened}') t(id)
           WHERE NOT (roots ? t.id))
 OR EXISTS(SELECT FROM jsonb_each_text(roots) t(ticket,root)
           WHERE root IS NULL OR root !~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
              OR (roots ? root AND roots->>root IS DISTINCT FROM root))
 THEN RETURN summary; END IF;
 SELECT count(DISTINCT value) INTO distinct_requests FROM jsonb_each_text(roots);
 RETURN summary||jsonb_build_object('staffRequests',distinct_requests);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
