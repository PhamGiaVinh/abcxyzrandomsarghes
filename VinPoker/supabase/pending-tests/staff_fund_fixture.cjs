// Local empty PG17 database only. Includes the actual PT calculation, writer and fund trigger.
const fs=require('node:fs');
const setup=require('node:child_process').execFileSync(process.execPath,['supabase/pending-tests/pt_statement_delegation_fixture.cjs'],{encoding:'utf8'}).split('DO $$ DECLARE a jsonb;');
if(setup.length!==2)throw Error('setup marker');
function source(name){
 const s=fs.readFileSync('supabase/migrations/'+name,'utf8');
 return s.slice(s.indexOf('CREATE OR REPLACE FUNCTION'));
}
const writer=source('20270128000311_staff_pt_payment_wait_authority_v1.sql')
 .replaceAll("or public.has_role(v_actor, 'club_admin'::app_role)",'')
 .replaceAll('or exists (select 1 from public.club_cashiers cc where cc.club_id = v_staff.club_id and cc.user_id = v_actor)','or public.payroll_club_scope_v1(v_staff.club_id, false)');
const fixture=fs.readFileSync('supabase/pending-tests/staff_fund_v1.sql','utf8').split('-- WRITERS');
console.log([setup[0],fixture[0],source('20270128000318_staff_pt_balance_exact_microseconds_v1.sql'),writer,
 '\\i supabase/pending-migrations/20270129004839_staff_fund_confirmation_v1.sql',fixture[1]].join('\n'));
