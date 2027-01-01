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
  const methods=["my_link","my_sharing","marketing_choice","case_followup","closed_transcripts","erase_transcript","unlink"]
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
    const data=await response.json();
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
  }finally{await browser.close();}
}
