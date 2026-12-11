import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
assert.equal(process.env.VINPOKER_EVENT_DAY_NATIVE,'owned-canonical64i-only');
const root=fileURLToPath(new URL('../../',import.meta.url)),env={...process.env,PGHOST:'127.0.0.1',PGPORT:'5659',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'};for(const k of ['PGPASSWORD','PGHOSTADDR','PGOPTIONS','PGSERVICE','PGSERVICEFILE','DATABASE_URL','SUPABASE_DB_URL'])delete env[k];
function run(input){return spawnSync('D:/tools/PostgreSQL-17.11/bin/psql.exe',['-w','-X','-qAt','-v','ON_ERROR_STOP=1'],{env,input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});}
function sql(input){const r=run(input);assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
assert.equal(sql('SHOW data_directory'),'/tmp/vinpoker-full-journey-canonical64i-20261211/data');assert.equal(sql("SELECT shobj_description(oid,'pg_database')FROM pg_database WHERE datname=current_database()"),'vinpoker-owned-native-full-journey-canonical64i-20261211');assert.equal(sql('SELECT count(*)FROM ops_canonical64_i.source_receipts'),'41');assert.equal(sql('SELECT count(*)FROM auth.users'),'0');assert.equal(sql("SELECT count(*)FROM pg_extension WHERE extname IN('pg_net','http','pg_cron')"),'0');assert.equal(sql("SELECT count(*)FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net'"),'0');
const read=p=>readFileSync(root+p,'utf8').replace(/\r\n?/g,'\n'),inside=s=>s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,''),original=read('supabase/migrations/20261029090402_finance_rake_event_day_recognition_v1.sql'),candidate=read('supabase/pending-migrations/20261211023434_captured_finance_event_day_parent_v1.sql'),names=['20261029092203_owner_tour_rake_live_read_v1.sql','20261029092520_tour_revenue_buy_close_snapshot_v1.sql','20261029092756_close_tournament_buy_v1.sql','20261029100324_tour_revenue_shared_live_source_v1.sql','20261029100837_finance_receipt_snapshot_revenue_v1.sql','20261029102508_tour_revenue_buy_state_read_v1.sql','20270128000304_fnb_cancel_snapshot_cost_v1.sql','20270128000373_fnb_frozen_source_attribution_v1.sql'],tail=names.map(p=>inside(read('supabase/migrations/'+p))).join('\n'),pipeline=inside(candidate)+'\n'+tail,signature='public.get_club_finance_summary(timestamptz,timestamptz,uuid)',catalogSql='SELECT md5(jsonb_agg(to_jsonb(p)ORDER BY p.oid)::text)FROM pg_proc p',catalogBefore=sql(catalogSql),factsSql="SELECT jsonb_agg(jsonb_build_array(n.nspname,c.relname,(xpath('/row/h/text()',query_to_xml(format('SELECT md5(coalesce(jsonb_agg(to_jsonb(t)ORDER BY to_jsonb(t)::text)::text,''[]''))AS h FROM %I.%I t',n.nspname,c.relname),false,true,'')))[1]::text)ORDER BY n.nspname,c.relname)FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN('r','p')AND n.nspname NOT LIKE 'pg_%'AND n.nspname<>'information_schema'",factsBefore=sql(factsSql),cases=[],pass=name=>cases.push(name);
function unchanged(){assert.equal(sql(catalogSql),catalogBefore);assert.equal(sql("SELECT to_regprocedure('floor_private.tour_revenue_live_source_v1(uuid)')IS NULL"),'t');}
function failure(name,text,message){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,3,name);assert.ok(r.stderr.includes(message),name+': '+r.stderr);unchanged();pass(name);}
function success(name,text){const r=run('BEGIN;\n'+text+'\nROLLBACK;');assert.equal(r.status,0,name+': '+r.stderr);unchanged();pass(name);return r.stdout.trim();}
const mapped=original.replace('c8a6b9d7bc5778a771b42a3c60454270','37a7bdc3acfbd7ad0e5f18d0c748c2bc');assert.equal(candidate.slice(candidate.indexOf('DO $patch$')),mapped.slice(mapped.indexOf('DO $patch$')));
failure('original event-day refuses LF capture',inside(original),'finance_event_day_dependency_drift_or_collision');
const post="SELECT md5(pg_get_functiondef('public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure));",final=success('qualified LF event-day and exact nine-source chain installs',pipeline+'\n'+post);assert.equal(final,'2836fc44cbc74dcdbd47bffeaca387bd');
const crlf="DO $crlf$DECLARE d text;b text;BEGIN SELECT pg_get_functiondef(oid),prosrc INTO d,b FROM pg_proc WHERE oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure;EXECUTE replace(d,b,replace(b,chr(10),chr(13)||chr(10)));ASSERT(SELECT md5(prosrc)FROM pg_proc WHERE oid='public.get_club_finance_summary(timestamptz,timestamptz,uuid)'::regprocedure)='c8a6b9d7bc5778a771b42a3c60454270';END $crlf$;";
assert.equal(success('actual CRLF originals converge to exact same final finance reader',crlf+'\n'+inside(original)+'\n'+tail+'\n'+post),final);
failure('CRLF and capturedLF paths exclusive',crlf+'\n'+inside(candidate),'captured_event_day_parent_drift');
failure('event-day repeat refused',inside(candidate)+'\n'+inside(candidate),'captured_event_day_parent_drift');
for(const[name,alter]of[['owner','ALTER FUNCTION '+signature+' OWNER TO authenticator;'],['ACL','GRANT EXECUTE ON FUNCTION '+signature+' TO anon;'],['config','ALTER FUNCTION '+signature+' SET search_path=pg_catalog;'],['invoker','ALTER FUNCTION '+signature+' SECURITY INVOKER;'],['volatility','ALTER FUNCTION '+signature+' VOLATILE;'],['installer','SET LOCAL ROLE service_role;']])failure(name+' drift refused',alter+'\n'+inside(candidate),'captured_event_day_parent_drift');
failure('unknown finance overload refused',"CREATE FUNCTION public.get_club_finance_summary(text)RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;\n"+inside(candidate),'captured_event_day_parent_drift');
failure('private classifier remains uncallable',pipeline+'\nSET LOCAL ROLE authenticated;SELECT floor_private.tour_revenue_live_source_v1(NULL);','permission denied');
failure('anon live reader denied',pipeline+'\nSET LOCAL ROLE anon;SELECT public.get_owner_tour_rake_live_v1(NULL);','permission denied');
let baseFixture=read('tests/cashier/fnb733.link-targets.case.sql');const dbGuard="ASSERT current_database()='vinpoker_ops_cash115_qualified_c' AND host(inet_server_addr())='127.0.0.1' AND inet_server_port()=55441;",dataGuard="ASSERT current_setting('data_directory')='/tmp/vinpoker-sol-local-20261016-0e79a729/data';";assert.ok(baseFixture.includes(dbGuard)&&baseFixture.includes(dataGuard));baseFixture=baseFixture.replace(dbGuard,"ASSERT current_database()='postgres'AND host(inet_server_addr())='127.0.0.1'AND inet_server_port()=5659;").replace(dataGuard,"ASSERT current_setting('data_directory')='/tmp/vinpoker-full-journey-canonical64i-20261211/data';");const seam=' -- Missing entry remains an explicit unavailable count, never a silently valid person link.';assert.equal(baseFixture.split(seam).length,2);const prefix=baseFixture.split(seam)[0];
const paidCase=[
"DECLARE menu uuid:=gen_random_uuid();ingredient uuid:=gen_random_uuid();foreign_actor uuid:=gen_random_uuid();foreign_club uuid:=gen_random_uuid();oid uuid;request_id text:=gen_random_uuid()::text;r jsonb;s jsonb;f jsonb;source_before jsonb;line_before jsonb;BEGIN",
"INSERT INTO auth.users(id)VALUES(foreign_actor);INSERT INTO public.clubs(id,owner_id,name,region,status)VALUES(foreign_club,foreign_actor,'Native foreign owner TEST','TEST','approved');",
"INSERT INTO public.fnb_settings(club_id,fnb_in_club_net,source_snapshot_enabled)VALUES(club,true,true)ON CONFLICT(club_id)DO UPDATE SET fnb_in_club_net=true,source_snapshot_enabled=true;",
"INSERT INTO public.fnb_menu_items(id,club_id,name,price_vnd,is_active,tracks_inventory)VALUES(menu,club,'Native tracked meal TEST',50000,true,true);",
"INSERT INTO public.fnb_ingredients(id,club_id,name,stock_unit,on_hand,avg_unit_cost)VALUES(ingredient,club,'Native ingredient TEST','unit',10,5000);",
"INSERT INTO public.fnb_recipe_items(club_id,menu_item_id,ingredient_id,qty)VALUES(club,menu,ingredient,2);",
"PERFORM set_config('role','authenticated',true);",
"r:=public.fnb_create_order(club,'counter',NULL,'Native tracked TEST',NULL,jsonb_build_array(jsonb_build_object('menu_item_id',menu,'qty',1)),request_id,physical,actor);ASSERT r->>'status'='ok',r::text;oid:=(r->>'order_id')::uuid;",
"r:=public.fnb_mark_paid(oid,request_id);ASSERT r->>'status'='ok',r::text;",
"r:=public.fnb_mark_paid(oid,request_id);ASSERT r->>'idempotent'='true',r::text;",
"s:=public.fnb_get_source_attribution_v1(club,now()-interval '1 hour',now()+interval '1 hour');f:=public.fnb_get_report(now()-interval '1 hour',now()+interval '1 hour',club);",
"ASSERT s#>>'{totals,revenue}'='50000'AND s#>>'{totals,cogs}'='10000'AND s#>>'{totals,contribution}'='40000',s::text;",
"ASSERT s#>>'{totals,revenue}'=f->>'revenue'AND s#>>'{totals,cogs}'=f->>'cogs'AND s#>>'{totals,contribution}'=f->>'grossProfit',f::text;",
"f:=public.get_club_finance_summary(now()-interval '1 hour',now()+interval '1 hour',club);ASSERT(f->>'net')::numeric=40000,f::text;",
"BEGIN PERFORM public.fnb_get_source_attribution_v1(foreign_club,now()-interval '1 hour',now()+interval '1 hour');RAISE EXCEPTION 'foreign source report accepted';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='forbidden';END;",
"PERFORM set_config('request.jwt.claim.sub',foreign_actor::text,true);",
"r:=public.fnb_cancel_order(oid,'foreign attempt');ASSERT r->>'error'='Forbidden';",
"BEGIN PERFORM public.get_club_finance_summary(now()-interval '1 hour',now()+interval '1 hour',club);RAISE EXCEPTION 'foreign finance accepted';EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM='forbidden';END;",
"PERFORM set_config('request.jwt.claim.sub',actor::text,true);",
"PERFORM set_config('role','postgres',true);",
"ASSERT(SELECT on_hand=8 FROM public.fnb_ingredients WHERE id=ingredient);",
"SELECT to_jsonb(x)INTO STRICT source_before FROM floor_private.fnb_order_source_snapshot_v1 x WHERE order_id=oid;ASSERT source_before->>'source_kind'='tournament'AND source_before->>'tournament_id'=tour::text AND source_before->>'table_session_id'=sess::text,source_before::text;",
"SELECT to_jsonb(x)INTO STRICT line_before FROM floor_private.fnb_paid_line_snapshot_v1 x WHERE order_id=oid;ASSERT(line_before->>'unit_cost')::numeric=10000;",
"PERFORM set_config('role','authenticated',true);r:=public.fnb_set_recipe(menu,jsonb_build_array(jsonb_build_object('ingredient_id',ingredient,'qty',7)));ASSERT r->>'status'='ok';",
"r:=public.fnb_cancel_order(oid,'Native full return TEST');ASSERT r->>'status'='ok'AND r->>'returned_cogs_vnd'='10000'AND r->>'retained_cogs_vnd'='0',r::text;",
"r:=public.fnb_cancel_order(oid,'Native retry TEST');ASSERT r->>'idempotent'='true';",
"s:=public.fnb_get_source_attribution_v1(club,now()-interval '1 hour',now()+interval '1 hour');f:=public.fnb_get_report(now()-interval '1 hour',now()+interval '1 hour',club);",
"ASSERT(s#>>'{totals,revenue}')::numeric=0 AND(s#>>'{totals,cogs}')::numeric=0 AND(s#>>'{totals,contribution}')::numeric=0,s::text;ASSERT(f->>'revenue')::numeric=0 AND(f->>'cogs')::numeric=0,f::text;",
"f:=public.get_club_finance_summary(now()-interval '1 hour',now()+interval '1 hour',club);ASSERT(f->>'net')::numeric=0,f::text;",
"PERFORM set_config('role','postgres',true);",
"ASSERT(SELECT on_hand=10 FROM public.fnb_ingredients WHERE id=ingredient);ASSERT(SELECT sum(delta)=0 AND count(*)=2 FROM public.fnb_stock_movements WHERE ref_id=oid AND ref_type='order');",
"ASSERT(SELECT to_jsonb(x)=source_before FROM floor_private.fnb_order_source_snapshot_v1 x WHERE order_id=oid);ASSERT(SELECT to_jsonb(x)=line_before FROM floor_private.fnb_paid_line_snapshot_v1 x WHERE order_id=oid);",
"BEGIN UPDATE floor_private.fnb_paid_line_snapshot_v1 SET unit_cost=0 WHERE order_id=oid;RAISE EXCEPTION 'paid snapshot changed';EXCEPTION WHEN object_not_in_prerequisite_state THEN ASSERT SQLERRM='fnb_paid_line_snapshot_immutable';END;",
"BEGIN UPDATE floor_private.fnb_order_source_snapshot_v1 SET reason='changed'WHERE order_id=oid;RAISE EXCEPTION 'source changed';EXCEPTION WHEN object_not_in_prerequisite_state THEN ASSERT SQLERRM='fnb_order_source_immutable';END;",
"END;"
].join('\n');
success('actual paid50000/cost10000 source-report-owner handoff and recipe-independent full cancel, retry and conservation',pipeline+'\n'+prefix+paidCase+'\nEND $case$;');
const receiptCase=[
"DECLARE p1 uuid:=gen_random_uuid();p2 uuid:=gen_random_uuid();p3 uuid:=gen_random_uuid();bad_player uuid:=gen_random_uuid();bad_tour uuid:=gen_random_uuid();legacy_tour uuid:=gen_random_uuid();day_start timestamptz:=date_trunc('day',now()AT TIME ZONE 'Asia/Ho_Chi_Minh')AT TIME ZONE 'Asia/Ho_Chi_Minh';r jsonb;f jsonb;x jsonb;BEGIN",
"INSERT INTO auth.users(id)VALUES(p1),(p2),(p3),(bad_player);",
"UPDATE public.tournaments SET start_time=day_start+interval '1 hour',created_at=day_start-interval '10 days',rake_amount=999999,service_fee_amount=888888 WHERE id=tour;",
"-- New trusted synthetic paid-receipt rows test readers only; no existing receipt or price is rewritten.",
"INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,cashier_paid_at,price_snapshot)VALUES",
"(tour,p1,club,100000,101550,'ONLINE-NATIVE-'||p1,'confirmed',clock_timestamp(),'{\"buy_in\":100000,\"rake\":1000,\"service_fee\":500,\"platform_fee\":50,\"total_pay\":101550}'),",
"(tour,p2,club,100000,102550,'CASH-NATIVE-'||p2,'confirmed',clock_timestamp(),'{\"buy_in\":100000,\"rake\":2000,\"service_fee\":500,\"platform_fee\":50,\"total_pay\":102550}'),",
"(tour,p3,club,100000,103550,'REENTRY-NATIVE-'||p3,'confirmed',clock_timestamp(),'{\"buy_in\":100000,\"rake\":3000,\"service_fee\":500,\"platform_fee\":50,\"total_pay\":103550}');",
"PERFORM set_config('role','authenticated',true);",
"r:=public.get_owner_tour_rake_live_v1(club);SELECT e INTO STRICT x FROM jsonb_array_elements(r->'tours')e WHERE e->>'tournamentId'=tour::text;",
"ASSERT(x->>'rake')::numeric=6000 AND(x->>'rakeOnline')::numeric=1000 AND(x->>'rakeOffline')::numeric=2000 AND(x->>'rakeReentry')::numeric=3000,x::text;",
"ASSERT(x->>'serviceFee')::numeric=1500 AND(x->>'platformFee')::numeric=150 AND(x->>'collected')::numeric=307650,x::text;",
"f:=public.get_club_finance_summary(day_start,day_start+interval '1 day',club);ASSERT(f->>'net')::numeric=7500,f::text;",
"r:=public.close_tournament_buy_v1(tour);ASSERT r->>'status'='closed',r::text;r:=public.get_tour_revenue_buy_close_v1(tour);ASSERT r->>'status'='final'AND(r->>'canExport')::boolean,r::text;ASSERT(r#>>'{snapshot,rake}')::numeric=6000 AND(r#>>'{snapshot,serviceFee}')::numeric=1500,r::text;",
"r:=public.close_tournament_buy_v1(tour);ASSERT r->>'status'='already_closed';",
"PERFORM set_config('role','postgres',true);",
"BEGIN UPDATE floor_private.tour_revenue_buy_close_v1 SET snapshot='{}'WHERE tournament_id=tour;RAISE EXCEPTION 'official snapshot changed';EXCEPTION WHEN object_not_in_prerequisite_state THEN ASSERT SQLERRM='tour_revenue_snapshot_immutable';END;",
"INSERT INTO public.tournaments(id,club_id,name,status,live_status,start_time)VALUES(bad_tour,club,'Native malformed legacy receipt TEST','active','playing',day_start-interval '3 days'),(legacy_tour,club,'Native terminal no snapshot TEST','completed','finished',day_start-interval '4 days');",
"INSERT INTO public.tournament_registrations(tournament_id,player_id,club_id,buy_in,total_pay,reference_code,status,cashier_paid_at,price_snapshot)VALUES(bad_tour,bad_player,club,100000,100001,'NATIVE-MALFORMED-'||bad_player,'confirmed',clock_timestamp(),'{\"buy_in\":100000,\"rake\":1000,\"service_fee\":0,\"platform_fee\":0,\"total_pay\":100001}');",
"PERFORM set_config('role','authenticated',true);",
"r:=public.get_owner_tour_rake_live_v1(club);SELECT e INTO STRICT x FROM jsonb_array_elements(r->'tours')e WHERE e->>'tournamentId'=bad_tour::text;ASSERT(x->>'unavailableBuys')::integer=1 AND x->'rake'='null'::jsonb,x::text;",
"BEGIN PERFORM public.get_club_finance_summary(day_start-interval '5 days',day_start+interval '1 day',club);RAISE EXCEPTION 'malformed accepted';EXCEPTION WHEN invalid_parameter_value THEN ASSERT SQLERRM='finance_report_receipt_price_unavailable';END;",
"f:=public.get_club_finance_summary(day_start,day_start+interval '1 day',club);ASSERT(f->>'net')::numeric=7500,f::text;",
"r:=public.get_tour_revenue_buy_close_v1(legacy_tour);ASSERT r->>'status'='snapshot_missing'AND NOT(r->>'canExport')::boolean,r::text;",
"BEGIN PERFORM public.close_tournament_buy_v1(legacy_tour);RAISE EXCEPTION 'terminal buy close accepted';EXCEPTION WHEN object_not_in_prerequisite_state THEN ASSERT SQLERRM='buy_close_terminal_tournament';END;",
"PERFORM set_config('role','postgres',true);",
"END;"
].join('\n');
success('receipt prices and event day, online/offline/reentry allocation, immutable official close, malformed/legacy fail closed',pipeline+'\n'+prefix+receiptCase+'\nEND $case$;');
assert.equal(sql(factsSql),factsBefore);pass('all table facts unchanged after complete rollback');
console.log(JSON.stringify({kind:'OWNED_NATIVE_CAPTURED_EVENT_DAY_AND_FULL304373_CHAIN',cases:cases.length,passed:cases,originalInstallerByteIdenticalExceptProvedBodyPin:true,finalFinanceFullMd5:final,actualPaidVnd:50000,actualCostVnd:10000,paidSourceReportOwnerContribution:40000,cancelledSourceReportOwnerContribution:0,inventoryBeforeAfter:10,recipeChangedAfterPayment:true,foreignTenantDenied:true,syntheticReceiptRake:6000,syntheticReceiptServiceFee:1500,syntheticReceiptPlatformFee:150,syntheticReceiptCollected:307650,receiptEventDayNet:7500,immutableBuyCloseAndMalformedLegacyDenial:true,immutablePaidAndSourceSnapshots:true,paymentAndCancelReplayNoDuplicateEffects:true,fixturesRolledBack:true,candidatePersisted:false,productionChanged:false,qualification:false,limits:'Native SQL synthetic owner and paid/cancel/report fixtures; no realAuth/browser, actual concurrency, final64/420/421/V04 or production qualification.'},null,2));
