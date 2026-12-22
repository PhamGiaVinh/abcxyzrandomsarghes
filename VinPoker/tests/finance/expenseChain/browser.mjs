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
const browser=await chromium.launch({headless:true});
const errors=[];
let writes=0;
async function open(role,width) {
  const page=await browser.newPage({viewport:{width,height:900},locale:'vi-VN'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.exposeFunction('rpc',async(name,args)=>{
    try {
      const session="set role authenticated; set test.uid=:'uid'; ";
      let sql;
      if (role==='recipient' && name==='get_my_pt_wage') {
        assert.equal(args.p_dealer_id,scope.dealer);
        sql="select get_my_pt_wage(:'p_dealer_id');";
      } else if (role==='cashier' && name==='get_part_time_payroll_statement_status_v1') {
        assert.equal(args.p_club_id,scope.club);
        assert.equal(args.p_dealer_id,scope.dealer);
        sql="select get_part_time_payroll_statement_status_v1(:'p_club_id',:'p_dealer_id',nullif(:'p_request_id','')::uuid);";
      } else {
        assert.equal(role,'cashier');
        assert.equal(name,'pay_finalized_part_time_payroll_statement');
        assert.equal(args.p_statement_id,scope.statement);
        assert.equal(args.p_payment_method,'cash');
        assert.equal(++writes,1);
        sql="select pay_finalized_part_time_payroll_statement(:'p_statement_id',:'p_payment_method',nullif(:'p_payment_reference',''),:'p_idempotency_key',:'p_note');";
      }
      return {data:query(session+sql,{p_request_id:null,...args,uid:scope[role]}),error:null};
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
  assert.equal(writes,1);
  assert.deepEqual(errors,[]);
  console.log('PASS cashier to committed PT payment to dealer history');
} finally {
  console.log('browser errors',errors.map(x=>x.slice(0,140)));
  await browser.close();
}
