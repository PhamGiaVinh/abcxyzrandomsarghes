-- CRITICAL owner-approved407 API rollback only after disabling/reverting setup UI.
-- Keep all setup success/rejection receipts, original parent receipts, runtime and money history.
-- The private receipt table, RLS and immutability trigger deliberately remain for audit.
-- Do not reapply407 over the retained table; any restoration requires a new qualified forward migration.
BEGIN;
DO $pins$ DECLARE p record;BEGIN FOR p IN SELECT * FROM(VALUES ('public.op_tournament_prepare_v2(uuid,jsonb,uuid,uuid,uuid)','5a2c0087baa23b7294d7d757803f0ad4'),('public.op_tournament_open_canonical_tables_v2(uuid,uuid,uuid,uuid)','8948d0ab402e67c980ccaa20d280d33f'),('public.op_tournament_activate_v2(uuid,uuid,uuid,uuid)','67b23a81a81f9aa179adcd0c641cd1a5'),('public.op_tournament_get_setup_v1(uuid,uuid,uuid)','86a3ce08396447ca8051664904896c76'),('online_tournament_private.resolve_setup_v1(uuid,text,jsonb,uuid,uuid,uuid)','a9d3b50db3f4fdb41442ee218197f6d0'),('online_tournament_private.setup_levels_v1(uuid)','d6a37ca962d38e619522dcbe3a55952d'),('online_tournament_private.assert_setup_actor_v1(uuid,uuid,uuid)','8c2c60334a58f2afade1903ecb189727'))x(sig,digest)LOOP IF to_regprocedure(p.sig)IS NULL OR md5(pg_get_functiondef(to_regprocedure(p.sig)))IS DISTINCT FROM p.digest THEN RAISE EXCEPTION 'tournament407_rollback_source_drift';END IF;END LOOP;END $pins$;
DROP FUNCTION public.op_tournament_prepare_v2(uuid,jsonb,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_open_canonical_tables_v2(uuid,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_activate_v2(uuid,uuid,uuid,uuid);
DROP FUNCTION public.op_tournament_get_setup_v1(uuid,uuid,uuid);
DROP FUNCTION online_tournament_private.resolve_setup_v1(uuid,text,jsonb,uuid,uuid,uuid);
DROP FUNCTION online_tournament_private.setup_levels_v1(uuid);
DROP FUNCTION online_tournament_private.assert_setup_actor_v1(uuid,uuid,uuid);
COMMIT;
