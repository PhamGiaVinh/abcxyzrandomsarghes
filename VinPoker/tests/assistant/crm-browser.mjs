import {join} from "node:path";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright");
const {build}=require("esbuild");

export async function crmTest({root,sql,dir,asUser}){
  const club="92000000-0000-4000-8000-000000000001";
  const actor="91000000-0000-4000-8000-000000000003";
  const methods=["my_link","my_sharing","marketing_choice","case_followup","closed_transcripts","erase_transcript","unlink",
    "owner_support","sla_rule","sla_queue","sla_route","case_action"]
    .map(x=>"assistant_"+x);
  const value=q=>sql("SELECT "+q).trim();
  const binding=value("id FROM public.assistant_links WHERE chat=82");
  const previous=value("id FROM public.assistant_support_cases WHERE decision_key='422:2'");
  const ticket=value("id FROM public.assistant_support_cases WHERE decision_key='422:102'");
  const closure=()=>value("closed_at FROM public.assistant_support_cases WHERE decision_key='422:2' AND state='closed'");
  const stamp=closure();
  assert.ok(stamp);
  const allowed=rev=>value("public.assistant_marketing_allowed('"+club+"','"+binding+"',"+rev+")");
  const count=table=>Number(value("count(*) FROM public.assistant_"+table));
  const history=[],errors=[];
  async function request(method,args,viewer=actor){
    assert.ok(methods.includes(method));
    const response=await fetch("http://127.0.0.1:56484/rpc/"+method,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(6500),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+asUser(viewer)},
      body:JSON.stringify(args),
    });
    const data=response.status===204?null:await response.json();
    if(!response.ok)console.log("CRM response",method,response.status,data?.code);
    history.push({method,args,status:response.status,code:data?.code});
    return response.ok?{data}:{error:{code:data.code}};
  }
  function rpc(method,args){
    assert.equal(args.p_club,club);
    if(method!=="assistant_my_link")assert.equal(args.p_binding,binding);
    return request(method,args);
  }
  const config=require("tailwindcss/loadConfig")(join(root,"tailwind.config.ts"));
  config.content=["src/components/TelegramLink.tsx","src/components/CustomerSupport.tsx","src/components/ui/*.tsx"];
  const css=await require("postcss")([require("tailwindcss")(config)])
    .process(readFileSync(join(root,"src/index.css"),"utf8"),{from:"src/index.css"});
  const output=await build({
    stdin:{resolveDir:root,loader:"tsx",contents:`
      import {createRoot} from "react-dom/client";
      import TelegramLink from "@/components/TelegramLink";
      createRoot(document.getElementById("root")).render(<TelegramLink clubId="${club}"/>);
    `},
    bundle:true,write:false,jsx:"automatic",alias:{"@":join(root,"src")},
    define:{"import.meta.env.VITE_ASSISTANT_BOTS":JSON.stringify(JSON.stringify({[club]:"fixture_bot"})),
      "process.env.NODE_ENV":'"production"'},
    plugins:[{name:"crm-loopback",setup(b){
      b.onResolve({filter:/^@\/(integrations\/supabase\/client|hooks\/useAuth)$/},args=>({path:args.path,namespace:"fixture"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:`
        export const useAuth=()=>({user:{id:"${actor}"},loading:false});
        export const supabase={rpc:(method,args)=>window.fixtureRPC(method,args)};
      `}));
    }}],
  });
  const browser=await chromium.launch({headless:true});
  console.log("CRM evidence",dir);
  try{
    let lost=false;
    async function open(width){
      const page=await browser.newPage({viewport:{width,height:900},locale:"vi-VN",serviceWorkers:"block"});
      page.setDefaultTimeout(40000);
      await page.route("**/*",route=>route.abort());
      page.on("pageerror",e=>errors.push(e.name));
      await page.exposeFunction("fixtureRPC",async(method,args)=>{
        const result=await rpc(method,args).catch(e=>{console.log("CRM request failed",method,e.name);throw e;});
        if(method==="assistant_marketing_choice" && args.p_enabled===false && result.data?.revision===2 && !lost){
          lost=true;
          throw Error("TEST lost response");
        }
        return result;
      });
      await page.setContent('<main id="root"></main>');
      await page.addStyleTag({content:css.css});
      await page.addScriptTag({content:output.outputFiles[0].text});
      await page.getByText("Đã liên kết Telegram",{exact:true}).waitFor();
      return {
        click:name=>page.getByRole("button",{name,exact:true}).click(),
        see:text=>page.getByText(text,{exact:true}).waitFor(),
        capture:async name=>{
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await page.screenshot({fullPage:true,path:join(dir,name+"-"+width+".png")});
        }
      };
    }
    const main=await open(390),stale=await open(820);
    const check="Kiểm tra tin tiếp thị",off="Đã tắt tin tiếp thị",on="Đang nhận tin tiếp thị",opt="Đồng ý nhận tin tiếp thị";
    for(const tab of [main,stale]){
      await tab.click(check);await tab.see(off);
    }
    assert.equal(count("marketing_choices"),0);
    assert.equal(allowed(0),"f");
    const consent={p_club:club,p_binding:binding,p_enabled:true,p_expected:0};
    for(const [who,where] of [["91000000-0000-4000-8000-000000000002",club],[actor,"92000000-0000-4000-8000-000000000002"]]){
      const denied=await request("assistant_marketing_choice",{...consent,p_club:where},who);
      assert.equal(denied.error.code,"42501");
      assert.equal(history.at(-1).status,403);
    }
    assert.equal(count("marketing_choices"),0);
    console.log("PASS foreign actor and foreign club cannot opt in");
    console.log("PASS T431 support independent, both views default off");
    await main.click(opt);await main.see(on);
    assert.equal(allowed(1),"t");
    console.log("PASS T432 consent at revision one");
    const unknown="Chưa xác minh được lựa chọn. Hãy kiểm tra lại.";
    await main.click("Ngừng nhận tin tiếp thị");await main.see(unknown);
    assert.ok(lost);
    await main.click(check);await main.see(off);
    assert.equal(allowed(1),"f");
    assert.equal(history.filter(x=>x.args.p_enabled===false).length,1);
    console.log("PASS T433 lost withdrawal response reconciled without repeat");
    const rollbacks=()=>Number(value("xact_rollback FROM pg_stat_database WHERE datname=current_database()"));
    const before=rollbacks();
    await stale.click(opt);await stale.see(unknown);
    const delta=rollbacks()-before;
    console.log("CRM rollbacks",delta);
    assert.ok(delta>=0 && delta<5);
    assert.equal(history.at(-1).code,"PT409");
    assert.equal(history.at(-1).status,409);
    assert.equal(count("marketing_choices"),2);
    await stale.capture("stale");
    console.log("PASS T434 stale browser decision rejected");
    await stale.click(check);await stale.see(off);
    const competing=history.length;
    await Promise.all([main.click(opt),stale.click(opt)]);
    await Promise.all([Promise.race([main.see(on),main.see(unknown)]),Promise.race([stale.see(on),stale.see(unknown)])]);
    const decisions=history.slice(competing);
    assert.deepEqual(decisions.map(x=>x.status).sort(),[200,409]);
    for(const entry of decisions)assert.deepEqual(entry.args,{...consent,p_expected:2});
    assert.equal(count("marketing_choices"),3);
    assert.deepEqual([allowed(1),allowed(3)],["f","t"]);
    console.log("PASS simultaneous opt-in from two tabs stored once");
    console.log("PASS T435 only new revision eligible");
    const agent="91000000-0000-4000-8000-000000000002";
    const other="92000000-0000-4000-8000-000000000002";
    const link={p_club:club,p_binding:binding};
    const follow={...link,p_ticket:ticket,p_previous:previous};
    for(const [viewer,args] of [[agent,follow],[actor,{...follow,p_club:other}],[actor,{...follow,p_previous:ticket}]]){
      assert.deepEqual(await request("assistant_case_followup",args,viewer),{data:null});
      assert.equal(count("case_followups"),0);
    }
    assert.equal(closure(),stamp);
    console.log("PASS T437-T439 wrong customer, club and predecessor never linked");
    const wide=await open(1440);
    for(const tab of [main,wide]){
      await tab.click("Kiểm tra phiếu hỗ trợ");
      await tab.see("Phiếu #"+ticket.slice(0,8)+" · Chưa chia sẻ");
      await tab.click("Tìm phiếu đã đóng gần nhất");
      await tab.see("Xác nhận cùng vấn đề");
    }
    assert.equal(count("case_followups"),0);
    console.log("PASS T440 no automatic followup");
    for(const tab of [main,wide]){
      await tab.click("Xác nhận cùng vấn đề");
      await tab.see("Đã ghi nhận yêu cầu tiếp nối phiếu #"+previous.slice(0,8)+".");
    }
    assert.equal(count("case_followups"),1);
    assert.equal(closure(),stamp);
    assert.equal((await rpc("assistant_my_sharing",{p_binding:binding,p_club:club})).data.shared,false);
    await wide.capture("linked");
    console.log("PASS T441-T443 same confirmation in two tabs, no profile sharing, closure retained");
    const list="Quản lý nội dung phiếu đã đóng",remove="Xóa nội dung #"+previous.slice(0,8);
    const erase={...link,p_ticket:previous};
    const intact=()=>{
      assert.equal(count("transcript_erased"),0);
      assert.equal(value("count(*) FROM public.assistant_case_content WHERE (event_key,body) IN (('422:901','old'),('422:902','keep'))"),"2");
      assert.equal(value("count(*) FROM public.assistant_staff_content JOIN public.assistant_staff_outbox USING(request_id) WHERE case_id='"+previous+"' AND body='reply'"),"1");
    };
    assert.deepEqual(await rpc("assistant_erase_transcript",{...link,p_ticket:ticket}),{data:false});
    intact();
    for(const state of ["queued","sending"]){
      if(state==="sending")sql("UPDATE public.assistant_staff_outbox SET state='sending' WHERE case_id='"+previous+"' AND state='queued'");
      assert.equal(value("state FROM public.assistant_staff_outbox WHERE case_id='"+previous+"'"),state);
      await main.click(list);await main.see("Chưa có phiếu đủ điều kiện xóa.");
      assert.deepEqual(await rpc("assistant_erase_transcript",erase),{data:false});
      intact();
    }
    console.log("PASS T451-T453 active, queued and sending blocked without erasure");
    sql("UPDATE public.assistant_staff_outbox SET state='accepted',message_id=777,finished_at=now() WHERE case_id='"+previous+"' AND state='sending'");
    for(const [viewer,scope] of [[agent,link],[actor,{...link,p_club:other}],[actor,{...link,p_binding:ticket}]]){
      assert.deepEqual(await request("assistant_closed_transcripts",scope,viewer),{data:[]});
      assert.deepEqual(await request("assistant_erase_transcript",{...scope,p_ticket:previous},viewer),{data:false});
      intact();
    }
    console.log("PASS T454-T456 wrong customer, club and link keep both transcripts");
    for(const tab of [main,wide]){
      await tab.click(list);await tab.click(remove);
    }
    await main.click("Bỏ qua");
    assert.equal(count("transcript_erased"),0);
    await main.click(remove);
    for(const tab of [main,wide]){
      await tab.click("Xác nhận xóa nội dung");
      await tab.see("Đã xóa nội dung phiếu #"+previous.slice(0,8)+" khỏi VinPoker.");
    }
    await main.click(list);await main.see("Chưa có phiếu đủ điều kiện xóa.");
    assert.equal(value("count(*) FROM public.assistant_transcript_erased WHERE ticket='"+previous+"' AND inbound_count=1 AND outbound_count=1"),"1");
    assert.equal(value("count(*) FROM public.assistant_case_content WHERE event_key='422:902' AND body='keep'"),"1");
    assert.equal(value("count(*) FROM public.assistant_case_content WHERE event_key='422:901'"),"0");
    assert.equal(value("count(*) FROM public.assistant_staff_outbox WHERE case_id='"+previous+"' AND state='accepted' AND message_id=777"),"1");
    assert.equal(value("count(*) FROM public.assistant_staff_content JOIN public.assistant_staff_outbox USING(request_id) WHERE case_id='"+previous+"'"),"0");
    assert.equal(closure(),stamp);
    await main.capture("erased");
    console.log("PASS T457-T460 cancellation, duplicate confirmation, other content, audit and receipt retained");
    await main.click("Hủy liên kết");await main.click("Xác nhận hủy");await main.see("Liên kết Telegram");
    assert.equal(allowed(3),"f");
    const lookup=await rpc("assistant_case_followup",{p_club:club,p_binding:binding,p_ticket:ticket});
    assert.deepEqual(lookup,{data:null});
    assert.deepEqual(errors,[]);
    console.log("PASS T436 T444 unlink stopped eligibility and followup lookup");
    const owner="91000000-0000-4000-8000-000000000001";
    const read=async(method,args={})=>{
      const result=await request("assistant_"+method,{p_club:club,...args},owner);
      assert.ok(!result.error,method+" "+result.error?.code);
      return result.data;
    };
    // Synthetic test clock only. The owner snapshots use the real 06:00 cutoff.
    sql("UPDATE public.assistant_case_followups SET recorded_at='2026-12-04 06:00+07' WHERE ticket='"+ticket+"'");
    const prior=await read("owner_support",{p_day:"2026-12-03"});
    const current=await read("owner_support",{p_day:"2026-12-04"});
    assert.deepEqual(prior.followups,{});
    assert.deepEqual(current.followups,{[ticket]:previous});
    assert.equal(Date.parse(prior.endExclusive),Date.parse("2026-12-03T23:00Z"));
    assert.equal(Date.parse(current.start),Date.parse(prior.endExclusive));
    console.log("PASS T445 exact 06:00 followup attributed once to new owner day");
    const support={p_dept:"support",p_expected:0,p_days:[1,2,3,4,5],p_open:"22:00",p_close:"02:00",p_minutes:90,p_enabled:true};
    const pending=async()=>{
      const queue=await read("sla_queue");
      assert.equal(queue.club,club);
      const row=queue.pending.find(x=>x.id===ticket);
      assert.ok(row);
      return row;
    };
    const secondOwner="91000000-0000-4000-8000-000000000004";
    const otherQueue=await request("assistant_sla_queue",{p_club:other},secondOwner);
    assert.equal(otherQueue.data.club,other);
    assert.deepEqual(otherQueue.data.pending,[]);
    for(const [who,where] of [[agent,club],[owner,other],[secondOwner,club]]){
      const denied=await request("assistant_sla_rule",{...support,p_club:where},who);
      assert.equal(denied.error.code,"42501");
      assert.equal(history.at(-1).status,403);
    }
    assert.equal(count("sla_rules"),0);
    console.log("PASS cashier and different club excluded from SLA changes");
    assert.equal((await read("sla_rule",support)).revision,1);
    await read("sla_rule",{...support,p_dept:"cashier",p_days:[1,2,3,4,5,6,7],p_open:"00:00",p_close:"00:00",p_minutes:5});
    sql("UPDATE public.assistant_sla_rules SET effective_at='2026-12-01 00:00+07'");
    for(const [start,deadline] of [["04 22:00","04 23:30"],["05 02:00","07 23:30"],["05 01:59:59","07 23:29:59"]]){
      sql("UPDATE public.assistant_support_cases SET opened_at='2026-12-"+start+"+07' WHERE id='"+ticket+"'");
      const row=await pending();
      assert.equal(row.zone,"Asia/Ho_Chi_Minh");
      assert.equal(row.revision,1);
      assert.equal(Date.parse(row.due),Date.parse("2026-12-"+deadline+"+07:00"));
    }
    console.log("PASS T446-T448 support deadlines across weekend at opening, closing and final second");
    const startIndex=history.length;
    const changes=await Promise.all([45,60].map(p_minutes=>request("assistant_sla_rule",
      {...support,p_expected:1,p_enabled:false,p_minutes,p_club:club},owner)));
    assert.deepEqual(history.slice(startIndex).map(x=>x.status).sort(),[200,409]);
    const winner=changes.findIndex(x=>x.data?.revision===2);
    assert.ok(winner>=0);
    assert.equal(changes[1-winner].error.code,"PT409");
    const stored=()=>value("minutes FROM public.assistant_sla_rules WHERE dept='support' AND revision=2 AND enabled=false");
    assert.equal(stored(),String([45,60][winner]));
    console.log("PASS simultaneous SLA decisions store one matching revision");
    assert.equal((await pending()).revision,1);
    sql("UPDATE public.assistant_sla_rules SET effective_at='2026-12-02 00:00+07' WHERE dept='support' AND revision=2");
    const disabled=await pending();
    assert.deepEqual([disabled.revision,disabled.due,disabled.overdue],[2,null,null]);
    console.log("PASS T449 disabled rule leaves no deadline and does not change prior assignments");
    const assigned=()=>value("assigned_to FROM public.assistant_support_cases WHERE id='"+ticket+"' AND state='assigned'");
    assert.equal((await request("assistant_case_action",{p_club:club,p_case:ticket,p_action:"take"},agent)).error,undefined);
    assert.equal(assigned(),agent);
    const route={p_case:ticket,p_dept:"cashier"};
    assert.equal(await read("sla_route",route),true);
    assert.equal(await read("sla_route",route),true);
    const routed=await pending();
    assert.equal(routed.dept,"cashier");
    assert.equal(Date.parse(routed.due)-Date.parse(routed.opened_at),300000);
    assert.equal(assigned(),agent);
    assert.equal(count("sla_routes"),1);
    console.log("PASS T450 routing and replay retain responder, one route, five-minute cashier SLA");
    const conflict=await request("assistant_sla_rule",{...support,p_club:club,p_expected:1},owner);
    assert.equal(conflict.error.code,"PT409");
    assert.equal(history.at(-1).status,409);
    assert.equal(count("sla_rules"),3);
    assert.equal(stored(),String([45,60][winner]));
    assert.equal(assigned(),agent);
    console.log("PASS stale SLA decision rejected, winning revision and responder preserved");
  }finally{await browser.close();}
}
