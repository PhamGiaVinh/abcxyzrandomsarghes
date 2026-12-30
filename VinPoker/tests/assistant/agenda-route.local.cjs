// Local rendering only. No network, credentials, external OCR or actual publish.
const assert=require("node:assert/strict");
const {mkdtempSync,readFileSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {resolve,join}=require("node:path");
const {chromium}=require("@playwright/test");
const {build}=require("esbuild");
const postcss=require("postcss");
const tailwind=require("tailwindcss");
const club="92000000-0000-4000-8000-000000000001";
const other="92000000-0000-4000-8000-000000000002";
const staff="91000000-0000-4000-8000-000000000001";
const owner="91000000-0000-4000-8000-000000000002";
const source={name:"Weekend Deepstack TEST",start_time:"2032-03-30T13:00:00.000Z",buy_in:1500000,
  starting_stack:20000,game_type:"nlh",venue:"Sảnh B"};
const out=mkdtempSync(join(tmpdir(),"vp-agenda-route-"));
console.log(out);
async function run(){
  const {css}=await postcss([tailwind("tailwind.config.ts")]).process(readFileSync("src/index.css","utf8"),{from:"src/index.css"});
  const bundle=await build({
    stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
      import {createRoot} from "react-dom/client";
      import "@/i18n";
      import {BulkScheduleDialog} from "@/components/floor/BulkScheduleDialog";
      createRoot(document.getElementById("root")).render(<BulkScheduleDialog defaultClubId={window.fixture.club}
        clubs={[]} multiClub={false} onCreated={()=>window.refreshed=true}/>);`},
    bundle:true,write:false,jsx:"automatic",alias:{"@":resolve("src")},
    define:{"import.meta.env.VITE_ASSISTANT_AGENDA_CLUBS":JSON.stringify(club),"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"synthetic-input",setup(b){
      b.onResolve({filter:/^@\/(hooks\/useAuth|integrations\/supabase\/client)$/},args=>({path:args.path,namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`
        export function useAuth(){return {user:{id:window.fixture.viewer}};}
        export const supabase={functions:{invoke:async()=>({data:{tournaments:[window.fixture.source]}})},rpc:window.fixtureRpc};`}));
    }}],
  });
  const browser=await chromium.launch({headless:true});
  const errors=[];
  let stored=null;
  const calls=[];
  try{
    async function open(viewer,scope,width){
      const page=await browser.newPage({locale:"vi-VN",timezoneId:"Asia/Ho_Chi_Minh",viewport:{width,height:860}});
      page.setDefaultTimeout(5000);
      page.on("pageerror",e=>errors.push(e.name));
      page.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,110));});
      await page.route("**/*",route=>route.request().url()==="http://127.0.0.1:56485/" ?
        route.fulfill({contentType:"text/html",body:'<!doctype html><html class="dark"><body><div id="root"></div></body></html>'}):route.abort());
      await page.route(/^http:\/\/127\.0\.0\.1:56485\/fonts\/[a-z0-9-]+\.woff2$/,route=>
        route.fulfill({path:resolve("public"+new URL(route.request().url()).pathname),contentType:"font/woff2"}));
      await page.exposeFunction("fixtureRpc",(name,args)=>{
        calls.push(name);
        assert.equal(args.p_club,club);
        if(name==="assistant_tour_agenda")return {data:{club_id:club,viewer,owner:viewer===owner,
          revision:0,zone:"Asia/Ho_Chi_Minh",...stored}};
        if(name==="assistant_propose_agenda"){
          assert.equal(viewer,staff);
          assert.equal(args.p_expected,0);
          assert.equal(args.p_rows[0].buy_in,1500000);
          stored={club_id:club,id:args.p_id,actor:staff,revision:1,source:"parse-tournament-schedule",audience:"club_calendar",
            rows:args.p_rows,expires_at:args.p_expires,expired:false,decision:null,reviewer:null,receipt:null};
        }else{
          assert.equal(viewer,owner);
          assert.equal(name,"assistant_decide_agenda");
          assert.equal(args.p_id,stored.id);
          assert.equal(args.p_revision,1);
          if(args.p_action==="approve")stored={...stored,decision:"approve",reviewer:owner};
          else{
            assert.equal(args.p_action,"publish");
            assert.equal(stored.decision,"approve");
            stored.receipt={ok:true,count:1,request_id:stored.id,actor_id:owner,
              tournaments:[{ok:true,club_id:club,tournament_id:"93000000-0000-4000-8000-000000000001"}]};
          }
        }
        return {data:stored};
      });
      await page.goto("http://127.0.0.1:56485/");
      await page.evaluate(f=>{window.fixture=f;},{viewer,club:scope,source});
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      await page.getByRole("button",{name:"Tạo từ ảnh lịch"}).press("Enter");
      await page.getByRole("dialog").waitFor();
      return page;
    }
    const snap=async (page,file)=>{
      const dialog=page.getByRole("dialog");
      await dialog.evaluate(el=>el.getAnimations().forEach(a=>a.finish()));
      const size=await dialog.evaluate(el=>[el.scrollWidth,el.clientWidth]);
      assert.ok(size[0]<=size[1]+1,file+" overflow "+size);
      await page.screenshot({path:join(out,file+".png")});
    };
    const upload=async page=>{
      await page.locator("input[type=file]").setInputFiles({name:"sample.png",mimeType:"image/png",
        buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")});
      await page.getByRole("button",{name:"Phân tích bằng AI"}).click();
      await page.locator('input[placeholder="Tên giải"]').waitFor();
    };
    const native=await open(staff,other,820);
    await upload(native);
    await native.getByRole("button",{name:"Tạo 1 giải"}).waitFor();
    assert.equal(calls.length,0);
    await native.close();
    const editor=await open(staff,club,390);
    await upload(editor);
    assert.equal(await editor.getByRole("button",{name:"Tạo 1 giải"}).count(),0);
    await editor.getByLabel(/Hạn duyệt theo giờ máy/).fill("2032-03-29T10:30");
    await editor.getByRole("button",{name:/Gửi duyệt/}).press("Enter");
    await editor.getByText(/đang chờ duyệt/).waitFor();
    assert.equal(await editor.getByRole("button",{name:/Duyệt bản/}).count(),0);
    await editor.close();
    const manager=await open(owner,club,390);
    await manager.getByText(source.name).waitFor();
    assert.equal(await manager.locator("input[type=file]").count(),0);
    for(const width of [320,390,768,820,1024,1440]){
      await manager.setViewportSize({width,height:860});
      await snap(manager,"review-"+width);
    }
    await manager.getByRole("button",{name:/Duyệt bản/}).press("Enter");
    const publish=manager.getByRole("button",{name:/Công bố bản/});
    await publish.waitFor();
    manager.once("dialog",d=>d.dismiss());
    await publish.click();
    assert.equal(stored.receipt,null);
    manager.once("dialog",d=>d.accept());
    await publish.click();
    await manager.getByText(/Đã công bố/).waitFor();
    assert.equal(await manager.evaluate(()=>window.refreshed),true);
    await snap(manager,"receipt");
    assert.equal(calls.filter(n=>n==="assistant_decide_agenda").length,2);
    assert.deepEqual(errors,[]);
    console.log("PASS simulated agenda UI | off, draft, owner, keyboard, cancel then publish, receipt | 320 390 768 820 1024 1440");
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
