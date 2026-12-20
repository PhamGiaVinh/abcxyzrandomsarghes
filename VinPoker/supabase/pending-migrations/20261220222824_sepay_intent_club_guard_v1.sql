-- Forward patch for 20261220222145. Rollback: pause reconciliation and
-- restore the prior function body only while VINQ processing is suspended.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
DECLARE
  target regprocedure := 'public.sepay_route_verified_bank_v1(uuid,boolean)'::regprocedure;
  body text;
  anchor constant text := '  IF router IS NULL THEN RETURN review; END IF;';
BEGIN
  SELECT replace(prosrc,chr(13),'') INTO STRICT body FROM pg_proc
    WHERE oid=target AND proowner='postgres'::regrole AND prosecdef AND prorettype='jsonb'::regtype;
  IF current_user<>'postgres' OR md5(body)<>'c6353716ff8a17448c4b01d881d5acba' OR strpos(body,anchor)=0 THEN
    RAISE EXCEPTION 'sepay_route_club_guard_parent_drift';
  END IF;
  body := replace(body,anchor,anchor || $patch$
  -- V2 resolves the club by active receiving account. Never reassign a
  -- transaction already attributed to another club, even on a replay.
  IF b.club_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.platform_bank_accounts a
    WHERE a.account_number=b.account_number AND a.is_active AND a.club_id=b.club_id
    FOR SHARE
  ) THEN RETURN review; END IF;$patch$);
  EXECUTE format('CREATE OR REPLACE FUNCTION public.sepay_route_verified_bank_v1(p_bank_transaction_id uuid,p_auto_confirm boolean)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=%L AS %L','',body);
END $guard$;
COMMIT;
