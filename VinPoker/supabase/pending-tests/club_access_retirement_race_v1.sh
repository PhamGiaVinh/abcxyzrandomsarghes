#!/usr/bin/env bash
# Only on an isolated local PG17 fixture from task_recipient_v2.sql, not hosted.
test -n "${PGHOST:-}" && [[ "$PGHOST" == /* ]] || exit 1
set -euo pipefail
export PGDATABASE=test_club_access_retirement
test "$(psql -XAtqc 'select current_database()')" = "$PGDATABASE"
test "$(psql -XAtqc 'select count(*) from private.task_history_v1')" = 5
test "$(psql -XAtqc "select count(*) from public.dealers where id=u(34) and user_id=u(44)")" = 1
PGAPPNAME=dealer_relink psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
UPDATE public.dealers SET user_id=u(45) WHERE id=u(34);
SELECT pg_sleep(3);
COMMIT;
SQL
writer=$!
wait_for(){
 for i in $(seq 1 60); do
  if [ "$(psql -XAtqc "$1")" = t ]; then return; fi
  sleep .025
 done
 echo 'concurrent state not observed' >&2; exit 1
}
wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='dealer_relink' AND wait_event='PgSleep')"
PGAPPNAME=lead_grant psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
SET lock_timeout='6s';
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 BEGIN
  PERFORM public.club_task_lead_v1(u(1),u(34),u(44),'dealer',true);
  RAISE EXCEPTION 'obsolete grant accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SQL
reader=$!
wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='lead_grant' AND wait_event_type='Lock')"
wait "$writer"
wait "$reader"
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
UPDATE public.dealers SET user_id=u(44) WHERE id=u(34);
DO $$ BEGIN
 IF private.task_manager_v1(u(1),'dealer',u(44)) OR private.task_manager_v1(u(1),'dealer',u(45))
 THEN RAISE EXCEPTION 'concurrent grant survived relink'; END IF;
END $$;
SQL
echo PASS-concurrent-dealer-relink

rollback=../pending-migrations/ROLLBACK_20270129004851_club_access_retirement_v1.sql
if error=$(psql -Xq -v ON_ERROR_STOP=1 -f "$rollback" 2>&1); then exit 1; fi
[[ "$error" == *retire_outstanding_club_delegations_first* ]]
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.club_task_lead_v1(u(1),u(34),u(44),'dealer',true);
UPDATE public.dealers SET id=u(144) WHERE id=u(34);
UPDATE public.dealers SET id=u(34) WHERE id=u(144);
UPDATE public.staff SET id=u(131) WHERE id=u(31);
UPDATE public.staff SET id=u(31) WHERE id=u(131);
DO $$ BEGIN
 IF private.task_manager_v1(u(1),'dealer',u(44)) OR private.task_manager_v1(u(1),'service',u(41))
 OR private.booking_access_v1(u(1),u(41)) THEN RAISE EXCEPTION 'key reuse'; END IF;
END $$;
SQL
psql -Xq -v ON_ERROR_STOP=1 -f "$rollback"
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF to_regprocedure('private.retire_club_access_v1()') IS NOT NULL
 OR (SELECT count(*) FROM private.club_access_retired_v1)<>3
 OR has_table_privilege('authenticated','private.club_access_retired_v1','SELECT')
 OR has_function_privilege('authenticated','public.set_booking_agent_v1(uuid,uuid,uuid,boolean)','EXECUTE')
 OR (SELECT count(*) FROM private.task_history_v1)<>5 THEN RAISE EXCEPTION 'rollback or audit'; END IF;
END $$;
SQL
echo PASS-identity-reuse-guarded-rollback-and-private-history
