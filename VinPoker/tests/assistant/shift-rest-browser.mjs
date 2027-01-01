import { createRequire } from "node:module";
import { join } from "node:path";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const root = process.cwd();
const out = mkdtempSync(join(tmpdir(), "vp-next-shift-"));
console.log(out);
const config = require("tailwindcss/loadConfig")(join(root,"tailwind.config.ts"));
config.content = ["src/components/cashier/shift-planner*/**/*.tsx","src/components/ui/*.tsx"];
const css = await require("postcss")([require("tailwindcss")(config)])
  .process(readFileSync(join(root,"src/index.css"),"utf8"),{from:"src/index.css"});
const app = await require("esbuild").build({
  stdin:{resolveDir:root,loader:"tsx",contents:`
    import { createRoot } from "react-dom/client";
    import Planner from "./src/components/cashier/shift-planner-v2/ShiftPlannerV2Tab";
    createRoot(document.getElementById("root")).render(
      <Planner clubIds={["test"]} clubs={[{id:"test",name:"TEST"}]} autofillEnabled />);
  `},
  bundle:true,write:false,minify:true,jsx:"automatic",alias:{"@":join(root,"src")},
  nodePaths:process.env.NODE_PATH?[process.env.NODE_PATH]:[],
  define:{"process.env.NODE_ENV":'"production"',"import.meta.env":"{}"},
  plugins:[{name:"fixture",setup(build){
    build.onResolve({filter:/integrations\/supabase\/client$/},()=>({path:"offline",namespace:"fixture"}));
    build.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export const supabase = {};"}));
    build.onLoad({filter:/shiftPlanner[\\/]mockData\.ts$/},()=>({loader:"ts",contents:`
      import {buildLiveScenario} from "./liveAdapter";
      export function buildMockScenario(workDate) {
        const next=new Date(Date.parse(workDate)+86400000).toISOString().slice(0,10);
        return buildLiveScenario({clubId:"test",workDate,tzOffsetMinutes:420,skillRows:[],availabilityRows:[],
          dealerRows:[{id:"d",club_id:"test",tier:"B",full_name:"Dealer TEST",status:"active",skills:[]}],
          templateRows:[{id:"t",club_id:"test",label:"TEST 21–03",need_count:1,default_hours:6,required_skills:[],needs_lead:false,
            scheduled_start_at:workDate+"T21:00:00+07:00",scheduled_end_at:next+"T03:00:00+07:00"}],
          weekAssignmentRows:[{dealerId:"d",scheduledStartAt:next+"T"+window.nextStart+":00+07:00",scheduledEndAt:next+"T20:00:00+07:00"}],
        });
      }`}));
  }}],
});
const browser=await require("playwright").chromium.launch({headless:true});
try {
  for(const [width,height] of [[390,844],[820,1180],[1440,960]]) {
    const page=await browser.newPage({viewport:{width,height}});
    page.setDefaultTimeout(5000);
    await page.route("**/*",route=>route.abort());
    page.on("pageerror",err=>console.log(err.message.slice(0,150)));
    for (const start of ["12:59","13:00"]) {
      await page.setContent('<div id="root" class="p-3"></div>');
      await page.addStyleTag({content:css.css});
      await page.evaluate(time=>{window.nextStart=time;},start);
      await page.addScriptTag({content:app.outputFiles[0].text});
      await page.getByText("Tự động xếp",{exact:true}).click();
      assert.equal(await page.getByText(/không còn cảnh báo/).count(),0);
      const card=page.getByText(start==="12:59"?/đủ thời gian nghỉ giữa các ca/:/Dealer TEST xếp TEST 21–03 với điểm thấp/);
      await card.waitFor();
      assert.equal(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth),true);
      await card.locator(start==="12:59"?"..":"xpath=../..").screenshot({path:join(out,"review-"+width+"-"+start.replace(":","")+".png")});
      if(start==="12:59"){
        await page.getByRole("button",{name:/Thêm vào khung này/}).click();
        const dialog=page.getByRole("dialog");
        await dialog.getByRole("button",{name:/Tất cả/}).click();
        await dialog.getByRole("button",{name:/Dealer TEST/}).click();
        await dialog.getByRole("button",{name:/Vẫn gán/}).click();
        await page.keyboard.press("Escape");
        await dialog.waitFor({state:"detached"});
        const rest=page.getByText(/Dealer TEST chưa đủ thời gian nghỉ/);
        await rest.waitFor();
        assert.equal(await page.getByText(/Thiếu 1 dealer lúc/).count(),0);
        await page.getByText("Đã đủ người · 1 cảnh báo cần xem",{exact:true}).waitFor();
        await rest.locator("xpath=../..").screenshot({path:join(out,"kept-"+width+".png")});
      } else {
        await page.getByRole("button",{name:"Xoá Dealer TEST"}).click();
        await page.getByText("Thiếu 1 dealer · khung TEST 21–03",{exact:true}).waitFor();
        assert.equal(await card.count(),0);
        await page.getByText(/Thiếu 1 dealer lúc 00:00/).waitFor();
      }
      console.log("PASS",width,start);
    }
    await page.close();
  }
} finally {await browser.close();}
