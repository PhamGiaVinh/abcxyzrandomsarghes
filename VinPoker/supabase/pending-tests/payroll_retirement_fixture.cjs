// From VinPoker, pipe to psql -X -v ON_ERROR_STOP=1 in an empty local PG17 DB.
// After this setup, run payroll_retirement_race.sh in the same isolated database.
const {execFileSync} = require("node:child_process");
const setup = execFileSync(process.execPath, ["supabase/pending-tests/payroll_actions_fixture.cjs"],
  {encoding:"utf8"}).split("SET ROLE authenticated;")[0];
if (!setup.includes("04836_payroll_actions_v1.sql")) throw Error("missing 4836");
process.stdout.write(setup + "\\i supabase/pending-migrations/20270129004850_payroll_retirement_v1.sql\n" +
  "\\i supabase/pending-tests/payroll_retirement_v1.sql\n");
