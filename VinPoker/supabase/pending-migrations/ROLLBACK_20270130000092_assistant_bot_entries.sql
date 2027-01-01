BEGIN;
DO $$ BEGIN
 IF (SELECT encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
     FROM pg_proc WHERE oid='public.assistant_claim_with_registrations(uuid,bigint)'::regprocedure)
     IS DISTINCT FROM '31b80c838ab8cd72bbf90b3f052036f6c6078f3a4e50b620933233a0ecd9fe78'
 THEN RAISE EXCEPTION 'registration claim definition drift'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.assistant_claim_with_registrations(p_club uuid,p_bot bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb; summary jsonb;
BEGIN
 job:=public.assistant_claim_support_revision(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 SELECT report->'registrations' INTO STRICT summary FROM public.assistant_owner_support_days
 WHERE club_id=p_club AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer;
 RETURN job||jsonb_build_object('orders',jsonb_array_length(summary->'created'),
 'players',jsonb_array_length(summary->'players'),'botOrders',jsonb_array_length(summary->'bot'),
 'reentries',jsonb_array_length(summary->'reentries'),'paidOrders',jsonb_array_length(summary->'paid'));
END $$;
DROP FUNCTION public.assistant_bot_entries(jsonb);
COMMIT;
