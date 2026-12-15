-- Preserve the actual inputs used by new prospective engine forecasts.
-- Additive and nullable: old/manual snapshots remain explicitly unreconstructable.
-- Existing owner RLS, SELECT/INSERT grants and UPDATE/DELETE denial are unchanged.
-- No backfill, output recomputation, hash protocol change or eligibility promotion.
-- ROLLBACK: stop the new producer; retain the column and saved payloads/readers.
-- Do not DROP the column or rewrite old forecasts. Production is owner-gated.
BEGIN;
ALTER TABLE public.series_forecast_snapshots
  ADD COLUMN IF NOT EXISTS forecast_input_payload jsonb;
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid='public.series_forecast_snapshots'::regclass
      AND attname='forecast_input_payload' AND atttypid='jsonb'::regtype
      AND NOT attnotnull AND NOT attisdropped
  ) THEN RAISE EXCEPTION 'series378_input_column_drift'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.series_forecast_snapshots'::regclass
      AND conname='sfs_input_payload_v1_shape'
  ) THEN
    ALTER TABLE public.series_forecast_snapshots
      ADD CONSTRAINT sfs_input_payload_v1_shape CHECK (
        forecast_input_payload IS NULL OR (
          jsonb_typeof(forecast_input_payload)='object'
          AND forecast_input_payload->>'version'='series-forecast-input-v1'
          AND jsonb_typeof(forecast_input_payload->'event')='object'
          AND jsonb_typeof(forecast_input_payload->'history')='array'
          AND jsonb_typeof(forecast_input_payload->'options')='object'
          AND octet_length(forecast_input_payload::text)<=4194304
        ) IS TRUE
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.series_forecast_snapshots'::regclass AND conname='sfs_input_payload_v1_shape' AND convalidated AND pg_catalog.md5(pg_catalog.pg_get_constraintdef(oid))='f8205aeafa6c95be661755f3fb48fb82') THEN RAISE EXCEPTION 'series378_input_constraint_drift'; END IF;
END
$migration$;
COMMENT ON COLUMN public.series_forecast_snapshots.forecast_input_payload IS
  'Versioned prospective inputs saved atomically with the forecast; replay must verify saved hashes/output and exact code revision. NULL is unavailable, never backfilled.';
COMMIT;
