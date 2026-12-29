// Pipe to local psql -X -v ON_ERROR_STOP=1 in a new disposable database only.
const fs=require('node:fs');
const read=p=>fs.readFileSync('supabase/'+p,'utf8').replaceAll('\r\n','\n');
const scope=read('pending-tests/pt_cash_sources_v1.sql').split('CREATE FUNCTION private.payroll_can')[0];
const actions=read('pending-migrations/20270129004836_payroll_actions_v1.sql');
const writer=read('migrations/20270128000317_dealer_statement_parent_lock_order_v1.sql');
const reader=read('migrations/20261030091334_pt_statement_request_readback_v1.sql');
const between=(sql,a,b)=>{const i=sql.indexOf(a),j=sql.indexOf(b,i);if(i<0||j<=i)throw Error(a);return sql.slice(i,j)};
const setup=[
 scope,
 'CREATE TABLE public.payroll_periods(id uuid,club_id uuid,calculated_by uuid,submitted_by uuid);',
 between(actions,'CREATE TABLE private.payroll_delegation_v1','CREATE FUNCTION public.payroll_actions_v1'),
 '\\i supabase/pending-migrations/20270129004837_pt_cash_sources_v1.sql',
 read('pending-tests/pt_statement_delegation_v1.sql').split('-- WRITERS')[0],
 between(writer,'CREATE OR REPLACE FUNCTION public.pay_finalized_part_time_payroll_statement','CREATE OR REPLACE FUNCTION public.void_dealer_payroll_statement'),
 between(reader,'CREATE FUNCTION public.get_part_time_payroll_statement_status_v1','REVOKE ALL ON FUNCTION public.get_part_time_payroll_statement_status_v1'),
 '\\i supabase/pending-migrations/20270129004838_pt_statement_delegation_v1.sql',
 read('pending-tests/pt_statement_delegation_v1.sql').split('-- WRITERS')[1]
];
process.stdout.write(setup.join('\n'));
