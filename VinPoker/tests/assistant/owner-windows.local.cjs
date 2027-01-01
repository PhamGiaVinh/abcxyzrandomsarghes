const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { build } = require("esbuild");

// Input is the synthetic owner-windows.json produced by run-local.mjs --owner.
async function run(file) {
  const ops = process.argv.includes("--ops");
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(rows.map(row => row.n), [391,399,407,415,423]);
  const output = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import {createRoot} from "react-dom/client";
      import Dashboard from "@/ops/digest/${ops ? "OpsSupportDay" : "OwnerSupportDay"}";
      const root = createRoot(document.getElementById("root"));
      let version = 0;
      window.show = row => {
        window.row = row;
        root.render(<Dashboard key={++version} club="92000000-0000-4000-8000-000000000001" day={row.day}/>);
      };
    ` },
    bundle:true, write:false, minify:true, jsx:"automatic", alias:{"@":path.resolve("src")},
    define:{"import.meta.env":"{}", "process.env.NODE_ENV":'"production"'},
    plugins:[{name:"local",setup(b){
      b.onResolve({filter:/^@\/(integrations\/supabase\/(opsClient|client)|ops\/auth\/OpsAuthProvider)$/},()=>({path:"fixture",namespace:"mock"}));
      b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
        export const supabase={rpc:async(name,p)=>{
          if(name!=="assistant_owner_support" || p.p_day!==window.row.day ||
            p.p_club!=="92000000-0000-4000-8000-000000000001") throw Error("scope");
          return {data:window.row};
        }};
        export const opsClient=supabase, useOpsAuth=()=>({user:{id:"owner"},loading:false,verificationRevision:1});
      `}));
    }}],
  });
  const browser = await chromium.launch();
  try {
    const width = Number(process.env.VP_OWNER_WIDTH || 390);
    const page = await browser.newPage({viewport:{width,height:844},timezoneId:"UTC"});
    page.setDefaultTimeout(3000);
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({content:output.outputFiles[0].text});
    const read = async row => {
      await page.evaluate(async r => {
        window.show(r);
        await new Promise(done => requestAnimationFrame(()=>requestAnimationFrame(done)));
      }, row);
      await page.getByText("Xem báo cáo CSKH",{exact:true}).click();
      await page.getByText(ops ? "Trả lời từ kho tri thức" : "Tin trả lời từ kho tri thức",{exact:ops}).waitFor();
    };
    const refs = async (label, ids) => {
      const block=page.locator("summary").filter({hasText:label}).locator("..");
      await block.locator("summary").first().click();
      assert.deepEqual(await block.locator("li").allTextContents(),ids);
    };
    for(const {n,original,following,reread} of rows) {
      const pass = (offset, description) => console.log("PASS T"+(n+offset),original.timezone,original.day,description);
      await read(original);
      const body = await page.locator("body").textContent();
      assert(body.includes(original.timezone+" · Bản 1") && body.includes(original.day));
      pass(0,"club day and zone");
      await refs(ops ? "Tài khoản Telegram tương tác" : "Tài khoản Telegram tương tác với bot",["991:1","991:3"]);
      pass(1,"distinct peers");
      await refs(ops ? "Trả lời từ kho tri thức" : "Tin trả lời từ kho tri thức",["991:1","991:2"]);
      await refs("Tin chưa xác nhận gửi thành công",["991:3"]);
      pass(2,"accepted vs unconfirmed");
      await page.locator("summary").filter({hasText:"2 câu trả lời · 0 đề nghị gặp nhân viên"}).click();
      await page.getByText(/2.500 ms \(2 tin\)/).waitFor();
      assert(body.includes("2.500 ms (2 tin)") && body.includes("Đã giải quyết · 1 / Chưa giải quyết · 0"));
      pass(3,"language response latency");
      assert(body.includes("Xác nhận đã giải quyết · 1/3") && body.includes("Đã chấm sao · 2/3"));
      pass(4,"sent cohort");
      assert(body.includes("CSAT 3,5/5 · 2 lượt chấm"));
      pass(5,"rating cohort");
      await read(following);
      await refs(ops ? "Tài khoản Telegram tương tác" : "Tài khoản Telegram tương tác với bot",["991:4"]);
      await page.getByText("CSAT 1/5 · 1 lượt chấm").waitFor();
      pass(6,"next day");
      assert.deepEqual(reread,original);
      await read(reread);
      assert.equal(await page.locator("body").textContent(),body);
      pass(7,"unchanged after late vote");
    }
  } finally { await browser.close(); }
}
run(process.argv[2]).catch(e=>{console.error(e.message.slice(0,400),e.stack.split("\n").slice(-3));process.exitCode=1;});
