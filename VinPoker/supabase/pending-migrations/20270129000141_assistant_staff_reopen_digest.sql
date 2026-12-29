-- After 138 and 140. Drop the wrapper and restore the original name of
-- assistant_queue_before_reopen for rollback. Keep all stored evidence.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_reopen;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_reopen(r);
 evidence jsonb:=r->'staffReopen7'; eligible jsonb:=evidence->'eligible';
 excluded jsonb:=evidence->'unobserved'; pairs jsonb:=evidence->'reopened';
 tickets bigint; distinct_ids bigint; numerator bigint;
BEGIN
 IF q IS NULL OR jsonb_typeof(eligible) IS DISTINCT FROM 'array'
 OR jsonb_typeof(excluded) IS DISTINCT FROM 'array'
 OR jsonb_typeof(pairs) IS DISTINCT FROM 'object' THEN RETURN q; END IF;
 -- All measured roots, excluded roots and successor tickets are disjoint.
 WITH all_ids AS (
   SELECT value AS id FROM jsonb_array_elements_text(eligible||excluded)
   UNION ALL SELECT value FROM jsonb_each_text(pairs)
 )
 SELECT count(*),count(DISTINCT id) FILTER(
   WHERE id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 INTO tickets,distinct_ids FROM all_ids;
 IF tickets<>distinct_ids OR EXISTS(SELECT FROM jsonb_object_keys(pairs) x(id)
   WHERE NOT (eligible ? x.id)) THEN RETURN q; END IF;
 numerator:=tickets-jsonb_array_length(eligible)-jsonb_array_length(excluded);
 RETURN q||jsonb_build_object('reopenEligible',jsonb_array_length(eligible),
   'reopened',numerator,'reopenExcluded',jsonb_array_length(excluded));
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
