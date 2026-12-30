#!/usr/bin/env bash
# Only run on the isolated payroll_retirement_fixture.cjs database.
set -euo pipefail
[[ "$PGHOST" == /dev/shm/vb-chat-* && "$PGDATABASE" == test_retirement ]] || exit 2
psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO public.club_accountants VALUES(u(24),u(1),u(34));
SQL
PGAPPNAME=payroll_grant_fixture psql -XqAt -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000011';
SET LOCAL ROLE authenticated;
SELECT public.set_payroll_delegate_v1(u(1),u(24),u(34),'pay',true);
SELECT pg_sleep(2);
COMMIT;
SQL
grant_pid=$!
for attempt in {1..50}; do
  ready=$(psql -XqAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='payroll_grant_fixture' AND wait_event='PgSleep'")
  if [[ "$ready" == 1 ]]; then break; fi
  sleep .02
done
[[ "$ready" == 1 ]] || exit 3
PGAPPNAME=payroll_relink_fixture psql -XqAt -v ON_ERROR_STOP=1 <<'SQL' &
SET lock_timeout='5s';
UPDATE public.club_accountants SET user_id=u(35) WHERE id=u(24);
UPDATE public.club_accountants SET user_id=u(34) WHERE id=u(24);
SQL
relink_pid=$!
for attempt in {1..50}; do
  waiting=$(psql -XqAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='payroll_relink_fixture' AND wait_event_type='Lock'")
  if [[ "$waiting" == 1 ]]; then break; fi
  sleep .02
done
wait "$grant_pid"
wait "$relink_pid"
[[ "$waiting" == 1 ]] || exit 4
psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF private.payroll_can_v1(u(1),u(34),'pay') OR
 (SELECT count(*) FROM private.payroll_delegation_v1 WHERE accountant_id=u(24))<>2
 THEN RAISE EXCEPTION 'racing grant revived'; END IF;
END $$;
SQL
echo PASS-grant-racing-account-change
