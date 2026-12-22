import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';

assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGDATABASE,'pt_drawer_shape_ci');
function query(sql, params={}) {
  const args = Object.entries(params).flatMap(([k,v])=>['-v',k+'='+(v??'')]);
  return JSON.parse(execFileSync('psql',['-XqAt','-v','ON_ERROR_STOP=1',...args],{input:sql,encoding:'utf8'}).trim());
}
const scope=query(`select json_build_object('club',d.club_id,'dealer',d.id,'recipient',d.user_id,
 'cashier',cc.user_id,'statement',s.id,'shift',t.id) from dealers d
 join club_cashiers cc on cc.club_id=d.club_id join dealer_payroll_statements s on s.dealer_id=d.id
 join cashier_till_shifts t on t.club_id=d.club_id;`);
const {outputFiles}=await build({
  stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {PtStatementControl} from '@/components/cashier/PtStatementControl';
    import {DealerSalaryScreen} from '@/components/dealer-app/salary/DealerSalaryScreen';
    const {club,dealer,role}=window.fixture;
    createRoot(document.getElementById('root')).render(role==='recipient' ? <DealerSalaryScreen/> :
      <PtStatementControl clubId={club} dealerId={dealer} dealerName="TEST PT" canFinalize={false} onFinalized={()=>{}}/>);
  `},bundle:true,write:false,jsx:'automatic',alias:{'@':path.resolve('src')},
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'disposable-session',setup(b){
    b.onResolve({filter:/^(@\/(integrations\/supabase\/client|hooks\/(useAuth|dealer\/useDealerLink))|react-i18next)$/},
      ()=>({path:'session',namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
      const f=window.fixture;
      const auth={user:{id:f.id},session:{},loading:false};
      export const useAuth=()=>auth;
      export const useTranslation=()=>({t:(_key,fallback)=>fallback});
      export const useDealerLink=()=>({dealer:{dealerId:f.dealer,clubId:f.club},source:'live',loading:false,isDealer:true});
      export const supabase={rpc:window.rpc};
    `}));
  }}]
});
import jws from 'jws';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

export async function startApi(scope,query) {
  const secret=randomBytes(48).toString('hex');
  const name='pt421-'+randomUUID();
  const url='http://127.0.0.1:30421';
  const docker=(...args)=>execFileSync('docker',args,{env:{...process.env,
    PGRST_JWT_SECRET:secret,
    PGRST_DB_URI:'postgres://pt_test_api:local_fixture@127.0.0.1:5432/pt_drawer_shape_ci'}});
  const stop=()=>docker('stop','-t','2',name);
  docker('run','--rm','--detach','--name',name,'--network','host',
    '-e','PGRST_JWT_SECRET','-e','PGRST_DB_URI','-e','PGRST_DB_ANON_ROLE=anon',
    '-e','PGRST_SERVER_HOST=127.0.0.1','-e','PGRST_SERVER_PORT=30421',
    'postgrest/postgrest:v12.2.3');
  async function rpc(role,method,args) {
    const token=jws.sign({header:{alg:'HS256',typ:'JWT'},secret,
      payload:{role:'authenticated',sub:scope[role],exp:Math.floor(Date.now()/1000)+300}});
    const res=await fetch(url+'/rpc/'+method,{method:'POST',redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
    return {status:res.status,data:await res.json()};
  }
  try {
    for(let i=0;i<60;i++) {
      const ready=await fetch(url+'/',{signal:AbortSignal.timeout(1500)}).catch(()=>null);
      if(ready?.ok) break;
      await wait(250);
    }
    const result=await rpc('recipient','get_my_pt_wage',{p_dealer_id:scope.dealer});
    assert.equal(result.status,200,result.data.code);
    assert.deepEqual(result.data.recent_payments,[]);
    assert.equal((await rpc('cashier','get_my_pt_wage',{p_dealer_id:scope.dealer})).status,403);
    console.log('PASS PostgREST dealer isolation');
  } catch(e) { stop(); throw e; }

  async function revokeWhileBlocked(target,args) {
    const before=()=>query(`select json_build_array(
      (select count(*) from dealer_pt_wage_payments),
      (select count(*) from cashier_buyin_movements),
      (select count(*) from payroll_audit_log),
      (select pt_wage_payment_id from dealer_payroll_statements where id=:'statement'),
      (select status from dealer_pt_wage_settlements where statement_id=:'statement'));`,scope);
    const snapshot=before();
    const lock=spawn('psql',['-XqAt','-v','ON_ERROR_STOP=1','-v','statement='+scope.statement]);
    const replay=target==='replay';
    const hold=replay ? "select 1 from dealer_pt_wage_settlements where statement_id=:'statement' for update"
      : 'lock table '+target+' in share mode; select 1';
    const exit=once(lock,'exit');
    try {
      const ready=once(lock.stdout,'data');
      lock.stdin.write('begin; '+hold+';\n');
      assert.equal(String((await ready)[0]).trim(),'1');
      const pending=rpc('cashier','pay_finalized_part_time_payroll_statement',args);
      const predicate=replay?"l.locktype='transactionid'":"l.mode='RowExclusiveLock' and l.relation=:'target'::regclass";
      let blocked=false;
      for(let i=0;i<80;i++) {
        blocked=query(`select to_json(exists(select from pg_locks l join pg_stat_activity a using(pid)
          where a.usename='pt_test_api' and not l.granted and ${predicate}))`,{target});
        if(blocked) break;
        await wait(60);
      }
      assert(blocked,'expected wait on '+target);
      assert.equal(query("delete from club_cashiers where club_id=:'club' and user_id=:'cashier' returning 1",scope),1);
      lock.stdin.end('commit;\n');
      assert.equal((await exit)[0],0);
      const denied=await pending;
      assert.equal(denied.status,403);
      assert.equal(denied.data.code,'42501');
      assert.equal(denied.data.message,'PAYROLL_STATEMENT_FORBIDDEN');
      assert(!('payment_id' in denied.data));
      assert.deepEqual(before(),snapshot);
      assert.equal(query("insert into club_cashiers(club_id,user_id) values(:'club',:'cashier') returning 1",scope),1);
      console.log('PASS PostgREST 403 and unchanged facts',target);
    } finally {
      if(!lock.stdin.writableEnded) lock.stdin.end('rollback;\n');
    }
  }
  return {rpc,revokeWhileBlocked,stop};
}

const api=await startApi(scope,query);
let submitted;
const browser=await chromium.launch({headless:true});
const errors=[];
let writes=0;
async function open(role,width) {
  const page=await browser.newPage({viewport:{width,height:900},locale:'vi-VN'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.exposeFunction('rpc',async(name,args)=>{
    try {
      if (role==='recipient' && name==='get_my_pt_wage') {
        assert.equal(args.p_dealer_id,scope.dealer);
      } else if (role==='cashier' && name==='get_part_time_payroll_statement_status_v1') {
        assert.equal(args.p_club_id,scope.club);
        assert.equal(args.p_dealer_id,scope.dealer);
      } else {
        assert.equal(role,'cashier');
        assert.equal(name,'pay_finalized_part_time_payroll_statement');
        assert.equal(args.p_statement_id,scope.statement);
        assert.equal(args.p_payment_method,'cash');
        assert.equal(++writes,1);
        submitted=args;
      }
      const response=await api.rpc(role,name,args);
      assert.equal(response.status,200,response.data?.code);
      return {data:response.data,error:null};
    } catch(e) { errors.push(e.message); return {error:{message:'TEST RPC failed'},data:null}; }
  });
  await page.route('**/*',route=>route.request().url()==='http://localhost/' ?
    route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'}) : route.abort());
  await page.goto('http://localhost/');
  await page.evaluate(f=>{window.fixture=f},{role,id:scope[role],dealer:scope.dealer,club:scope.club});
  await page.addScriptTag({content:outputFiles[0].text});
  await page.addStyleTag({path:'pt-test.css'});
  return page;
}
try {
  for(const target of ['cashier_buyin_movements','payroll_audit_log']) {
    await api.revokeWhileBlocked(target,{p_statement_id:scope.statement,p_payment_method:'cash',p_idempotency_key:randomUUID()});
  }
  const recipients=[];
  for (const width of [390,820,1440]) {
    const page=await open('recipient',width);
    await page.getByText('Chưa có lịch sử thanh toán',{exact:true}).waitFor();
    recipients.push({width,page});
  }
  const cashier=await open('cashier',1440);
  await cashier.getByText('Phát lương và tất toán',{exact:true}).click();
  await cashier.getByLabel('Phương thức chi PT').selectOption('cash');
  await cashier.getByText('Xác nhận phát lương',{exact:true}).click();
  await cashier.getByText('Phương thức chi: Tiền mặt',{exact:true}).waitFor();
  const proof=query(`select json_build_object('receipt',p.id,'amount',p.amount_vnd,'shift',m.shift_id,'club',p.club_id,
    'dealer',p.dealer_id,'statement',s.id,'method',p.payment_method) from dealer_payroll_statements s
    join dealer_pt_wage_payments p on p.id=s.pt_wage_payment_id and p.statement_id=s.id
    join cashier_buyin_movements m on m.dealer_pt_wage_payment_id=p.id and m.amount=p.amount_vnd
    join payroll_audit_log a on a.record_id=p.id and a.changed_by=p.paid_by
    where s.id=:'statement' and p.paid_by=:'cashier';`,scope);
  for(const field of ['shift','club','dealer','statement']) assert.equal(proof[field],scope[field]);
  assert.equal(proof.amount,12345);
  assert.equal(proof.method,'cash');
  await cashier.getByText('Mã chứng từ: '+proof.receipt,{exact:true}).waitFor();
  const committed=Date.now();
  for(const {width,page:recipient} of recipients) {
    const item=recipient.getByRole('listitem').filter({hasText:proof.receipt});
    await item.waitFor({timeout:75000});
    assert.equal(await item.count(),1);
    assert.equal(await recipient.evaluate(()=>performance.getEntriesByType('navigation').length),1);
    assert(await recipient.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    console.log('PASS pre-opened dealer auto refresh',width,Date.now()-committed);
    assert.match(await item.innerText(),/12\.345/);
    assert.match(await item.innerText(),/Tiền mặt/);
    await recipient.close();
    console.log('PASS dealer PT receipt',width);
  }
  await api.revokeWhileBlocked('replay',submitted);
  const retry=await api.rpc('cashier','pay_finalized_part_time_payroll_statement',submitted);
  assert.equal(retry.status,200);
  assert.equal(retry.data.payment_id,proof.receipt);
  assert.equal(retry.data.idempotent,true);
  console.log('PASS PostgREST authorized retry same receipt');
  assert.equal(writes,1);
  assert.deepEqual(errors,[]);
  console.log('PASS cashier to committed PT payment to dealer history');
} finally {
  console.log('browser errors',errors.map(x=>x.slice(0,140)));
  await browser.close();
  api.stop();
}
