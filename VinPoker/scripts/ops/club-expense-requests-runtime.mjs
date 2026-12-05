// TEST ONLY. New database, actual Auth migrations, reviewed public schema and signed RPCs.
// Never drops/reuses a database, resets a cluster, contacts production or applies remote DB changes.
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {dirname,resolve,join,delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createServer} from 'node:net';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const SCHEMA_SHA='d23cfa75a7381453ba0d6216346f6460c816a3b1525ef5d47984c3a995ddc56a';
const AUTH_SHA='4f8d02536bd885708ee14e9c28dff0a28929c12c1285042cee5f8439c23822b8';
const REST_SHA='f7934270752251bf27cb0f2cb60b3adefcde484dec3cfb0b5cd3a9deda07a62c';
const MIGRATION='supabase/pending-migrations/20261205140504_club_expense_requests_v1.sql';
export function parseExpenseTestConfig(env){
 assert(['127.0.0.1','localhost'].includes(env.PGHOST),'explicit loopback PostgreSQL required');
 assert.equal(env.PGUSER,'postgres','owned TEST administrator required');
 assert.match(env.EXPENSE_TEST_DATABASE??'',/^vinpoker_ops_expense_[a-z0-9_]{1,40}$/);
 const port=key=>{assert.match(env[key]??'',/^\d+$/);const n=Number(env[key]);assert(n>=1024&&n<=65535,'invalid port');return n;};
 const required=key=>{assert(env[key]?.trim(),'missing '+key);return env[key];};
 const ports=[port('PGPORT'),port('EXPENSE_TEST_AUTH_PORT'),port('EXPENSE_TEST_REST_PORT')];assert.equal(new Set(ports).size,3,'distinct TEST ports required');
 return {host:env.PGHOST,port:ports[0],authPort:ports[1],restPort:ports[2],database:env.EXPENSE_TEST_DATABASE,
  clusterDirectory:required('EXPENSE_TEST_CLUSTER_DIRECTORY'),psql:env.EXPENSE_TEST_PSQL||'psql',
  authBinary:required('EXPENSE_TEST_AUTH_BINARY'),authMigrations:required('EXPENSE_TEST_AUTH_MIGRATIONS'),
  restBinary:required('EXPENSE_TEST_REST_BINARY'),schemaDirectory:resolve(required('EXPENSE_TEST_SCHEMA_DIRECTORY')),
  outputDirectory:resolve(required('EXPENSE_TEST_OUTPUT_DIRECTORY'))};
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function freePort(port){const server=createServer();await new Promise((ok,bad)=>{server.once('error',bad);server.listen(port,'127.0.0.1',ok);});await new Promise(ok=>server.close(ok));}

export async function runExpenseTest(config){
 const secrets=[],services=[],results=[],calls=[];let databaseCreated=false,stage='preflight',work;
 const scrub=value=>{let text=String(value);for(const secret of secrets)if(secret)text=text.replaceAll(secret,'[ephemeral]');return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g,'[ephemeral-jwt]');};
 const psqlEnv={...process.env,PGHOST:config.host,PGPORT:String(config.port),PGUSER:'postgres',PGDATABASE:config.database};
 delete psqlEnv.PGSERVICE;delete psqlEnv.PGSERVICEFILE;delete psqlEnv.PGOPTIONS;
 // Restore helper uses psql from PATH, with this exact local connection context.
 if(config.psql!=='psql')psqlEnv.PATH=dirname(config.psql)+delimiter+process.env.PATH;
 const sql=(input,database=config.database)=>{const r=spawnSync(config.psql,['-X','-qAt','-v','ON_ERROR_STOP=1'],{env:{...psqlEnv,PGDATABASE:database},input,encoding:'utf8',windowsHide:true});if(r.error||r.status!==0)throw Error(scrub(r.error?.message||r.stderr));return r.stdout.trim();};
 const native=(binary,args)=>process.platform==='win32'?execFileSync('wsl.exe',['--exec',binary,...args],{encoding:'utf8',windowsHide:true}):execFileSync(binary,args,{encoding:'utf8'});
 const binaryHash=file=>process.platform==='win32'?native('sha256sum',[file]).split(/\s/)[0]:hash(readFileSync(file));
 const secret=randomBytes(48).toString('hex');secrets.push(secret);
 const sign=claims=>{const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,...claims}),token=body+'.'+createHmac('sha256',secret).update(body).digest('base64url');secrets.push(token);return token;};
 const anon=sign({role:'anon'}),authOrigin='http://127.0.0.1:'+config.authPort,restOrigin='http://127.0.0.1:'+config.restPort;
 const remember=data=>{if(data&&typeof data==='object')for(const[key,value]of Object.entries(data)){if(['access_token','refresh_token'].includes(key)&&typeof value==='string')secrets.push(value);else if(value&&typeof value==='object')remember(value);}};
 const auth=async(path,body,token=anon)=>{const r=await fetch(authOrigin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,apikey:anon,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});const raw=await r.text();let data;try{data=JSON.parse(raw);}catch{data=raw;}remember(data);return {status:r.status,data};};
 const rpc=async(user,name,args)=>{const r=await fetch(restOrigin+'/rpc/'+name,{method:'POST',headers:{authorization:'Bearer '+(user?.token||anon),apikey:anon,'content-type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});const data=await r.json();calls.push({name,status:r.status});return {status:r.status,data};};
 const checkpoint=(state='RUNNING_NOT_PASS')=>writeFileSync(join(config.outputDirectory,'expense-progress.json'),JSON.stringify({state,runnerPid:process.pid,observedAt:new Date().toISOString(),database:config.database,databaseCreated,stage,results,services:services.map(({label,pid,exit})=>({label,pid,exit}))},null,2)+'\n');
 const ok=r=>{assert.equal(r.status,200,scrub(JSON.stringify(r.data)));return r.data;},proof=(name,extra={})=>{results.push({name,status:'PASS',...extra});checkpoint();console.log('[expense-test] '+name);};
 function serviceEnvironment(vars){
  const clean=Object.fromEntries(Object.entries(process.env).filter(([key])=>['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','HOME','WSL_INTEROP','WSL_DISTRO_NAME'].includes(key)));
  return {...clean,...vars,...(process.platform==='win32'?{WSLENV:Object.keys(vars).join(':')}:{})};
 }
 async function start(label,binary,vars){
  const entry={label,binary,pid:null,exit:null,error:null};services.push(entry);checkpoint();
  const command=process.platform==='win32'?'wsl.exe':binary;
  const args=process.platform==='win32'?['--exec','sh','-c','cd "$1";echo $$;exec "$2" '+(label==='auth'?'serve':''),'expense-test-service',work,binary]:(label==='auth'?['serve']:[]);
  const child=spawn(command,args,{env:serviceEnvironment(vars),...(process.platform==='win32'?{}:{cwd:work}),windowsHide:true});entry.child=child;if(process.platform!=='win32')entry.pid=child.pid;
  let out='';child.stdout.on('data',bytes=>{out+=bytes;if(process.platform==='win32'){const line=out.split(/\r?\n/)[0];if(/^\d+$/.test(line)){entry.pid=Number(line);checkpoint();}}});
  child.stderr.on('data',()=>{}); // Never retain service logs that may contain credentials or Auth payloads.
  child.on('error',error=>{entry.error=scrub(error.message);});child.on('exit',code=>{entry.exit=code??-1;});return entry;
 }
 async function ready(origin,path,entry){for(let i=0;i<100;i++){if(entry.error||entry.exit!==null)throw Error('TEST '+entry.label+' exited: '+(entry.error??entry.exit));try{const r=await fetch(origin+path,{signal:AbortSignal.timeout(500)});if(r.ok)return r;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('TEST '+entry.label+' readiness deadline');}
 mkdirSync(config.outputDirectory,{recursive:true});assert(!readable(join(config.outputDirectory,'expense-runtime.json'))&&!readable(join(config.outputDirectory,'expense-progress.json')),'new evidence directory required');checkpoint();
 function readable(file){try{readFileSync(file);return true;}catch{return false;}}
 try{
  assert.equal(hash(readFileSync(join(config.schemaDirectory,'live-public-schema.sql'))),SCHEMA_SHA,'reviewed schema identity required');
  assert.equal(binaryHash(config.authBinary),AUTH_SHA,'qualified Auth binary required');assert.equal(binaryHash(config.restBinary),REST_SHA,'qualified PostgREST binary required');
  const identity=JSON.parse(sql("SELECT jsonb_build_object('directory',current_setting('data_directory'),'port',inet_server_port(),'version',current_setting('server_version_num')::int,'net',(SELECT count(*) FROM pg_extension WHERE extname='pg_net'))",'postgres'));
  assert.equal(identity.directory,config.clusterDirectory);assert.equal(identity.port,config.port);assert(identity.version>=170000&&identity.version<180000);assert.equal(identity.net,0,'no network extension in TEST cluster');
  assert.equal(sql(`SELECT count(*) FROM pg_database WHERE datname='${config.database}'`,'postgres'),'0','never reuse or overwrite a database');
  await freePort(config.authPort);await freePort(config.restPort);
  sql(`CREATE DATABASE ${config.database} WITH TEMPLATE template0`,'postgres');databaseCreated=true;proof('fresh_owned_pg17_database',{schemaSha256:SCHEMA_SHA});
  work=process.platform==='win32'?native('mktemp',['-d','/tmp/vinpoker-expense-runtime.XXXXXX']).trim():mkdtempSync(join(tmpdir(),'vinpoker-expense-runtime-'));
  stage='fresh_auth_migrations';
  const authVars={GOTRUE_DB_DRIVER:'postgres',DB_NAMESPACE:'auth',GOTRUE_DB_DATABASE_URL:`postgres://postgres@127.0.0.1:${config.port}/${config.database}?sslmode=disable&search_path=auth`,GOTRUE_DB_MIGRATIONS_PATH:config.authMigrations,GOTRUE_DB_MAX_POOL_SIZE:'4',GOTRUE_DB_MAX_IDLE_POOL_SIZE:'2',GOTRUE_API_HOST:'127.0.0.1',GOTRUE_API_PORT:String(config.authPort),API_EXTERNAL_URL:authOrigin,GOTRUE_SITE_URL:authOrigin,GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_AUD:'authenticated',GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_JWT_ADMIN_ROLES:'service_role',GOTRUE_JWT_EXP:'3600',GOTRUE_JWT_ISSUER:authOrigin,GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_EXTERNAL_PHONE_ENABLED:'false',GOTRUE_MAILER_AUTOCONFIRM:'true',GOTRUE_DISABLE_SIGNUP:'false',GOTRUE_LOG_LEVEL:'warn',GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED:'true'};
  sql('CREATE SCHEMA auth;');
  const migrationRun=process.platform==='win32'
   ?spawnSync('wsl.exe',['--exec','sh','-c','cd "$1";exec "$2" migrate','expense-test-auth-migrate',work,config.authBinary],{env:serviceEnvironment(authVars),encoding:'utf8',windowsHide:true})
   :spawnSync(config.authBinary,['migrate'],{cwd:work,env:serviceEnvironment(authVars),encoding:'utf8'});
  assert.equal(migrationRun.status,0,scrub(migrationRun.error?.message||migrationRun.stderr||migrationRun.stdout));
  const authService=await start('auth',config.authBinary,authVars);
  const health=await(await ready(authOrigin,'/health',authService)).json();assert(String(health.version).includes('2.198.0'),'pinned Auth version');assert(Number(sql("SELECT count(*) FROM information_schema.columns WHERE table_schema='auth' AND table_name='users'"))>20);assert.equal(sql('SELECT count(*) FROM auth.sessions'),'0');proof('actual_auth_migrations_on_empty_database',{health});
  stage='reviewed_public_restore';const restore=spawnSync(process.execPath,[join(ROOT,'scripts/ops/restore-schema-test-baseline.mjs')],{env:{...psqlEnv,SCHEMA_ARTIFACT_DIR:config.schemaDirectory,SCHEMA_ARTIFACT_SHA256:SCHEMA_SHA},encoding:'utf8',windowsHide:true});assert.equal(restore.status,0,scrub(restore.stderr));assert.equal(sql("SELECT rolbypassrls FROM pg_roles WHERE rolname='service_role'"),'f');
  sql(readFileSync(join(ROOT,MIGRATION)));assert.equal(sql('SELECT count(*) FROM public.club_expense_requests'),'0');proof('exact_pending_source_on_reviewed_schema',{migrationSha256:hash(readFileSync(join(ROOT,MIGRATION)))});
  const unowned=spawnSync(config.psql,['-X','-qAt','-v','ON_ERROR_STOP=1','-f',join(ROOT,'supabase/pending-tests/club_expense_request_auth_fixture_v1.sql')],{env:psqlEnv,encoding:'utf8',windowsHide:true});assert.notEqual(unowned.status,0);assert(unowned.stderr.includes('owned Auth-qualified TEST database required'),'guard must fail before running native fixture');
  sql(`COMMENT ON DATABASE ${config.database} IS 'vinpoker-expense-requests-disposable-v1'`,'postgres');proof('native_fixture_rejects_missing_database_ownership_marker');
  const restService=await start('rest',config.restBinary,{PGRST_DB_URI:`postgres://postgres@127.0.0.1:${config.port}/${config.database}`,PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:secret,PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(config.restPort),PGRST_DB_MAX_ROWS:'1000',PGRST_DB_TX_END:'commit',PGRST_LOG_LEVEL:'warn'});await ready(restOrigin,'/',restService);
  stage='real_auth_and_actors';const users={};for(const role of ['owner','cashier','foreign','outsider','sqlOwner','sqlForeign']){const email='expense-'+randomBytes(8).toString('hex')+'@example.test',password=randomBytes(24).toString('hex');secrets.push(password);assert.equal((await auth('/signup',{email,password})).status,200);const signed=ok(await auth('/token?grant_type=password',{email,password}));assert.match(signed.user.id,/^[a-f0-9-]{36}$/);users[role]={id:signed.user.id,token:signed.access_token};const claims=JSON.parse(Buffer.from(signed.access_token.split('.')[1],'base64url'));assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${claims.session_id}' AND user_id='${signed.user.id}'`),'1','actual Auth service must use this new TEST DB');}proof('real_password_users_and_exact_database_sessions',{actors:6});
  const club=randomUUID(),foreignClub=randomUUID();sql(`INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES('${club}','${users.owner.id}','Expense Portable TEST','TEST','approved'),('${foreignClub}','${users.foreign.id}','Foreign Portable TEST','TEST','approved');INSERT INTO public.club_cashiers(club_id,user_id) VALUES('${club}','${users.cashier.id}');`);
  const id=randomUUID(),submit={p_club_id:club,p_request_id:id,p_category:'supplies',p_amount_vnd:50000,p_incurred_at:new Date().toISOString(),p_description:'LOCAL TEST portable supplier'};
  stage='concurrent_submit';const submitted=await Promise.all([rpc(users.cashier,'submit_club_expense_request_v1',submit),rpc(users.cashier,'submit_club_expense_request_v1',submit)]);submitted.forEach(ok);assert.equal(sql(`SELECT count(*) FROM public.club_expense_request_events WHERE request_id='${id}'`),'1');proof('two_concurrent_submits_one_request_and_event');
  const review={p_club_id:club,p_request_id:id,p_expected_revision:1,p_intent_id:randomUUID(),p_decision:'needs_info',p_reason:'TEST supplier invoice required'};
  assert.equal((await rpc(users.cashier,'review_club_expense_request_v1',review)).status,403);for(const actor of [users.foreign,users.outsider])assert.equal((await rpc(actor,'list_club_expense_requests_v1',{p_club_id:club})).status,403);assert([401,403].includes((await rpc(null,'list_club_expense_requests_v1',{p_club_id:club})).status));proof('actual_signed_actor_club_and_anonymous_denials');
  ok(await rpc(users.owner,'review_club_expense_request_v1',review));const resubmit={...submit,p_expected_revision:2,p_intent_id:randomUUID(),p_amount_vnd:60000,p_description:'LOCAL TEST invoice attached'};assert.equal(ok(await rpc(users.cashier,'resubmit_club_expense_request_v1',resubmit)).revision,3);
  stage='concurrent_review';const approval={...review,p_expected_revision:3,p_decision:'approved',p_reason:''},reviewStarted=performance.now();const decisions=await Promise.all([rpc(users.owner,'review_club_expense_request_v1',{...approval,p_intent_id:randomUUID()}),rpc(users.owner,'review_club_expense_request_v1',{...approval,p_intent_id:randomUUID()})]);assert.equal(decisions.filter(x=>x.status===200).length,1);assert.equal(decisions.filter(x=>x.status===409&&x.data?.code==='PT409').length,1);assert.equal(sql(`SELECT count(*) FROM public.club_expenses WHERE club_id='${club}'`),'0');proof('concurrent_owner_decisions_one_revision_approval_books_nothing',{elapsedMs:Math.round(performance.now()-reviewStarted)});
  stage='concurrent_record';const record={p_club_id:club,p_request_id:id,p_expected_revision:4,p_intent_id:randomUUID(),p_payment_source:'bank',p_confirmed_paid:true};const recorded=await Promise.all([rpc(users.cashier,'record_approved_club_expense_v1',record),rpc(users.cashier,'record_approved_club_expense_v1',record)]),receipt=ok(recorded[0]);assert.equal(ok(recorded[1]).expense_id,receipt.expense_id);assert.equal(sql(`SELECT count(*)||'|'||sum(amount_vnd) FROM public.club_expenses WHERE club_id='${club}'`),'1|60000');assert.equal(sql(`SELECT count(*) FROM public.club_expense_request_events WHERE request_id='${id}'`),'5');proof('two_record_requests_one_canonical_60000_expense',{expenseId:receipt.expense_id});
  const own=ok(await rpc(users.cashier,'get_club_expense_request_v1',{p_club_id:club,p_request_id:id,p_intent_id:record.p_intent_id})),owner=ok(await rpc(users.owner,'get_club_expense_request_v1',{p_club_id:club,p_request_id:id,p_intent_id:record.p_intent_id}));assert.equal(own.intent_receipt.expense_id,receipt.expense_id);assert.equal(owner.intent_receipt,null);assert.equal(owner.request.recorded_expense_id,receipt.expense_id);proof('read_only_lost_ack_receipt_and_same_owner_receiver');
  stage='native_rollback_suites';sql(`INSERT INTO public.clubs(id,owner_id,name,region,status) VALUES('e1960000-0000-4000-8000-000000000010','${users.sqlOwner.id}','Expense SQL TEST','TEST','approved'),('e1960000-0000-4000-8000-000000000090','${users.sqlForeign.id}','Foreign SQL TEST','TEST','approved');`);
  const nativeBefore=sql("SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.club_expenses e");
  for(const name of ['club_expense_request_v1','club_expense_request_review_v1','club_expense_request_resubmit_v1','club_expense_request_record_v1','club_expense_request_record_rollback_v1','club_expense_request_read_v1','club_expense_request_session_v1']){
   const file=join(ROOT,'supabase/pending-tests',name+'.sql'),run=spawnSync(config.psql,['-X','-qAt','-v','ON_ERROR_STOP=1','-f',file],{env:psqlEnv,encoding:'utf8',windowsHide:true});assert.equal(run.status,0,scrub(run.stderr));assert.equal(sql("SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.club_expenses e"),nativeBefore);proof('rollback_native_'+name);
  }
  stage='actual_logout';const claims=JSON.parse(Buffer.from(users.cashier.token.split('.')[1],'base64url'));assert.equal((await auth('/logout?scope=local',{},users.cashier.token)).status,204);assert.equal(sql(`SELECT count(*) FROM auth.sessions WHERE id='${claims.session_id}'`),'0');assert(Number(sql(`SELECT count(*) FROM auth.sessions WHERE user_id='${users.cashier.id}'`))>0);const before=sql("SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.club_expenses e");
  for(const[name,args]of [['list_club_expense_requests_v1',{p_club_id:club}],['get_club_expense_request_v1',{p_club_id:club,p_request_id:id}],['submit_club_expense_request_v1',submit],['review_club_expense_request_v1',review],['resubmit_club_expense_request_v1',resubmit],['record_approved_club_expense_v1',record]])assert.equal((await rpc(users.cashier,name,args)).status,403,name);
  assert.equal(sql("SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.club_expenses e"),before);assert.equal(ok(await rpc(users.owner,'list_club_expense_requests_v1',{p_club_id:club})).rows.length,1);proof('all_six_rpcs_deny_revoked_exact_session_other_session_and_owner_remain');
 }catch(error){results.push({name:stage,status:'FAIL',error:scrub(error.message)});}
 finally{
  for(const entry of services.reverse())if(entry.pid){try{if(process.platform==='win32')native('sh',['-c','if test -e /proc/$1;then test "$(readlink -f /proc/$1/exe)" = "$2" && kill -TERM "$1";fi','expense-test-stop',String(entry.pid),entry.binary]);else entry.child.kill('SIGTERM');for(let i=0;i<40&&entry.exit===null;i++)await new Promise(r=>setTimeout(r,50));assert.notEqual(entry.exit,null,'owned service did not exit');}catch(error){results.push({name:'cleanup_'+entry.label,status:'FAIL',error:scrub(error.message)});}}
  const proofFile={kind:'EXPENSE_PORTABLE_FRESH_AUTH_NATIVE_RUNTIME',observedAt:new Date().toISOString(),sourceHead:spawnSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).stdout?.trim(),runnerSha256:hash(readFileSync(fileURLToPath(import.meta.url))),database:config.database,databaseCreated,fixtureRetained:true,authBinarySha256:AUTH_SHA,restBinarySha256:REST_SHA,schemaSha256:SCHEMA_SHA,migrationSha256:hash(readFileSync(join(ROOT,MIGRATION))),scope:'Fresh database with actual Auth migrations and reviewed public schema; raw signed HTTP/concurrent RPCs and rollback-only native suites with actual Auth-created sessions. Not SDK/browser/final finance420 or hosted production proof. No database reset/drop or production apply.',services:services.map(({label,pid,exit})=>({label,pid,exit})),results,calls};
  writeFileSync(join(config.outputDirectory,'expense-runtime.json'),scrub(JSON.stringify(proofFile,null,2))+'\n');
  checkpoint('FINISHED_SEE_EXPENSE_RUNTIME_JSON');
 }
 assert(results.length>0&&!results.some(x=>x.status!=='PASS'),'Expense runtime incomplete; inspect sanitized expense-runtime.json');return {passed:results.length,proofFile:join(config.outputDirectory,'expense-runtime.json')};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(await runExpenseTest(parseExpenseTestConfig(process.env))));}catch{console.error('Expense TEST qualification failed. Configuration or sanitized runtime evidence identifies the failed boundary.');process.exitCode=1;}
}
