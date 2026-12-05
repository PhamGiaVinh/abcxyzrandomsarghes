-- Native SQL fixture only, included inside rollback-only test transactions.
-- Reuse an actual Auth-created session; never manufacture an Auth session row.
DO $$ BEGIN
 IF position('vinpoker_ops_expense_' IN current_database())<>1
 OR pg_catalog.shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()),'pg_database')
    IS DISTINCT FROM 'vinpoker-expense-requests-disposable-v1'
 THEN RAISE EXCEPTION 'Explicit owned Auth-qualified TEST database required'; END IF;
END $$;
CREATE FUNCTION pg_temp.expense_test_claims(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE v_session uuid;
BEGIN
 SELECT s.id INTO v_session FROM auth.sessions s WHERE s.user_id=p_actor
   AND (s.not_after IS NULL OR s.not_after>clock_timestamp()) ORDER BY s.created_at DESC,s.id LIMIT 1;
 IF v_session IS NULL THEN RAISE EXCEPTION 'TEST_ACTOR_REAL_AUTH_SESSION_MISSING'; END IF;
 RETURN jsonb_build_object('sub',p_actor,'role','authenticated','session_id',v_session,
   'exp',extract(epoch FROM clock_timestamp())::bigint+3600,'is_anonymous',false);
END;
$$;
REVOKE ALL ON FUNCTION pg_temp.expense_test_claims(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION pg_temp.expense_test_claims(uuid) TO authenticated;
