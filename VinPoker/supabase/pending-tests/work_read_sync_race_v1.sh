# Run after work_read_sync_v1.sql on the same disposable PostgreSQL 17 socket.
test -n "${PGHOST:-}" && [[ "$PGHOST" == /* ]] || exit 1
set -eu
test "${PGDATABASE:-}" = test_work_sync
test "$(psql -XAtqc "SELECT current_database()='test_work_sync' AND inet_server_addr() IS NULL
 AND current_setting('wal_level')='logical' AND to_regprocedure('private.work_signal_member_v1(uuid)') IS NOT NULL")" = t
# A temporary slot belongs to the controller connection. The child processes
# represent two phones on the same account, with the older read arriving last.
if [ "${1:-}" = phones ]; then
 PGAPPNAME=work_newer psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL test.actor='00000000-0000-4000-8000-000000000081';
SELECT public.work_seen_v1(u(1),'notice',(public.work_page_v1(u(1),'notice')->1->>'seq')::bigint);
SELECT pg_sleep(3);
COMMIT;
SQL
 newer=$!
 wait_for(){
  for i in $(seq 1 60); do
   if [ "$(psql -XAtqc "$1")" = t ]; then return; fi
   sleep .02
  done
  echo 'expected concurrent read state not observed' >&2; exit 1
 }
 wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='work_newer' AND wait_event='PgSleep')"
 PGAPPNAME=work_older psql -Xq -v ON_ERROR_STOP=1 <<'SQL' &
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000081';
DO $$ DECLARE page jsonb:=public.work_page_v1(u(1),'notice'); BEGIN
 IF public.work_seen_v1(u(1),'notice',(page->0->>'seq')::bigint) IS DISTINCT FROM (page->1->>'seq')::bigint
 THEN RAISE EXCEPTION 'stale read overwrote newer'; END IF;
END $$;
SQL
 older=$!
 wait_for "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='work_older' AND wait_event_type='Lock')"
 wait "$newer"
 wait "$older"
 exit 0
fi
cd "$(dirname "$0")"
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
SELECT slot_name FROM pg_create_logical_replication_slot('work_sync_test','pgoutput',true);
\! bash work_read_sync_race_v1.sh phones
\if :SHELL_ERROR
 DO $$ BEGIN RAISE EXCEPTION 'phones failed'; END $$;
\endif
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000081';
DO $$ DECLARE latest bigint:=(public.work_page_v1(u(1),'notice')->1->>'seq')::bigint; BEGIN
 IF public.work_seen_v1(u(1),'notice',latest) IS DISTINCT FROM latest
 OR NOT EXISTS(SELECT FROM jsonb_array_elements(public.work_inbox_v1(u(1))) r
   WHERE r->>'key'='notice' AND r->>'unread'='0')
 OR (SELECT count(*) FROM public.work_chat_signal_v1)<>1 THEN RAISE EXCEPTION 'device convergence'; END IF;
END $$;
RESET ROLE;
-- Decode only the publication, with the native logical output plugin. DML
-- messages start with I/U/D followed by the relation OID in network order.
DO $$ DECLARE inserts int; others int; BEGIN
 SELECT count(*) FILTER(WHERE get_byte(data,0)=73 AND substring(data from 2 for 4)=oidsend('public.work_chat_signal_v1'::regclass)),
        count(*) FILTER(WHERE get_byte(data,0) IN (73,85,68,84))
 INTO inserts,others FROM pg_logical_slot_get_binary_changes('work_sync_test',NULL,NULL,
   'proto_version','1','publication_names','supabase_realtime');
 IF inserts<>1 OR others<>1 THEN RAISE EXCEPTION 'expected one published insert, got % of %',inserts,others; END IF;
END $$;
-- A later announcement and read should now update the existing nonce once.
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000011';
SELECT public.work_send_v1(u(1),'notice','Private next notice',u(902)) AS latest \gset
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_logical_slot_get_binary_changes('work_sync_test',NULL,NULL,
     'proto_version','1','publication_names','supabase_realtime')
   WHERE get_byte(data,0) IN (73,85,68) AND
     (substring(data from 2 for 4)<>oidsend('public.work_chat_signal_v1'::regclass)
      OR position(convert_to('Private next notice','UTF8') in data)>0))
 THEN RAISE EXCEPTION 'unexpected payload in publication'; END IF;
END $$;
SET ROLE authenticated;
SET test.actor='00000000-0000-4000-8000-000000000081';
SELECT public.work_seen_v1(u(1),'notice',:latest);
SELECT public.work_seen_v1(u(1),'notice',:latest);
RESET ROLE;
DO $$ DECLARE changes int; updates int; BEGIN
 SELECT count(*) FILTER(WHERE get_byte(data,0) IN (73,85,68,84)),
        count(*) FILTER(WHERE get_byte(data,0)=85 AND substring(data from 2 for 4)=oidsend('public.work_chat_signal_v1'::regclass))
 INTO changes,updates FROM pg_logical_slot_get_binary_changes('work_sync_test',NULL,NULL,
   'proto_version','1','publication_names','supabase_realtime');
 IF updates<>1 OR changes<>1 THEN RAISE EXCEPTION 'expected single nonce update'; END IF;
END $$;
\echo PASS next receipt emits one update without private content
\ir ../pending-migrations/ROLLBACK_20270129004853_work_read_sync_v1.sql
DO $$ BEGIN
 IF to_regprocedure('private.work_signal_member_v1(uuid)') IS NOT NULL
 OR (SELECT count(*) FROM private.work_read_v1 WHERE actor=u(81))<>2
 OR (SELECT count(*) FROM public.work_chat_signal_v1 WHERE actor=u(81))<>2
 THEN RAISE EXCEPTION 'rollback changed history'; END IF;
END $$;
\echo PASS two concurrent readers, stale and duplicate receipt, pgoutput and rollback
SQL
