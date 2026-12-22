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
