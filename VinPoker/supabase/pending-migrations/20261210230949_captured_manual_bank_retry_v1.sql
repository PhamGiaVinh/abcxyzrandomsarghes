-- CLI scaffold 20261210230949. CRITICAL: pending, no production approval.
-- Exact LF materialization of the original227 parent only. The old migration
-- remains immutable; CRLF parents use its own guard. The resulting normalized
-- definition is the exact original227 contract required by canonical355.
-- Apply before canonical355 and before later V04 replacements; never db push
-- this mixed package in timestamp order. No rows, settings or grants change.
-- Recovery after commit: stop scheduling this retry and use the guarded hold;
-- preserve every registration, entry, seat, receipt and movement already made.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
SET LOCAL search_path='';
DO $migration$
DECLARE
 target regprocedure:=pg_catalog.to_regprocedure('public.cashier_retry_paid_seating_v1(boolean,integer)');
 definition text;
 anchor text:='cm.method=''cash''';
 replacement text:=$predicate$(cm.method='cash' OR (cm.method='bank' AND EXISTS(
 SELECT 1 FROM public.payment_settlements manual
 WHERE manual.bank_transaction_id=cm.bank_transaction_id
 AND manual.tournament_registration_id=cm.registration_id
 AND manual.club_id=cm.club_id AND manual.confirmed_by=cm.actor_id
 AND manual.outcome='manual_confirmed')))$predicate$;
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(
  SELECT 1 FROM pg_catalog.pg_proc p
  WHERE p.oid=target AND p.proowner='postgres'::regrole AND p.prokind='f'
   AND p.prosecdef AND p.provolatile='v'
   AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
   AND p.proconfig=ARRAY['search_path=public, pg_temp']::text[]
   AND p.proacl::text='{postgres=X/postgres,service_role=X/postgres}'
   AND pg_catalog.md5(p.prosrc)='8107672723e198630e0d7f1b936b9cc3'
   AND pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid))='25ae96f3423e89b39e563b710648f6a3')
 THEN RAISE EXCEPTION 'captured_bank_retry_parent_drift';END IF;
 definition:=pg_catalog.pg_get_functiondef(target);
 IF (pg_catalog.length(definition)-pg_catalog.length(pg_catalog.replace(definition,anchor,'')))/pg_catalog.length(anchor)<>2
 THEN RAISE EXCEPTION 'captured_bank_retry_anchor_drift';END IF;
 EXECUTE pg_catalog.replace(definition,anchor,replacement);
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=target
  AND pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(p.oid),pg_catalog.chr(13),''))='cf481e985d741538e462d3113a7c1ff3'
  AND p.proowner='postgres'::regrole AND p.prokind='f' AND p.prosecdef AND p.provolatile='v'
  AND p.proconfig=ARRAY['search_path=public, pg_temp']::text[]
  AND p.proacl::text='{postgres=X/postgres,service_role=X/postgres}')
 THEN RAISE EXCEPTION 'captured_bank_retry_postcondition_drift';END IF;
END $migration$;
COMMIT;
