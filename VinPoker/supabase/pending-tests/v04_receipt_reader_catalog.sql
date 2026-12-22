-- Read-only comparison with the isolated V04 catalog. No payment rows or definitions returned.
-- Before 20261208042000 only READER_ABSENT_PARENTS_MATCH is a candidate for review.
-- After installation require READER_MATCH. Never reapply on a match.
-- STOP means hold the reader release and inspect drift. This check does not approve deployment.
-- Recovery after commit follows the migration header: hold responses and forward repair.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
WITH expected(signature, fingerprint, service_exec, user_exec, is_reader) AS (
  VALUES
    ('private.v04_registration_paid_v1(uuid)', '39848a6c5466b391af322869bebeee05', false, false, false),
    ('private.v04_intent_receipt_v1(uuid)', '34ceb645885914eb1130de5687b474c4', false, false, false),
    ('public.resolve_cashier_funding_cash_intent_v2(jsonb,text)', '84fee023dd65980015ed84394b512eea', false, true, false),
    ('public.cashier_registration_payment_summary_v2(uuid)', '993fa30c9d3eaa63931767d4f8ea38c7', true, false, true)
), checked AS (
  SELECT e.signature, e.is_reader, p.oid,
    (p.prokind = 'f' AND p.proowner = 'postgres'::regrole
      AND md5(replace(pg_get_functiondef(p.oid), chr(13), '')) = e.fingerprint
      AND has_function_privilege('service_role', p.oid, 'EXECUTE') = e.service_exec
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = e.user_exec
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND (NOT e.is_reader OR NOT EXISTS (
        SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
        WHERE acl.privilege_type = 'EXECUTE'
          AND (acl.grantee NOT IN ('postgres'::regrole, 'service_role'::regrole)
            OR (acl.grantee = 'service_role'::regrole AND acl.is_grantable))
      ))) IS TRUE AS matches
  FROM expected e LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)
), inventory AS (
  SELECT count(*) AS namesakes FROM pg_proc
  WHERE pronamespace = 'public'::regnamespace AND proname = 'cashier_registration_payment_summary_v2'
)
SELECT CASE
  WHEN EXISTS (SELECT FROM checked WHERE NOT is_reader AND NOT matches) THEN 'STOP_PARENT_DRIFT'
  WHEN namesakes = 0 THEN 'READER_ABSENT_PARENTS_MATCH'
  WHEN namesakes = 1 AND EXISTS (SELECT FROM checked WHERE is_reader AND matches) THEN 'READER_MATCH'
  ELSE 'STOP_READER_DRIFT'
END AS receipt_reader_state
FROM inventory;
COMMIT;
