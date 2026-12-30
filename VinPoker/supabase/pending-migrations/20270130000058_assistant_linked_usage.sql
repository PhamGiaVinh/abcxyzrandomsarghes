-- Aggregate only the frozen report. Do not send request, event or receipt IDs.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_linked_usage;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_linked_usage(r); summary jsonb;
BEGIN
 IF NOT (q ? 'directTurns') THEN RETURN q; END IF;
 -- The previous projection checks local parent references and opening evidence.
 -- Walk from the openings as well, excluding disconnected cycles and reused IDs.
 WITH RECURSIVE openings AS (
   SELECT key AS id,value->>'source' AS event,value AS charge
   FROM jsonb_each(r->'intakeUsage')
 ), turns AS (
   SELECT value->>'case' AS id,key AS event,value->>'parent' AS parent,value AS charge
   FROM jsonb_each(r->'directTurns')
 ), reachable(id,event) AS (
   SELECT id,event FROM openings
   UNION
   SELECT t.id,t.event FROM reachable p JOIN turns t ON t.id=p.id AND t.parent=p.event
 ), charges AS (
   SELECT id,event,charge FROM openings
   UNION ALL SELECT id,event,charge FROM turns
 ), totals AS (
   SELECT id,bool_or(charge->>'state'='used') AS used,
     bool_or(charge->>'state'='pending') AS pending,
     sum((charge->>'micros')::numeric) AS micros,
     r->'standaloneCases'->id->>'outcome'='verified' AS verified
   FROM charges GROUP BY id
 )
 SELECT jsonb_build_object(
   'without',count(*) FILTER(WHERE NOT used AND NOT pending),
   'unknown',count(*) FILTER(WHERE NOT used AND pending),
   'verifiedPending',count(*) FILTER(WHERE verified AND pending),
   'verifiedMicros',CASE WHEN count(*) FILTER(WHERE verified AND pending)=0
     THEN sum(micros) FILTER(WHERE verified)::text END)
 INTO summary FROM totals
 HAVING count(*)=(q->>'intakeTotal')::bigint
   AND count(*) FILTER(WHERE verified)=(q->>'intakeVerified')::bigint
   AND (SELECT count(*) FROM reachable)=(SELECT count(*) FROM charges)
   AND (SELECT count(*)=count(DISTINCT event) AND count(*)=count(DISTINCT charge->>'request')
     AND bool_and((event ~ '^[1-9][0-9]{0,15}:[0-9]{1,16}$'
       AND charge->>'request' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       AND CASE WHEN charge->>'state'='no_hold' THEN charge->'day'='null'::jsonb
           ELSE charge->>'day' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' END) IS TRUE)
     FROM charges);
 IF summary IS NULL THEN RETURN q-'directTurns'; END IF;
 RETURN jsonb_set(q,'{directTurns,usage}',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
