import json
import os
from pathlib import Path
import subprocess
import time

here = Path(__file__).resolve().parent
db = here.parents[2] / 'supabase'
pending = db / 'pending-migrations'
if os.getenv('PGHOST') != '127.0.0.1' or os.getenv('PGDATABASE') != 'expense501_ci':
    raise SystemExit('local disposable expense501_ci only')
cmd = ['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1']


def sql(text):
    return subprocess.check_output(cmd, input=text, text=True).strip()


# Only the guarded predecessor function, never the historical migration.
source = (db / 'migration-archive/superseded/replaced/20261236000000_accountant_authz.sql').read_text()
start = source.index('CREATE OR REPLACE FUNCTION public.record_club_expense(')
parent = source[start:source.index('$$;', start) + 3]
sql((here / 'setup.sql').read_text().replace('-- predecessor', parent))
sql(next(pending.glob('20270128000501_*.sql')).read_text())
guard = next(pending.glob('20270128000418_*.sql')).read_text()
start = guard.rindex(' IF md5(', 0, guard.index('finance_expense_cash_requires_expense354'))
sql('do $$ begin ' + guard[start:guard.index('END IF;', start)+7] + ' end $$;')
# Match every metadata field of the 418 expense prerequisite after 501 commits.
expected = [row for row in json.loads(guard.split('$pinned_pt$')[1])['functions']
            if row['name'] == 'record_club_expense']
assert len(expected) == 1
start = guard.index("'functions',(SELECT jsonb_agg(") + len("'functions',")
end = guard.index(",\n 'source_columns'", start)
actual = json.loads(sql('select ' + guard[start:end] + ';'))
assert actual == expected, '418 expense metadata differs'
print('PASS 418 expense metadata including config and ACL')
sql((here / 'scope.sql').read_text())
owner = "set role authenticated; set test.actor='owner';"
cashier = "set role authenticated; set test.actor='cashier';"
with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as first:
    first.stdin.write(owner + "begin; select intent();\n")
    first.stdin.flush()
    receipt = json.loads(first.stdout.readline())
    assert receipt['idempotent'] is False
    with subprocess.Popen(cmd + ['-c', cashier + "select intent();"], stdout=subprocess.PIPE,
                          env=dict(os.environ, PGAPPNAME='duplicate501'), text=True) as second:
        try:
            for _ in range(50):
                if sql("select count(*) from pg_stat_activity where application_name='duplicate501' and wait_event='transactionid'") == '1':
                    break
                time.sleep(.1)
            else:
                raise AssertionError('second writer never waited')
        finally:
            first.communicate("commit;\n", timeout=10)
        replay = json.loads(second.communicate(timeout=10)[0])
        assert first.returncode == second.returncode == 0
        assert replay == dict(receipt, idempotent=True)
assert json.loads(sql(owner + 'select intent();')) == replay
sql(owner + """do $$ begin
 begin perform intent(9999); raise exception 'amount mismatch accepted';
 exception when invalid_parameter_value then assert sqlerrm='expense_idempotency_conflict'; end;
end $$;""")
assert sql("""select count(*),sum(amount_vnd),min(id::text) from club_expenses
 where club_id=md5('club')::uuid and entered_by=md5('owner')::uuid and idempotency_key='same-key'""") == '1|10001|' + receipt['expense_id']
assert sql('select count(*) from club_expenses') == '2'
print('PASS 501 to 418 expense guard, roles, scope, lock wait, retry, conflict and committed receipt')

# Independently verify the 420 authority migration after 501. No 418 installation implied.
start = source.index('CREATE OR REPLACE FUNCTION public.get_club_expenses(')
reader = source[start:source.index('$$;', start) + 3]
print(sql((here / 'before420.sql').read_text().replace('-- previous reader', reader)))
sql(next(pending.glob('20270128000420_*.sql')).read_text())
sql((here / 'after420.sql').read_text())
print('PASS 420 post-commit operator and accountant RLS, RPC receipt and foreign admin denial')

# Revoke the cashier while their new expense is waiting on a tournament row.
with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as locker:
    locker.stdin.write("begin; select 1 from tournaments where id=md5('tour')::uuid for update;\n")
    locker.stdin.flush()
    assert locker.stdout.readline().strip() == '1'
    attempt = cashier + """do $$ begin
      begin
        perform record_club_expense(md5('club')::uuid,'other',20002,now(),
          p_tournament_id=>md5('tour')::uuid,p_idempotency_key=>'revoked');
        raise exception 'revoked cashier wrote';
      exception when insufficient_privilege then assert sqlerrm='forbidden'; end;
    end $$;"""
    with subprocess.Popen(cmd + ['-c', attempt], env=dict(os.environ, PGAPPNAME='revoked420')) as waiter:
        try:
            for _ in range(60):
                if sql("select count(*) from pg_stat_activity where application_name='revoked420' and wait_event='transactionid'") == '1':
                    break
                time.sleep(.1)
            else:
                raise AssertionError('cashier did not wait')
            assert sql("delete from club_cashiers where user_id=md5('cashier')::uuid returning 1") == '1'
        finally:
            locker.communicate("commit;\n", timeout=10)
        assert locker.returncode == waiter.wait(timeout=10) == 0
assert sql("select count(*),sum(amount_vnd) from club_expenses where club_id=md5('club')::uuid") == '1|10001'
print('PASS 420 cashier revoked during lock wait, no new expense committed')
