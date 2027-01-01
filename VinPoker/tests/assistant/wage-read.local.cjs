const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require("playwright");
// Offline browser replay of synthetic PostgREST reads from --archived-owner-margin.
(async()=>{
const css=fs.readFileSync(process.argv[3],"utf8");
const captures=JSON.parse(require("zlib").gunzipSync(fs.readFileSync(process.argv[2])));
assert.deepEqual(captures.map(rows=>rows[1].data.rows.length),[0,1]);
for(const reads of captures){
 assert.deepEqual(reads.map(x=>x.name),["assistant_owner_support","assistant_tour_expense_groups","assistant_day_base_pay","assistant_wage_review"]);
 assert.equal(reads[0].args.p_club,"92000000-0000-4000-8000-000000000001");
 assert.equal(reads[3].args.p_revision,1);
}
const cross=process.argv[4] && JSON.parse(require("zlib").gunzipSync(fs.readFileSync(process.argv[4])));
// The SQL receipt is captured later than the day-only reads. Reuse only the frozen report.
const delayed=cross?.report && cross.result;
const mixed=delayed || (cross?.base && cross);
if(delayed){
 const report=cross.report,scope={p_club:captures[0][0].args.p_club,p_day:report.day};
 assert.equal(report.registrations.bot.length,1);
 const tour=report.registrations.botTours[report.registrations.bot[0]];
 captures.splice(0,captures.length,[{name:"assistant_owner_support",args:scope,data:report},
   {name:"assistant_tour_dealer_days",args:{...scope,p_tour:tour,p_revision:1},data:delayed}]);
}else if(mixed){
 const reads=captures[0];
 captures.splice(0,captures.length,[reads[0],{name:"assistant_tour_dealer_days",args:reads[3].args,data:mixed}]);
}else if(cross)for(const reads of captures)reads.push({name:"assistant_tour_base_days",args:reads[3].args,data:cross});
const result=await require('esbuild').build({write:false,bundle:true,jsx:"automatic",define:{"import.meta.env":JSON.stringify({VITE_ASSISTANT_TOUR_DEALER_DAYS:mixed?"true":"false",VITE_ASSISTANT_WAGE_REVIEW:"true",VITE_ASSISTANT_TOUR_BASE_DAYS:cross?"true":"false"}),"process.env.NODE_ENV":'"production"'},
 plugins:[{name:"mock",setup(b){b.onResolve({filter:/integrations\/supabase\/client$/},()=>({path:"mock",namespace:"local"}));
 b.onLoad({filter:/.*/,namespace:"local"},()=>({contents:'export const supabase={rpc:async (name,args)=>{window.requests.push({name,args});return {data:window.fixture.find(x=>x.name===name)?.data}}}'}))}}],
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from "react-dom/client";
 import Owner from "./src/ops/digest/OwnerSupportDay";
 const {p_club:club,p_day:day}=window.fixture[0].args;
 createRoot(document.getElementById("app")).render(<Owner club={club} day={day}/>);
 `}});
const browser=await chromium.launch({headless:true});
try{
for(const reads of captures)for(const [width,height] of [[390,844],[820,1180],[1440,900]]){
const p=await browser.newPage({viewport:{width,height}});p.setDefaultTimeout(5000);
await p.route("**/*",r=>r.abort());
await p.setContent('<style>'+css+'</style><main style="padding:12px;max-width:960px;background:#111827;color:white" id="app"></main>');
await p.evaluate(rows=>{window.requests=[];window.fixture=rows},reads);
await p.addScriptTag({content:result.outputFiles[0].text});
await p.getByRole("button",{name:"Xem báo cáo CSKH"}).click();
await p.getByText(/1 lượt qua bot/).first().click();
if(mixed){
 const days=p.getByRole("region",{name:"Lương đứng bàn qua các ngày"});
 await days.getByRole("button",{name:"Đối chiếu lương đứng bàn qua các ngày"}).click();
 if(delayed){
   await days.getByText("Lương đứng bàn và phiếu bán thời gian · 71.000 ₫").waitFor();
   const receipt=delayed.receipts[0];
   assert.equal(await days.locator("details").count(),2);
   const work=days.locator("details").first(),pay=days.locator("details").last();
   await work.locator("summary").click();
   await pay.locator("summary").click();
   assert.ok(!(await work.innerText()).includes(receipt.id));
   assert.ok((await pay.locator("summary").innerText()).includes(cross.report.day+" · Bản 1"));
   const body=await pay.innerText();
   for(const key of [receipt.id,...receipt.sessions,...receipt.assignments,"71.000 ₫","06:30:00"])assert.equal(body.split(key).length,2);
   assert.ok(!(await days.innerText()).includes("70.000 ₫"));
   assert.deepEqual(await p.evaluate(()=>window.requests),reads.map(({name,args})=>({name,args})));
   assert.ok(await days.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1));
   console.log("PASS",width,"previous shift, only 71000 on payment day at 06:30, exact IDs, cutoff excluded");
   await p.close();
   continue;
 }
 await days.getByText("Lương đứng bàn và phiếu bán thời gian · 161.000 ₫").waitFor();
 assert.equal(await days.locator("details").count(),2);
 for(const detail of await days.locator("summary").all())await detail.click();
 const body=await days.innerText(),receipt=mixed.receipts[0];
 for(const key of [receipt.id,...receipt.sessions,...receipt.assignments])assert.equal(body.split(key).length,2);
 assert.equal(body.split("71.000 ₫").length,2);
 const report=reads[0].data;
 const paid=Date.parse(receipt.at);
 const overnight=paid-Date.parse(report.start)===30*60000;
 assert.equal(receipt.day,report.day);
 assert.equal(receipt.revision,reads[1].args.p_revision);
 const paidDay=days.locator("details").filter({hasText:receipt.id});
 assert.equal(await paidDay.count(),1);
 assert.ok((await paidDay.locator("summary").innerText()).includes(receipt.day+" · Bản "+receipt.revision));
 const time=paidDay.locator("time");
 assert.equal(Date.parse(await time.getAttribute("datetime")),paid);
 assert.ok((await time.innerText()).includes(overnight?"06:30:00":"15:00:00"));
 assert.equal(new Intl.DateTimeFormat("en-GB",{timeZone:report.timezone,hour:"2-digit",minute:"2-digit"}).format(paid),
   overnight?"06:30":"15:00");
 console.log("PASS",width,report.timezone,overnight?"06:30":"15:00","one payment under the matching club day and revision");
 for(const key of ["30 phút · 30.000 ₫","60 phút · 60.000 ₫",...mixed.base.days.map(d=>d.day)])assert.ok(body.includes(key));
 assert.equal(body.includes("90.001 ₫"),false);
 assert.deepEqual(await p.evaluate(()=>window.requests),reads.map(({name,args})=>({name,args})));
 assert.ok(await days.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1));
 console.log("PASS",width,"two daily wages, single receipt and two PT sessions, 161000, no overflow");
 await p.close();
 continue;
}
await p.getByText("Xem sổ chi theo giải trong ngày").click();

await p.getByText("Đối chiếu lương cơ bản của giải").click();
const panel=p.getByRole("region",{name:"Chi phí lương của giải"});
await panel.getByText("Xem chi phí lương của giải").click();
const unpaid=reads[1].data.rows.length;
if(!unpaid){
 await panel.getByText("Chưa đủ căn cứ cộng chi phí.").waitFor();
 assert.equal(await panel.getByText(/Chi phí đã đối chiếu/).count(),0);
}else{
 await panel.getByText("Chi phí đã đối chiếu · 60.000 ₫").waitFor();
 await panel.getByText("Loại khỏi phép tính · 1 phiếu chưa trả").waitFor();
}
await panel.getByText("Lương cơ bản đứng bàn · 60.000 ₫").waitFor();
if(cross){
 const days=p.getByRole("region",{name:"Lương đứng bàn qua các ngày"});
 await days.getByRole("button",{name:"Đối chiếu lương đứng bàn qua các ngày"}).click();
 await days.getByText("Lương cơ bản đứng bàn đến hết ngày · 90.000 ₫").waitFor();
 assert.equal(await days.locator("details").count(),2);
 for(const [index,day] of cross.days.entries()){
   const detail=days.locator("details").nth(index);
   await detail.locator("summary").click();
   const body=await detail.innerText();
   const item=day.items[0];
   for(const value of [day.day,"Bản "+day.revision,item.assignment,item.session,item.payroll,item.period,
     index?"60 phút · 60.000 ₫":"30 phút · 30.000 ₫"])assert.ok(body.includes(value),"cross-day source "+index);
 }
 assert.ok(await days.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 assert.ok(!(await days.innerText()).includes("90.001 ₫"));
 console.log("PASS",width,"90000 verified over two days, both revision, payroll, assignment and session references");
}
assert.deepEqual(await p.evaluate(()=>window.requests),reads.map(({name,args})=>({name,args})));
assert.equal(await panel.getByRole("button").count(),1);
assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1));
const wage=reads[2].data.rows[0], assignment=wage.items[0];
const source=await p.getByRole("region",{name:"Lương cơ bản theo giải"}).innerText();
for(const id of [wage.payroll,assignment.assignment,assignment.session,...reads[1].data.rows.map(row=>row.id)]){
 assert.ok(source.includes(id),"missing wage or expense source");
}
assert.equal(await p.getByRole("button",{name:"Xác nhận và lưu"}).count(),0);
console.log("PASS",width,unpaid?"60000 assigned, idle and unpaid excluded":"empty journal, no subtotal","exact payroll, assignment, session and receipt IDs, exact RPC payloads, no overflow");await p.close()
}
}finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,360));process.exitCode=1})
