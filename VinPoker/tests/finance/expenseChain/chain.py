"""Run intact 418-420 on synthetic PG17 parents after ptDrawerShape.mjs."""
import json
import os
from pathlib import Path
import re
import subprocess

here = Path(__file__).resolve().parent
db = here.parents[2] / 'supabase'
pending = db / 'pending-migrations'
if os.getenv('PGHOST') != '127.0.0.1' or os.getenv('PGDATABASE') != 'pt_drawer_shape_ci':
    raise SystemExit('disposable PT drawer only')


def sql(text):
    subprocess.run(['psql', '-Xq', '-v', 'ON_ERROR_STOP=1'], input=text, text=True, check=True)


def migration(number):
    return next(pending.glob(f'20270128000{number}_*.sql')).read_text()


def definition(text, name):
    match = re.search(r'create (?:or replace )?function\s+(?:["\w]+\.)?"?' + name +
                      r'"?\s*\([^;]*?\bas\s+(\$\w*\$)[\s\S]*?\1\s*;', text, re.I)
    if not match:
        raise ValueError(name)
    return match.group()


old = (db / 'migration-archive/superseded/replaced/20261236000000_accountant_authz.sql').read_text()
setup = (here.parent / 'expense501/setup.sql').read_text()
setup = setup[setup.index('create type app_role'):].replace('create table club_accountants(club_id uuid,user_id uuid);', '')
setup = setup[:setup.index('create function auth.uid')] + setup[setup.index('create function has_role'):]
sql(setup.replace('-- predecessor', definition(old, 'record_club_expense')))
sql((here / 'extend.sql').read_text())
sql((here.parent / 'expense501/before420.sql').read_text().replace('-- previous reader', definition(old, 'get_club_expenses')))
sql(migration(501))

# Model the unchanged catalog from 418. Keep the 502 and 417 deltas installed by the drawer test.
catalog = json.loads(migration(418).split('$pinned_pt$')[1])
ddl = []
for row in catalog['constraints']:
    if row['name'] in ('cashier_manual_bank_source_v1','cashier_movement_shape','cashier_pt_source_shape',
                       'cashier_buyin_movements_purpose_check','cashier_buyin_movements_dealer_pt_wage_payment_id_fkey'):
        continue
    ddl.append('alter table cashier_buyin_movements add constraint ' + row['name'] + ' ' + row['definition'] + ';')
for row in catalog['indexes']:
    if row['name'] not in ('cashier_buyin_movements_pkey','cashier_manual_bank_one_movement_v1',
                           'cashier_one_movement_per_pt_wage_payment'):
        ddl.append(row['definition'] + ';')
for name, (path, crlf) in json.loads((here / 'parents.json').read_text()).items():
    fn = definition((db / path).read_text(), name)
    if name == 'multi_day_payout_source_fence_v1':
        patch = next(pending.glob('20261121055644_*.sql')).read_text().split('private.' + name)[1]
        anchor = patch.split('$old$')[1]
        assert fn.count(anchor) == 1
        fn = fn.replace(anchor, anchor + patch.split('$new$')[1])
    if crlf:
        fn = 'do $install$ begin execute replace($src$' + fn + '$src$,chr(10),chr(13)||chr(10)); end $install$;'
    ddl.append(fn)
for row in catalog['triggers'] + catalog['functions']:
    if 'definition' in row:
        if row['name'].startswith('finance_'):
            continue
        ddl.append(row['definition'] + ';')
        name = row['definition'].split('FUNCTION ')[1]
    elif row['name'] in ('is_club_cashier','cashier_close_shift_v1','cashier_tour_active_v1'):
        name = 'public.' + row['name']
    else:
        continue
    if not row['acl'].startswith('{=X'):
        ddl.append(f'revoke all on function {name} from public;')
    for role in ('anon','authenticated','service_role'):
        if role + '=X' in row['acl']:
            ddl.append(f'grant execute on function {name} to {role};')
sql('\n'.join(ddl))
for number in (418,419,420):
    sql(migration(number))
    print('PASS intact installer', number, flush=True)
sql((here / 'handoff.sql').read_text())

# Finalized payroll payment after the same committed 418-420 handoff.
def pay421():
    import time
    actor = db / 'migration-archive/historical-never-replay/20270112000000_dealer_payroll_statements_v1.sql'
    overlap = next((db / 'migrations').glob('20261030090337_*.sql'))
    parent = next((db / 'migrations').glob('20270128000317_*.sql'))
    setup = (here / 'pt421.sql').read_text()
    setup = setup.replace('-- actor421', definition(actor.read_text(), '_assert_dealer_payroll_statement_actor'))
    setup = setup.replace('-- overlap421', definition(overlap.read_text(), 'assert_pt_no_monthly_overlap_v1'))
    setup = setup.replace('-- payment317', definition(parent.read_text(), 'pay_finalized_part_time_payroll_statement'))
    sql(setup)
    for version in ('20261208122113', '20261208130444'):
        sql(next(pending.glob(version + '_*.sql')).read_text())
        print('PASS intact PT installer', version, flush=True)

    cmd = ['psql','-XqAt','-v','ON_ERROR_STOP=1']
    def query(text):
        return subprocess.check_output(cmd, input=text, text=True).strip()

    role = 'set role authenticated; '
    call = "pay_finalized_part_time_payroll_statement(md5('statement')::uuid,'cash',null,'wage421')"
    sql(role + "do $$ begin begin perform " + call.replace('wage421','legacy') + """;
        raise exception 'legacy null statement accepted';
        exception when sqlstate 'P0001' then
          assert sqlerrm='PT_FINALIZED_STATEMENT_IDEMPOTENCY_CONFLICT';
        end; end $$;""")
    print('PASS legacy NULL statement rejected', flush=True)

    def revoke_during(barrier, condition):
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as lock:
            lock.stdin.write('begin; ' + barrier + '; select 1;\n')
            lock.stdin.flush()
            assert lock.stdout.readline().strip() == '1'
            attempt = role + 'do $$ begin begin perform ' + call + """;
              raise exception 'revoked payment succeeded';
              exception when insufficient_privilege then assert sqlerrm='PAYROLL_STATEMENT_FORBIDDEN';
              end; end $$;"""
            with subprocess.Popen(cmd + ['-c',attempt], env=dict(os.environ, PGAPPNAME='wait421')) as payer:
                try:
                    for _ in range(80):
                        if query(f"""select count(*) from pg_locks l join pg_stat_activity s using(pid)
                          where s.application_name='wait421' and not l.granted and {condition}""") == '1':
                            break
                        time.sleep(.1)
                    else:
                        raise AssertionError('payment never reached expected lock')
                    assert query('delete from club_cashiers where user_id=auth.uid() returning 1') == '1'
                finally:
                    lock.communicate('commit;\n', timeout=10)
                assert payer.wait(timeout=10) == lock.returncode == 0

    for table in ('cashier_buyin_movements','payroll_audit_log'):
        revoke_during(f'lock table {table} in share mode',
                      f"l.mode='RowExclusiveLock' and l.relation='{table}'::regclass")
        sql("""do $$ begin
          assert not exists(select from payroll_audit_log);
          assert not exists(select from dealer_pt_wage_payments where statement_id is not null);
          assert not exists(select from dealer_payroll_statements where pt_wage_payment_id is not null);
          assert (select status='finalized' and payment_id is null from dealer_pt_wage_settlements);
          assert (select count(*)=2 from cashier_buyin_movements);
        end $$;
        insert into club_cashiers select club_id,auth.uid() from cashier_tour_settings;""")
        print('PASS 421 revoked while waiting on', table, flush=True)

    # Hold the first successful payment uncommitted until a duplicate waits on this dealer.
    with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as writer:
        writer.stdin.write(role + 'begin; select ' + call + ';\n')
        writer.stdin.flush()
        first = json.loads(writer.stdout.readline())
        with subprocess.Popen(cmd + ['-c',role + 'select ' + call], stdout=subprocess.PIPE,
                              env=dict(os.environ, PGAPPNAME='duplicate421'), text=True) as duplicate:
            try:
                for _ in range(80):
                    if query("""select count(*) from pg_locks l join pg_stat_activity s using(pid)
                        where s.application_name='duplicate421' and not l.granted
                          and l.locktype='advisory'""") == '1':
                        break
                    time.sleep(.1)
                else:
                    raise AssertionError('duplicate did not wait on payroll lock')
                assert query('select count(*) from payroll_audit_log') == '0'
            finally:
                writer.communicate('commit;\n', timeout=10)
            overlap = json.loads(duplicate.communicate(timeout=10)[0])
            assert writer.returncode == duplicate.returncode == 0
            assert overlap == dict(first, idempotent=True)
    print('PASS 421 concurrent duplicate waited and reused committed receipt', flush=True)
    again = json.loads(query(role + 'select ' + call))
    assert first['idempotent'] is False and first['amount_vnd'] == 9998
    assert again == dict(first, idempotent=True)
    revoke_during("do $replay$ begin perform id from dealer_pt_wage_settlements where status='paid' for update; assert found; end $replay$",
                  "l.locktype='transactionid'")
    sql('insert into club_cashiers select club_id,auth.uid() from cashier_tour_settings;')
    print('PASS 421 revoked during paid replay, no receipt disclosed', flush=True)
    sql((here / 'verify421.sql').read_text())
    print('PASS 421 retry same receipt', flush=True)


pay421()

# Browser fixture uses a fresh obligation and the two receipt readers.
wages = next((db / 'migrations').glob('20270105000001_*.sql')).read_text()
sql((here / 'browser.sql').read_text().replace('-- dealer reader', definition(wages, 'get_my_pt_wage')))
sql(next((db / 'migrations').glob('20261030091334_*.sql')).read_text())
sql(migration(366))
# Exact pending reader from PR 2202, kept outside active migrations.
sql((here / 'method366.sql').read_text())
