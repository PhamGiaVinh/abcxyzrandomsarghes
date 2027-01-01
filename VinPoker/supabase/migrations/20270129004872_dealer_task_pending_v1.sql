-- Read-only Dealer App home indicator. Requires task history and active dealer bindings.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS(SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004872')
 OR to_regprocedure('public.club_task_board_v1(uuid)') IS NULL
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='dealer_task_pending_v1')
 THEN RAISE EXCEPTION 'dealer_pending_catalog_drift'; END IF;
END $$;

CREATE INDEX task_pending_member_v1 ON private.task_history_v1(member,recipient,task,revision)
 WHERE state='assigned';

CREATE FUNCTION public.dealer_task_pending_v1(p_club uuid,p_dealer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid:=auth.uid(); n bigint;
BEGIN
 IF a IS NULL OR NOT EXISTS(
   SELECT FROM public.dealers WHERE id=p_dealer AND club_id=p_club AND user_id=a
    AND status='active' AND deleted_at IS NULL
 ) THEN RAISE insufficient_privilege; END IF;

 -- Filter by dealer first, but check for a later revision across ALL recipients.
 -- A handoff and a subsequent move back must still count as one assignment.
 SELECT count(*) INTO n
 FROM private.task_history_v1 h JOIN private.club_task_v1 k ON k.id=h.task
 WHERE h.member=p_dealer AND h.recipient=a AND h.state='assigned'
   AND k.club_id=p_club AND k.dept='dealer'
   AND NOT EXISTS(SELECT FROM private.task_history_v1 newer
                  WHERE newer.task=h.task AND newer.revision>h.revision);
 RETURN jsonb_build_object('actor',a,'club',p_club,'dealer',p_dealer,'pending',n);
END $$;
REVOKE ALL ON FUNCTION public.dealer_task_pending_v1(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.dealer_task_pending_v1(uuid,uuid) TO authenticated;
COMMIT;
