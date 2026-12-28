const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const root = process.cwd();
const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "vp-inbox-"));
const mock = `
export const useAuth=()=>({user:{id:'test-agent'},loading:false,isAdmin:false,rolesLoading:false});
const clubs=[{id:"a",name:"CLB TEST A"},{id:"b",name:"CLB TEST B"}];
const ticket={id:"15482397-0000-4000-8000-000000000001",openedAt:"2026-12-28T08:15:00+07:00",locale:"vi",state:"waiting",mine:false,sources:[]};
let shared=true;
const messages=innerWidth===390?[]:[{direction:"customer",text:"Chào bạn, mình muốn kiểm tra lịch xe đón sân bay chiều nay.",state:"received",at:ticket.openedAt}];
const query={select(){return this},in(){return this},eq(){return this},order(){return this},limit(){return this},then(ok){ok({data:clubs,error:null})}};
export const supabase={from:()=>query,rpc:async(name,args)=>{
 const ok=data=>({data,error:null});
 if(name==="cashier_club_ids")return ok(["a","b"]);
 if(name==="assistant_customer"){
  if(!shared)return ok(null);
  shared=false;
  return ok({registrations:124,reentries:21,confirmed:103,cases:8,open:1});
 }
 if(name==="assistant_inbox")return ok(args.p_club==="b"||ticket.state==="closed"?[]:[{...ticket}]);
 if(name==="assistant_case_action"){
 ticket.mine=args.p_action==="take";ticket.state=ticket.mine?"assigned":args.p_action==="close"?"closed":"waiting";return ok(null)}
 if(name==="assistant_case_messages")return ok([...messages]);
 if(name==="assistant_staff_send"){
 messages.push({direction:"staff",text:args.p_text,state:"accepted",at:"2026-12-28T08:17:00+07:00"});
 return ok("accepted")}
 throw Error(name);
}};
`;
(async () => {
  console.log(out);
  const result = await esbuild.build({
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import Dashboard from './src/pages/CashierDashboard';
 createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={['/cashier?tab=support']}><Dashboard/></MemoryRouter>);
 `,
    },
    bundle: true,
    write: false,
    minify: true,
    jsx: "automatic",
    alias: { "@": path.join(root, "src") },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({
        VITE_ASSISTANT_INBOX: "true",
        MODE: "test",
      }),
    },
    plugins: [{
      name: "fixture",
      setup(build) {
        build.onResolve({
          filter: /^@\/(integrations\/supabase\/client|hooks\/useAuth)$/,
        }, () => ({ path: "mock", namespace: "local" }));
        build.onLoad(
          { filter: /.*/, namespace: "local" },
          () => ({ contents: mock, loader: "ts" }),
        );
      },
    }],
  });
  const config = require("tailwindcss/loadConfig")(
    path.join(root, "tailwind.config.ts"),
  );
  config.content = [
    "src/pages/CashierDashboard.tsx",
    "src/components/cashier/SupportInbox.tsx",
    "src/components/ui/{button,card,textarea}.tsx",
  ];
  const css = await require("postcss")([require("tailwindcss")(config)])
    .process(fs.readFileSync("src/index.css", "utf8"), {
      from: "src/index.css",
    });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 960]]) {
      const page = await browser.newPage({
        viewport: { width, height },
        timezoneId: "Asia/Bangkok",
      });
      page.setDefaultTimeout(4000);
      page.on("pageerror", (e) => console.log(e.message.slice(0, 160)));
      await page.route(
        "**/*",
        (route) =>
          route.request().isNavigationRequest()
            ? route.fulfill({
              contentType: "text/html",
              body: '<div id="root"></div>',
            })
            : route.abort(),
      );
      await page.goto("http://localhost/");
      await page.addStyleTag({ content: css.css });
      await page.addScriptTag({ content: result.outputFiles[0].text });
      await page.getByText("#15482397", { exact: true }).click();
      await page.getByRole("button", { name: "Nhận phiếu" }).click();
      const greeting = page.getByRole("button", { name: /Soạn lời chào/ });
      await page.getByRole("textbox").waitFor();
      if (width === 390) {
        await greeting.click();
        if (!(await page.getByRole("textbox").inputValue()).startsWith("Xin chào")) throw Error("draft");
        await page.screenshot({path:path.join(out, "390-greeting.png"),fullPage:true});
      } else if (await greeting.count()) throw Error("unexpected greeting");
      const view = page.getByRole("button", { name: "Xem hồ sơ hỗ trợ" });
      await view.click();
      const total = page.getByText("124", { exact: true });
      await total.waitFor();
      if (
        await page.evaluate(() =>
          document.documentElement.scrollWidth > innerWidth
        )
      ) throw Error("customer overflow");
      await page.screenshot({
        path: path.join(out, width + "-customer.png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Ẩn hồ sơ" }).click();
      await view.click();
      await page.getByText(/Không thể xem hồ sơ/).waitFor();
      if (await total.count()) throw Error("stale summary");
      await page.getByRole("textbox").fill(
        "Mình sẽ kiểm tra với lễ tân. Bạn dự kiến đến lúc mấy giờ?",
      );
      await page.getByRole("button", { name: "Gửi", exact: true }).click();
      await page.getByText(/Mình sẽ kiểm tra với/).waitFor();
      if (
        await page.evaluate(() =>
          document.documentElement.scrollWidth > innerWidth
        )
      ) throw Error("overflow " + width);
      await page.screenshot({
        path: path.join(out, width + ".png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Đóng phiếu" }).click();
      await page.getByRole("button", { name: "Xác nhận", exact: true }).click();
      await page.getByText("Không có phiếu đang mở.").waitFor();
      console.log("PASS", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 450));
  process.exitCode = 1;
});
