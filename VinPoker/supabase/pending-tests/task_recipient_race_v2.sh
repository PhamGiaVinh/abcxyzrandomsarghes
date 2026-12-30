# Isolated task_recipient_v2 fixture only. Apply the SQL fixture through 4848, before test DML.
test -n "${PGHOST:-}" && [[ "$PGHOST" == /* ]] || exit 1
set -eu
export PGDATABASE=test_task_recipient_v2
test "$(psql -XAtqc 'select current_database()')" = test_task_recipient_v2
test "$(psql -XAtqc 'select count(*) from private.task_history_v1')" = 0
PGAPPNAME=recipient_relink psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
UPDATE public.staff SET user_id=u(43) WHERE id=u(32);
SELECT pg_sleep(3);
COMMIT;
SQL
writer=$!
wait_for(){
 for i in $(seq 1 50); do
  if [ "$(psql -XAtqc "$1")" = t ]; then return; fi
  sleep .025
 done
 echo 'expected concurrent state not observed' >&2; exit 1
}
wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='recipient_relink' AND wait_event='PgSleep')"
PGAPPNAME=recipient_assign psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
DO $$ BEGIN
 BEGIN
  PERFORM public.club_task_create_v2(u(1),u(32),u(42),'service','Check seats',u(310),NULL,'normal',u(51),true,NULL,NULL);
  RAISE EXCEPTION 'relinked task accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
END $$;
SQL
reader=$!
wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='recipient_assign' AND wait_event_type='Lock')"
wait "$writer"
wait "$reader"
test "$(psql -XAtqc 'select count(*) from private.club_task_v1')" = 0
test "$(psql -XAtqc 'select count(*) from private.task_history_v1')" = 0
echo 'PASS two sessions: waited for relink, stale recipient rejected, zero task and audit rows'
