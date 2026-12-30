-- Drain internal workers before applying. NULL means a legacy attempt of unknown scope.
BEGIN;
ALTER TABLE public.assistant_owner_deliveries ADD COLUMN IF NOT EXISTS includes_digest_v2 boolean;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='public.assistant_owner_deliveries'::regclass
   AND attname='includes_digest_v2' AND atttypid='boolean'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)
 THEN RAISE EXCEPTION 'unexpected includes_digest_v2 definition'; END IF;
END $$;

ALTER FUNCTION public.assistant_owner_claim(uuid,bigint) RENAME TO assistant_claim_before_delivery_scope;
REVOKE ALL ON FUNCTION public.assistant_claim_before_delivery_scope(uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_claim(p_club uuid,p_bot bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job jsonb;
BEGIN
 job:=public.assistant_claim_before_delivery_scope(p_club,p_bot);
 IF job IS NULL THEN RETURN NULL; END IF;
 -- Record the actual payload in the claim transaction. A V1 send can reference a V2-capable day.
 UPDATE public.assistant_owner_deliveries SET includes_digest_v2=(job ? 'tourCohort')
 WHERE club_id=p_club AND bot=p_bot AND attempt=(job->>'attempt')::uuid
   AND business_day=(job->>'day')::date AND revision=(job->>'revision')::integer
   AND state='sending' AND includes_digest_v2 IS NULL;
 IF NOT FOUND THEN RAISE no_data_found; END IF;
 RETURN job;
END $$;

ALTER FUNCTION public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer)
 RENAME TO assistant_authorize_before_delivery_scope;
REVOKE ALL ON FUNCTION public.assistant_authorize_before_delivery_scope(uuid,bigint,uuid,bigint,bigint,date,integer)
 FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.assistant_owner_authorize(p_club uuid,p_bot bigint,p_attempt uuid,
 p_customer_bot bigint,p_chat bigint,p_day date,p_revision integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.assistant_authorize_before_delivery_scope(p_club,p_bot,p_attempt,p_customer_bot,p_chat,p_day,p_revision)
 AND EXISTS(
   SELECT FROM public.assistant_owner_deliveries d
   JOIN public.assistant_daily_optins o ON o.club_id=d.club_id
   WHERE d.attempt=p_attempt AND d.club_id=p_club AND d.bot=p_bot
     AND d.includes_digest_v2 IS NOT NULL AND (NOT d.includes_digest_v2 OR o.digest_v2_enabled)
 );
$$;
REVOKE ALL ON FUNCTION public.assistant_owner_claim(uuid,bigint),
 public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_owner_claim(uuid,bigint),
 public.assistant_owner_authorize(uuid,bigint,uuid,bigint,bigint,date,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
