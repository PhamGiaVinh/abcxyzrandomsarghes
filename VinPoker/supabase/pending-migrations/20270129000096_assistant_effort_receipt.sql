-- Rollback: revoke this read function. Preserve historical effort and delivery rows.
BEGIN;
CREATE FUNCTION public.assistant_effort_receipt(p_club uuid,p_day date,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.clubs WHERE id=p_club AND owner_id=auth.uid() AND status='approved' FOR SHARE;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN (
   SELECT e.evidence FROM public.assistant_owner_deliveries d
   JOIN public.assistant_delivery_effort e ON e.attempt=d.attempt
   WHERE d.club_id=p_club AND d.business_day=p_day AND d.revision=p_revision
     AND d.state='accepted' AND d.message_id IS NOT NULL
     AND e.evidence->>'club'=p_club::text AND (e.evidence->>'day')::date=p_day
     AND (e.evidence->>'revision')::integer=p_revision
 );
END $$;
REVOKE ALL ON FUNCTION public.assistant_effort_receipt(uuid,date,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.assistant_effort_receipt(uuid,date,integer) TO authenticated;
COMMIT;
