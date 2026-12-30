// Run from VinPoker root. Pipe output to psql -X -v ON_ERROR_STOP=1 in an empty local DB.
const fs=require('node:fs');
const read=p=>fs.readFileSync('supabase/'+p,'utf8');
const binding=read('migrations/20261235000000_dealer_payroll_actor_binding.sql');
const monthly=binding.slice(binding.indexOf('CREATE OR REPLACE FUNCTION public.transition_payroll_status_secure('),
 binding.indexOf('REVOKE ALL ON FUNCTION public.save_payroll_period_secure('));
const statements=read('migrations/20270128000317_dealer_statement_parent_lock_order_v1.sql');
const ddl=monthly+`
CREATE TABLE public.dealer_payroll_statements(id uuid,club_id uuid);
CREATE TABLE public.dealer_pt_wage_settlements(id uuid);
`+statements.slice(statements.indexOf('CREATE OR REPLACE FUNCTION public.void_dealer_payroll_statement('));
const fixture=read('pending-tests/payroll_actions_v1.sql')
 .replace('\\ir payroll_wrapper_fixture.sql',()=>ddl)
 .replaceAll('\\ir ../migrations/','\\i supabase/migrations/')
 .replaceAll('\\ir ../pending-migrations/','\\i supabase/pending-migrations/');
process.stdout.write(fixture);
