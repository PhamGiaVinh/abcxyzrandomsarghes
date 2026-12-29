-- After 134 and 137. Rollback: drop the wrapper and rename
-- assistant_queue_before_intake back to assistant_queue_counts. Retain snapshots.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_intake;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_intake(r);
 cases jsonb:=r->'standaloneCases'; activity jsonb:=r->'activity';
 k text; total bigint; distinct_sources bigint; valid bigint;
 verified bigint; staff bigint; pending bigint; uncertain bigint;
BEGIN
 IF q->'staffRequests' IS NULL OR jsonb_typeof(cases) IS DISTINCT FROM 'object'
 OR jsonb_typeof(r->'verifiedCases') IS DISTINCT FROM 'object'
 OR jsonb_typeof(r#>'{feedback,resolved}') IS DISTINCT FROM 'array' THEN RETURN q; END IF;
 FOREACH k IN ARRAY ARRAY['answers','offers','unconfirmed','decisions','clarifications'] LOOP
   IF jsonb_typeof(activity->k) IS DISTINCT FROM 'array' THEN RETURN q; END IF;
 END LOOP;
 -- No live lookup. Only count each intake once and require a unique source
 -- in this revision. Never send event keys or customer identifiers.
 WITH sources AS (
   SELECT s.id,min(a.kind) AS kind FROM jsonb_each(activity) a(kind,items)
   CROSS JOIN LATERAL jsonb_array_elements_text(
     CASE WHEN a.kind IN ('answers','offers','unconfirmed','decisions','clarifications')
       THEN a.items ELSE '[]'::jsonb END) s(id)
   GROUP BY s.id HAVING count(*)=1
 ), votes AS (
   SELECT v.value AS id,count(*) AS n FROM jsonb_each_text(r->'verifiedCases') v
   GROUP BY v.value
 ), resolved AS (
   SELECT DISTINCT value AS id FROM jsonb_array_elements_text(r#>'{feedback,resolved}')
 ), intake AS (
   SELECT key AS ticket,value->>'source' AS id,value->>'outcome' AS outcome
   FROM jsonb_each(cases)
 )
 SELECT count(*),count(DISTINCT i.id),
   count(*) FILTER (WHERE i.ticket ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     AND i.id ~ '^[1-9][0-9]{0,15}:[0-9]{1,16}$'
     AND s.kind IN ('answers','offers','unconfirmed')
     AND (i.outcome='verified')=(v.id IS NOT NULL)
     AND (i.outcome<>'verified' OR (s.kind='answers' AND v.n=1 AND f.id IS NOT NULL))
     AND (i.outcome<>'staff' OR s.kind='offers')),
   count(*) FILTER (WHERE outcome='verified'),count(*) FILTER (WHERE outcome='staff'),
   count(*) FILTER (WHERE outcome='open'),count(*) FILTER (WHERE outcome='unknown')
 INTO total,distinct_sources,valid,verified,staff,pending,uncertain
 FROM intake i LEFT JOIN sources s USING(id) LEFT JOIN votes v USING(id) LEFT JOIN resolved f USING(id);
 IF total=0 OR total<>distinct_sources OR total<>valid OR total<>verified+staff+pending+uncertain
 OR staff>(q->>'staffRequests')::bigint THEN RETURN q; END IF;
 RETURN q||jsonb_build_object('intakeTotal',total,'intakeVerified',verified,
   'intakeStaff',staff,'intakeOpen',pending,'intakeUnknown',uncertain);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
