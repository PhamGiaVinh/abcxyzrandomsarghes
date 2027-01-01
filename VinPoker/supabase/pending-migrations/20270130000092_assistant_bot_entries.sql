BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_claim_with_registrations(uuid,bigint)'::regprocedure)
     IS DISTINCT FROM 'c174f1403a4aa3660caa200c0787e69a01285506e1723c582b5c279a322547c7'
 THEN RAISE EXCEPTION 'registration claim definition drift'; END IF;
END $$;
-- Group the immutable registration IDs once. No live payment reads or player IDs.
CREATE FUNCTION public.assistant_bot_entries(reg jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF EXISTS (SELECT FROM unnest(ARRAY['created','bot','paid','reentries']) k
            WHERE jsonb_typeof(reg->k) IS DISTINCT FROM 'array') THEN RETURN NULL; END IF;
 WITH membership AS (
   SELECT id, count(*) FILTER(WHERE k='created') AS created, count(*) FILTER(WHERE k='bot') AS bot,
     count(*) FILTER(WHERE k='paid') AS paid, count(*) FILTER(WHERE k='reentries') AS reentry
   FROM unnest(ARRAY['created','bot','paid','reentries']) k
   CROSS JOIN LATERAL jsonb_array_elements_text(reg->k) x(id)
   GROUP BY id
 )
 SELECT jsonb_build_object(
   'initial',count(*) FILTER(WHERE bot=1 AND reentry=0),
   'repeat',count(*) FILTER(WHERE bot=1 AND reentry=1),
   'initialPaid',count(*) FILTER(WHERE bot=1 AND reentry=0 AND paid=1),
   'repeatPaid',count(*) FILTER(WHERE bot=1 AND reentry=1 AND paid=1))
 INTO result FROM membership
 HAVING count(*) FILTER(WHERE id IS NULL OR id !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   OR created<>1 OR bot>1 OR paid>1 OR reentry>1)=0;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.assistant_bot_entries(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.assistant_claim_with_registrations(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_support_revision(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'registrations' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 RETURN job||jsonb_build_object('botEntries',public.assistant_bot_entries(summary),
 'orders',jsonb_array_length(summary->'created'),
 'players',jsonb_array_length(summary->'players'),'botOrders',jsonb_array_length(summary->'bot'),
 'reentries',jsonb_array_length(summary->'reentries'),'paidOrders',jsonb_array_length(summary->'paid'));
END $$;
COMMIT;
