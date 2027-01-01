-- Rollback: drop the wrapper, rename assistant_claim_before_queue to
-- assistant_owner_claim and restore its service_role grant. Keep all snapshots.
BEGIN;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE s jsonb:=r->'sources'; k text; states jsonb; prior bigint; remaining bigint;
BEGIN
 FOREACH k IN ARRAY ARRAY['opened','closed','waiting','assigned'] LOOP
   IF jsonb_typeof(s->k) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
   IF r->k IS DISTINCT FROM to_jsonb(jsonb_array_length(s->k)) THEN RETURN NULL; END IF;
 END LOOP;
 states:=(s->'waiting')||(s->'assigned')||(s->'closed');
 IF r->'backlog' IS DISTINCT FROM to_jsonb(jsonb_array_length(s->'waiting')+jsonb_array_length(s->'assigned'))
 OR (SELECT count(DISTINCT id) FROM jsonb_array_elements_text(states) x(id)
   WHERE id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')<>jsonb_array_length(states)
 OR (SELECT count(DISTINCT id) FROM jsonb_array_elements_text(s->'opened') x(id)
   WHERE states ? id)<>jsonb_array_length(s->'opened') THEN RETURN NULL; END IF;
 -- Each case occupies one closing state. A take/return changes no case count.
 prior:=jsonb_array_length(states)-jsonb_array_length(s->'opened');
 SELECT count(*) INTO remaining FROM jsonb_array_elements_text((s->'waiting')||(s->'assigned')) x(id)
 WHERE NOT ((s->'opened') ? id);
 RETURN jsonb_build_object('opening',prior,'backlog',r->'backlog','carried',remaining,
   'oldestSeconds',r->'oldestWaitingSeconds');
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_queue;
REVOKE ALL ON FUNCTION public.assistant_claim_before_queue(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_before_queue(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT public.assistant_queue_counts(report) INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF summary IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('queue',summary);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
