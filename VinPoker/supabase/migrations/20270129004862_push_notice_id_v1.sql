-- Resolve only the current recipient's unchanged notification. The caller must
-- still use the normal notifications SELECT policy to read it.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN
 IF EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20270129004862')
 OR to_regprocedure('public.push_notice_id_v1(uuid)') IS NOT NULL
 OR to_regprocedure('private.notification_push_payload_v1(public.notifications)') IS NULL
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.notifications'::regclass)
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.notification_push_outbox_v1'::regclass)
 OR has_table_privilege('authenticated','private.notification_push_outbox_v1','SELECT')
 OR has_table_privilege('anon','private.notification_push_outbox_v1','SELECT')
 THEN RAISE EXCEPTION 'push_notice_catalog'; END IF;
END $$;
CREATE FUNCTION public.push_notice_id_v1(p_job uuid)
RETURNS uuid LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path='' AS $$
 SELECT n.id
 FROM private.notification_push_outbox_v1 q
 JOIN public.notifications n ON n.id=q.notification_id
 WHERE q.id=p_job AND n.user_id=auth.uid()
   AND q.payload->>'user_id'=auth.uid()::text
   AND q.attempts>0 AND q.state IN ('processing','provider_accepted')
   AND q.payload=private.notification_push_payload_v1(n)
$$;
REVOKE ALL ON FUNCTION public.push_notice_id_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.push_notice_id_v1(uuid) TO authenticated;
COMMIT;
