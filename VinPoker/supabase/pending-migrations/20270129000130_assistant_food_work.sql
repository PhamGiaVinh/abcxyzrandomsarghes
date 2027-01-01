-- Rollback in a transaction: drop the wrapper, restore the previous name
-- and service_role grant, then drop assistant_food_work(jsonb). Keep snapshots.
BEGIN;
CREATE FUNCTION public.assistant_food_work(food jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; work jsonb;
BEGIN
 FOREACH k IN ARRAY ARRAY['created','paid','shipped','cancelled'] LOOP
   IF jsonb_typeof(food->k) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
 END LOOP;
 -- A shipped order may also have been cancelled. Group once by frozen order ID.
 WITH ids AS (
   SELECT id, count(*) FILTER(WHERE k1='created') AS created,
     count(*) FILTER(WHERE k1='paid') AS paid,
     count(*) FILTER(WHERE k1='shipped') AS shipped,
     count(*) FILTER(WHERE k1='cancelled') AS cancelled
   FROM unnest(ARRAY['created','paid','shipped','cancelled']) keys(k1)
   CROSS JOIN LATERAL jsonb_array_elements_text(food->k1) x(id) GROUP BY id
 )
 SELECT CASE WHEN count(*) FILTER(WHERE id IS NULL OR
   id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' OR
   created<>1 OR paid>1 OR shipped>1 OR cancelled>1)=0
 THEN jsonb_build_object('open',count(*) FILTER(WHERE shipped=0 AND cancelled=0),
   'paidOpen',count(*) FILTER(WHERE shipped=0 AND cancelled=0 AND paid=1)) END
 INTO work FROM ids;
 RETURN work;
END $$;
REVOKE ALL ON FUNCTION public.assistant_food_work(jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_food_work;
REVOKE ALL ON FUNCTION public.assistant_claim_before_food_work(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; work jsonb;
BEGIN
 job:=public.assistant_claim_before_food_work(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT public.assistant_food_work(report->'food') INTO STRICT work
 FROM public.assistant_owner_support_days WHERE club_id=p_club
 AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 IF work IS NULL THEN RETURN job; END IF;
 RETURN job||jsonb_build_object('foodWork',work);
END $$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint) TO service_role;
COMMIT;
