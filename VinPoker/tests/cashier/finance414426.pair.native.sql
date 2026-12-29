\set ON_ERROR_STOP on
-- Disposable PG17 restore of the three-ticket TEST journey, initially on 414.
-- No concurrent writers. Each migration commits, so discard the clone on failure.
DO $guard$
BEGIN
  IF current_database() !~ '^vinpoker_v11_test_n[0-9]+$'
     OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
     OR (SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname=current_database())
        IS DISTINCT FROM 'private-v11-load-' || split_part(current_database(), '_', 4) ||
          '-bf527edd857a01506ea2f657060e3592f054ae523970502ad527dacb678d9df9'
     OR (SELECT count(*) FROM public.satellite_redemption_reversals) <> 2 THEN
    RAISE EXCEPTION 'finance_pair_requires_isolated_reversal_fixture';
  END IF;
  PERFORM set_config('test.satellite_reversal_target_id',
    (SELECT DISTINCT target_tournament_id::text FROM public.satellite_redemption_reversals), false);
END $guard$;

\ir ../../supabase/pending-migrations/recovery/20270128000414_satellite_reversed_ticket_revenue_v1.rollback.sql

-- Exclude only the per-statement clock. Compare every tournament and all fields.
CREATE TEMP VIEW finance426_source AS
SELECT c.id, floor_private.tour_revenue_live_source_v1(c.id) - 'asOf' AS payload
FROM public.clubs c;

CREATE TEMP VIEW finance426_contract AS
SELECT p.oid, p.proowner, p.proacl::text, p.proconfig, p.prosecdef, p.provolatile,
       md5(replace(pg_get_functiondef(p.oid), chr(13), '')) AS definition
FROM pg_proc p WHERE p.oid='floor_private.tour_revenue_live_source_v1(uuid)'::regprocedure;


CREATE TEMP TABLE parent_fn AS TABLE finance426_contract;
CREATE TEMP TABLE parent_data AS TABLE finance426_source;

DO $parent$
BEGIN
  IF NOT EXISTS (
    SELECT FROM parent_data, jsonb_array_elements(payload->'tours') t
    WHERE t->>'tournamentId' = current_setting('test.satellite_reversal_target_id')
      AND (t->>'unavailableBuys')::integer = 2
  ) THEN
    RAISE EXCEPTION 'finance_pair_missing_parent_regression';
  END IF;
END $parent$;

\ir ../../supabase/pending-migrations/20270128000414_satellite_reversed_ticket_revenue_v1.sql
\ir satelliteReversalRevenue414.existing.pg17.sql
\ir satelliteReversalRevenue414.missingProof.pg17.sql
CREATE TEMP TABLE original_data AS TABLE finance426_source;
CREATE TEMP TABLE original_fn AS TABLE finance426_contract;

\ir ../../supabase/pending-migrations/20270128000426_finance_receipt_read_cost_v1.sql

\ir satelliteReversalRevenue414.existing.pg17.sql
\ir satelliteReversalRevenue414.missingProof.pg17.sql

CREATE TEMP TABLE optimized_data AS TABLE finance426_source;
CREATE TEMP TABLE optimized_fn AS TABLE finance426_contract;

\ir ../../supabase/pending-migrations/recovery/20270128000426_finance_receipt_read_cost_v1.rollback.sql

DO $verify$
BEGIN
  IF EXISTS (SELECT * FROM original_data EXCEPT SELECT * FROM optimized_data)
     OR EXISTS (SELECT * FROM optimized_data EXCEPT SELECT * FROM original_data)
     OR EXISTS (SELECT * FROM original_data EXCEPT SELECT * FROM finance426_source)
     OR EXISTS (SELECT * FROM finance426_source EXCEPT SELECT * FROM original_data) THEN
    RAISE EXCEPTION 'finance426_payload_changed';
  END IF;
  IF (SELECT to_jsonb(o) - 'definition' FROM original_fn o)
        IS DISTINCT FROM (SELECT to_jsonb(o) - 'definition' FROM optimized_fn o)
     OR (SELECT definition FROM optimized_fn) IS DISTINCT FROM '55384b220aa5983c6f949bc55dd23074'
     OR (SELECT to_jsonb(o) FROM original_fn o)
        IS DISTINCT FROM (SELECT to_jsonb(o) FROM finance426_contract o) THEN
    RAISE EXCEPTION 'finance426_contract_or_rollback_changed';
  END IF;
END $verify$;
SELECT count(*) AS clubs_verified, sum(jsonb_array_length(payload->'tours')) AS tours_verified
FROM original_data;

\ir ../../supabase/pending-migrations/recovery/20270128000414_satellite_reversed_ticket_revenue_v1.rollback.sql

DO $verify$
BEGIN
  IF (SELECT to_jsonb(p) FROM parent_fn p) IS DISTINCT FROM (SELECT to_jsonb(p) FROM finance426_contract p)
     OR (SELECT to_jsonb(p) - 'definition' FROM parent_fn p)
        IS DISTINCT FROM (SELECT to_jsonb(p) - 'definition' FROM original_fn p)
     OR EXISTS (SELECT * FROM parent_data EXCEPT SELECT * FROM finance426_source)
     OR EXISTS (SELECT * FROM finance426_source EXCEPT SELECT * FROM parent_data) THEN
    RAISE EXCEPTION 'finance_pair_parent_not_restored';
  END IF;
END $verify$;
