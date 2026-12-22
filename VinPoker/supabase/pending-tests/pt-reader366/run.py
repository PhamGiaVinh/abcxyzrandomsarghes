"""Fresh local PG17 only. Extract one actor definition, never replay its archive."""
from pathlib import Path
import os
import subprocess

root = Path(__file__).resolve().parents[2]
if os.environ.get("PGHOST") != "127.0.0.1" or os.environ.get("PGDATABASE") != "pt_reader_ci":
    raise SystemExit("requires disposable local pt_reader_ci")


def run(sql):
    subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], input=sql, text=True, check=True)


archive = (root / "migration-archive/historical-never-replay/20270112000000_dealer_payroll_statements_v1.sql").read_text()
start = archive.index("create or replace function public._assert_dealer_payroll_statement_actor(")
actor = archive[start:archive.index("$$;", start) + 3]
rollback = (root / "maintenance/pt_receipt_method366.rollback.sql").read_text()
reader = rollback[rollback.index("CREATE OR REPLACE FUNCTION"):rollback.index("END $function$;") + len("END $function$;")]
fixture = Path(__file__).with_name("fixture.sql").read_text()
run(fixture.replace("-- actor", actor).replace("-- reader", reader))
run((root / "pending-migrations/20261222101651_pt_receipt_method366.sql").read_text())
run(Path(__file__).with_name("verify.sql").read_text())
run(rollback)
run("set role authenticated; do $$ begin assert receipt() = (select original from baseline); end $$;")
print("PASS post-366 receipt and rollback across sessions")
