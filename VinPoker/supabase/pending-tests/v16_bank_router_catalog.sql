-- Post-install check on the combined V04 + guarded SePay TEST lineage.
-- Both 20261220222145 and 20261220222824 must precede worker activation.
-- This checks the catalog only. It never invokes a payment or return.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $check$
DECLARE
  expected record;
  fn pg_proc%ROWTYPE;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    ('cashier_get_unallocated_cash_return_v2', 'uuid', true, false, NULL),
    ('resolve_cashier_return_cash_intent_v2', 'jsonb,text', true, false, NULL),
    ('resolve_cashier_bank_return_intent_v2', 'jsonb,text', true, false, '8296ede631f2f2034f732875b3eb7a7a'),
    ('cashier_record_intent_bank_v2', 'uuid', false, true, 'e57ddaa52927dc0ea94d3198dc6d5eec'),
    ('cashier_route_verified_intent_bank_v2', 'uuid,boolean', false, true, '5deb05476792c30871a5b6aed765dc0b'),
    ('sepay_route_verified_bank_v1', 'uuid,boolean', false, true, '404548964349c2df909b61a35a8aa66a')
  ) AS contract(name, args, staff, worker, digest)
  LOOP
    SELECT * INTO STRICT fn FROM pg_proc
      WHERE pronamespace='public'::regnamespace AND proname=expected.name;
    IF fn.oid IS DISTINCT FROM to_regprocedure(format('public.%I(%s)',expected.name,expected.args))
      OR fn.prokind <> 'f' OR fn.proowner <> 'postgres'::regrole
      OR NOT fn.prosecdef OR fn.prorettype <> 'jsonb'::regtype
      OR has_function_privilege('anon',fn.oid,'EXECUTE')
      OR has_function_privilege('authenticated',fn.oid,'EXECUTE') IS DISTINCT FROM expected.staff
      OR has_function_privilege('service_role',fn.oid,'EXECUTE') IS DISTINCT FROM expected.worker
      OR (expected.digest IS NOT NULL AND
          md5(replace(pg_get_functiondef(fn.oid),chr(13),'')) IS DISTINCT FROM expected.digest)
    THEN RAISE EXCEPTION 'V04 bank contract drift at %', expected.name; END IF;
  END LOOP;
END $check$;
ROLLBACK;
