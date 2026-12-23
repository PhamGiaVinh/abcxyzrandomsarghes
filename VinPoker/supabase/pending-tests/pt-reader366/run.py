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
fixture = Path(__file__).with_name("fixture.sql").read_text()
run(fixture.replace("-- actor", actor))
run((root / "migrations/20261030091334_pt_statement_request_readback_v1.sql").read_text())
run(Path(__file__).with_name("before.sql").read_text())
# Exact pending 20270128000366_payroll_pt_statement_covered_context_v1.sql at 59adeeb65.
run(Path(__file__).with_name("366.sql").read_text())
run(Path(__file__).with_name("coverage.sql").read_text())
run((root / "pending-migrations/20261222101651_pt_receipt_method366.sql").read_text())
run(Path(__file__).with_name("verify.sql").read_text())
run(rollback)
run("set role authenticated; do $$ begin assert receipt() = (select original from baseline); end $$;")
print("PASS original 366, coverage, receipt and rollback across sessions")
