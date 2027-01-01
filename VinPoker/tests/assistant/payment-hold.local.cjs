const { chromium } = require("playwright");
const { build } = require("esbuild");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const root = process.cwd();

(async () => {
  const result = await build({
    stdin: { resolveDir: root, loader: "tsx", contents: `
      import {createRoot} from "react-dom/client";
      import i18n from "i18next";
      import {initReactI18next} from "react-i18next";
      import vi from "./src/i18n/locales/vi.json";
      import {TournamentRegisterModal} from "./src/components/TournamentRegisterModal";
      i18n.use(initReactI18next).init({lng:"vi",resources:{vi:{translation:vi}}}).then(()=>{
        createRoot(document.getElementById("root")).render(
          <TournamentRegisterModal open tournamentId="tour" tournamentName="TEST" onClose={()=>{}}/>
        );
      });
    `},
    write: false, bundle: true, minify: true, jsx: "automatic",
    alias: {"@":path.join(root,"src")},
    define: {"process.env.NODE_ENV":'"production"', "import.meta.env":"{}"},
    plugins: [{name:"isolated",setup(b){
      b.onResolve({filter:/^@\/(integrations\/supabase\/client|hooks\/useAuth)$/},()=>({path:"fixture",namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`
        export const useAuth=()=>({user:{id:"player"}});
        const order={registration_id:"reg",reference_code:"VINREGWAIT0001",status:"pending",
          bank_name:"TEST BANK",account_holder:"TEST CLUB",account_number:"123456",
          total_pay:100000,breakdown:{buy_in:100000},already_registered:true,qr_code_url:"/full.png"};
        let count=0;
        export const supabase={functions:{invoke:async(name)=>{
          if(name==="tournament-register")return {data:order};
          if(name!=="get-buyin-receipt")throw Error("unexpected function");
          if(count++===0) await new Promise(resolve=>window.release=resolve);
          if(count===2)return {error:{message:"fixture offline"}};
          return {data:{receipt:{...order,receipt_code:null,qr_value:null,
            club:{name:null,address:null,logo_url:null},player_name:null,tournament_name:"TEST",
            table_number:null,seat_number:null,starting_stack:null,completed_at:null,completed_at_source:null,
            payment_state:"partial",remaining_amount:60000,received_amount:40000,payment_review:count>3}}};
        }}};
      `}));
    }}],
  });
  const config = require("tailwindcss/loadConfig")(path.join(root,"tailwind.config.ts"));
  config.content=["src/components/TournamentRegisterModal.tsx","src/components/ui/{dialog,button}.tsx"];
  const css=await require("postcss")([require("tailwindcss")(config)]).process(fs.readFileSync("src/index.css","utf8"),{from:"src/index.css"});
  const browser=await chromium.launch({headless:true});
  try {
    for (const width of [390,820,1440]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(4500);
      await page.clock.install();
      await page.route("**/*",r=>r.request().isNavigationRequest()?r.fulfill({contentType:"text/html",body:'<div id="root"></div>'}):r.abort());
      await page.goto("http://localhost/");
      await page.addStyleTag({content:css.css});
      await page.addScriptTag({content:result.outputFiles[0].text});
      const hold=page.getByText(/Không chuyển thêm tiền/);
      const bank=page.getByText("TEST BANK");
      await hold.waitFor();
      assert.equal(await bank.count(),0);
      await page.waitForFunction(()=>!!window.release);
      await page.evaluate(()=>window.release());
      await bank.waitFor();
      assert.equal(await page.locator('img[alt="QR"]').count(),0);
      await page.clock.fastForward(11000);
      await hold.waitFor();
      assert.equal(await bank.count(),0);
      await page.clock.fastForward(11000);
      await bank.waitFor();
      await page.clock.fastForward(11000);
      await hold.waitFor();
      assert.equal(await bank.count(),0);
      assert.equal(await page.getByRole("dialog").evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      console.log("PASS receipt pending, partial, offline, recovered and review",width);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
