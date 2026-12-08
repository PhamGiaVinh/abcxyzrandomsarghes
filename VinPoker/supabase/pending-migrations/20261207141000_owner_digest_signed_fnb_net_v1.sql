-- CRITICAL / HOLD: reviewed apply only. No historical snapshots or money writers change.
-- Net revenue is signed: a refund today for a sale yesterday can make this day negative.
-- Keep every other nonnegative metric, immutable source row, ACL, policy and RPC intact.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'digest_signed_fnb_apply_actor'; END IF;
  IF to_regclass('public.owner_daily_digest_reports') IS NULL THEN
    RAISE EXCEPTION 'digest_signed_fnb_missing_source';
  END IF;
  IF (SELECT md5(pg_get_constraintdef(oid)) FROM pg_constraint
      WHERE conrelid='public.owner_daily_digest_reports'::regclass
        AND conname='owner_daily_digest_reports_fnb_net_revenue_vnd_check' AND contype='c')
    IS DISTINCT FROM '7a0b4019e963e03be4507df9c9227352' THEN
    RAISE EXCEPTION 'digest_signed_fnb_constraint_drift';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.owner_daily_digest_reports'::regclass
      AND attname='fnb_net_revenue_vnd' AND atttypid='bigint'::regtype AND attnotnull AND NOT attisdropped) THEN
    RAISE EXCEPTION 'digest_signed_fnb_column_drift';
  END IF;
  IF md5(replace(pg_get_functiondef('public.get_latest_owner_daily_digest_artifact(uuid,date)'::regprocedure),chr(13),''))
      <> '5e1995a10c502c15b45bc39bcaa93452' THEN
    RAISE EXCEPTION 'digest_signed_fnb_reader_drift';
  END IF;
END $guard$;

ALTER TABLE public.owner_daily_digest_reports
  DROP CONSTRAINT owner_daily_digest_reports_fnb_net_revenue_vnd_check;

-- bigint + NOT NULL retain the storage type; readers still reject unsafe or fractional values.
-- Compensation must preserve valid negative historical snapshots: disable the affected
-- consumers/producer using the reviewed release plan. Never clamp, delete or rewrite them
-- merely to reinstall the old CHECK or make an older client display a positive value.
COMMIT;
