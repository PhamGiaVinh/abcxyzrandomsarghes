import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);

// The component talks to the same disposable PostgREST reader as T279/T287.
// Delay only the response after the server has already verified the old seat.
export async function checkMealMove({club, order, location, move}) {
  const {chromium} = require("playwright");
  const {build} = require("esbuild");
  const out = mkdtempSync(join(tmpdir(), "vp-meal-move-"));
  console.log(out);
  const app = await build({
    stdin:{resolveDir:process.cwd(), loader:"tsx", contents:`
      import {createRoot} from "react-dom/client";
      import {ServiceLocation} from "./src/components/fnb/ServiceLocation";
      createRoot(document.getElementById("app")).render(
        <ServiceLocation club="${club}" order="${order}" status="paid" />
      );
    `},
    bundle:true, write:false, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"local",setup(b){
      b.onResolve({filter:/^@\/integrations\/supabase\/client$/},()=>({path:"rpc",namespace:"local"}));
      b.onLoad({filter:/.*/,namespace:"local"},()=>({contents:`
        export const supabase={rpc:async(name,args)=>{
          const data=await window.readLocation(name,args);
          if(window.hold) await new Promise(resolve=>{window.release=resolve});
          return {data};
        }};
      `}));
    }}],
  });
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    const calls=[];
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>route.abort());
    await page.exposeFunction("readLocation",async(name,args)=>{
      assert.equal(name,"assistant_fnb_service_location");
      assert.deepEqual(args,{p_club:club,p_order:order});
      const data=await location();
      calls.push(data.destination);
      return data;
    });
    await page.setContent('<main id="app"></main>');
    await page.addStyleTag({path:process.env.VINPOKER_TEST_MEAL_CSS});
    await page.addScriptTag({content:app.outputFiles[0].text});
    const button=page.getByRole("button",{name:"Kiểm tra vị trí"});
    const status=page.getByRole("status");
    const sizes=[[390,844],[820,1180],[1440,900]];
    async function inspect(moved){
      for(const [width,height] of sizes){
        await page.setViewportSize({width,height});
        await button.click();
        await status.filter({hasText:moved?/Không giao theo ghế cũ/:/Bàn 7 · Ghế 4/}).waitFor({timeout:5000});
        const text=await page.locator("main").innerText();
        assert.ok(text.includes(order) && !/VND|₫/.test(text));
        if(moved) assert.doesNotMatch(text,/Bàn \d|Ghế \d/);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.screenshot({path:join(out,(moved?"review-":"current-")+width+".png")});
      }
    }
    await inspect(false);
    await page.evaluate(()=>{window.hold=true});
    await button.click();
    await page.waitForFunction(()=>!!window.release);
    move();
    await status.filter({hasText:/Kiểm tra ghế trước/}).waitFor({timeout:20000});
    await page.evaluate(()=>{window.hold=false});
    await inspect(true);
    await page.evaluate(async()=>{
      window.release();
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    assert.match(await status.innerText(),/Không giao theo ghế cũ/);
    assert.deepEqual(calls,["current","current","current","current","review","review","review"]);
    assert.deepEqual(errors,[]);
    console.log("PASS T287 late paid seat 4 response discarded after move to seat 6 and retry, 390 820 1440");
  } finally {
    await browser.close();
  }
}
