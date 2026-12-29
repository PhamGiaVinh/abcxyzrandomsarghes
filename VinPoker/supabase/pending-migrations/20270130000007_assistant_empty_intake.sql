-- After 20270130000006. Use the frozen daily evidence used by period reader 139.
BEGIN;
ALTER FUNCTION public.assistant_queue_counts(jsonb) RENAME TO assistant_queue_before_empty_intake;
CREATE FUNCTION public.assistant_queue_counts(r jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE q jsonb:=public.assistant_queue_before_empty_intake(r);
BEGIN
 -- Older snapshots may omit intake entirely. Absence alone cannot prove zero.
 -- Prior-day staff tickets may still be open or close on a quiet day.
 IF q ? 'staffRequests' AND NOT (r ? 'standaloneCases')
 AND r->'verifiedCases'='{}'::jsonb
 AND r->'activity'='{"contacts":[],"answers":[],"offers":[],"unconfirmed":[],"decisions":[],"clarifications":[]}'::jsonb
 THEN
   RETURN q||jsonb_build_object('intakeTotal',0,'intakeVerified',0,'intakeStaff',0,
     'intakeOpen',0,'intakeUnknown',0);
 END IF;
 RETURN q;
END $$;
REVOKE ALL ON FUNCTION public.assistant_queue_counts(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
