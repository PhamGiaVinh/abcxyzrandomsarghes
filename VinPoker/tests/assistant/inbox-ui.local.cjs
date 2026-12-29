const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const root = process.cwd();
const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "vp-inbox-"));
const mock = `
export const useAuth=()=>({user:{id:'test-agent'},loading:false,isAdmin:false,rolesLoading:false});
const clubs=[{id:"a",name:"CLB TEST A"},{id:"b",name:"CLB TEST B"}];
const ticket={id:"15482397-0000-4000-8000-000000000001",openedAt:"2026-12-28T08:15:00+07:00",locale:"vi",state:"waiting",mine:false,actionRevision:"0",sources:[],category:null,categoryRevision:"12:0"};
let shared=true,activity=false,receipt;
const offline={status:0,error:{message:"offline"}};
const messages=innerWidth===390?[]:[{direction:"customer",text:"Chào bạn, mình muốn kiểm tra lịch xe đón sân bay chiều nay.",state:"received",at:ticket.openedAt}];
const query={select(){return this},in(){return this},eq(){return this},order(){return this},limit(){return this},then(ok){ok({data:clubs,error:null})}};
export const supabase={from:()=>query,rpc:async(name,args)=>{
 const ok=data=>({data,error:null});
 if(window.offlineInbox && name==="assistant_inbox")return offline;
 if(name==="assistant_my_staff_food")return ok([{order:"55555555-1111-4111-8111-000000000001",created:"2026-12-28T09:00:00Z",linked:!!args.p_order}]);
 if(name==="assistant_my_sharing")return ok({ticket:ticket.id,shared:activity,activity,revision:activity?"2":"1"});
 if(name==="assistant_share_activity"&&args.p_ticket===ticket.id&&args.p_expected==="1"){activity=true;return ok(true)}
 if(name==="assistant_share_customer"&&args.p_share===false){activity=false;return ok(true)}
 if(name==="cashier_club_ids")return ok(["a","b"]);
 if(name==="assistant_customer"){
  if(!shared)return ok(null);
  shared=false;
  return ok({activity:{language:"vi",firstDay:"2026-10-01",attendanceDays:32,roomNights:7,meals:39,marketing:false},registrations:124,reentries:21,confirmed:103,cases:8,open:1});
 }
 if(name==="assistant_inbox")return ok(args.p_club==="b"||ticket.state==="closed"?[]:[{...ticket}]);
 if(name==="assistant_classify_case"){
  if(!ticket.mine || args.p_case!==ticket.id || args.p_expected!==ticket.categoryRevision || args.p_club!=="a") throw Error("scope");
  ticket.category=args.p_category;
  ticket.categoryRevision="12:1";
  return ok(true);
 }
 if(name==="assistant_case_action"){
 if(args.p_expected!==ticket.actionRevision)throw Error("stale");
 ticket.actionRevision=args.p_action==="take"?"12":"13";
 ticket.mine=args.p_action==="take";ticket.state=ticket.mine?"assigned":args.p_action==="close"?"closed":"waiting";return ok(null)}
 if(name==="assistant_case_messages")return ok([...messages]);
 if(name==="assistant_staff_send"){
 if(args.p_assignment!=="12")throw Error("assignment");
 if(receipt){
   if(receipt!==JSON.stringify(args))throw Error("changed replay");
   window.replayed=true;
   return ok("accepted");
 }
 receipt=JSON.stringify(args);
 window.offlineInbox=true;
 messages.push({direction:"staff",text:args.p_text,state:"accepted",at:"2026-12-28T08:17:00+07:00"});
 return offline}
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
 import {TicketConsent} from "./src/components/CustomerSupport";
 import Dashboard from './src/pages/CashierDashboard';
 createRoot(document.getElementById("root")).render(location.search==="?consent"?<TicketConsent club="a" binding="test"/>:<MemoryRouter initialEntries={['/cashier?tab=support']}><Dashboard/></MemoryRouter>);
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
    "src/components/CustomerSupport.tsx",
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
      await page.getByText("Khiếu nại đang mở · Chưa phân loại").waitFor();
      const draft=await page.getByRole("textbox").inputValue();
      await page.getByRole("button",{name:"Khiếu nại",exact:true}).click();
      await page.getByText("Khiếu nại đang mở · 1").waitFor();
      if (await page.getByRole("textbox").inputValue()!==draft) throw Error("lost draft");
      await page.getByText("01/10/2026",{exact:true}).waitFor();
      await page.getByText("Chưa đồng ý",{exact:true}).waitFor();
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
      if (await total.count() || await page.getByText("Hoạt động tại CLB",{exact:true}).count()) throw Error("stale summary");
      await page.getByRole("textbox").fill(
        "Mình sẽ kiểm tra với lễ tân. Bạn dự kiến đến lúc mấy giờ?",
      );
      await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
      await page.getByText("Đang kiểm tra quyền xem hội thoại…").waitFor();
      if (await page.getByRole("textbox").count() || await page.getByRole("log").count()) throw Error("visible while away");
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      if (!(await page.getByRole("textbox").inputValue()).startsWith("Mình sẽ")) throw Error("draft on focus");
      const filter=page.getByRole("searchbox",{name:"Tìm theo mã phiếu"});
      await page.getByRole("button",{name:"Đóng phiếu"}).click();
      await page.getByRole("button",{name:"Xác nhận",exact:true}).waitFor();
      await filter.fill("15482397-0000-4000-8000-000000000002");
      await page.getByText("Đã ẩn phiếu đang xem. Xóa lọc để quay lại.").waitFor();
      if(await page.getByRole("button",{name:"Xác nhận",exact:true}).count() ||
        await page.getByRole("log").count() || await page.getByRole("textbox").count()) throw Error("hidden case actions");
      await page.getByRole("button",{name:"Xóa lọc"}).click();
      if(!(await page.getByRole("textbox").inputValue()).startsWith("Mình sẽ") ||
        await page.getByRole("button",{name:"Xác nhận",exact:true}).count()) throw Error("stale confirmation or lost draft");
      await page.getByRole("button",{name:"Hộp thư CSKH",exact:true}).click();
      if(!(await page.getByRole("textbox").inputValue()).startsWith("Mình sẽ")) throw Error("draft lost on active tab");
      await page.getByRole("button", { name: "Gửi", exact: true }).click();
      await page.getByText(/Mất kết nối/).waitFor();
      if(await page.getByRole("textbox").count() || await page.getByRole("log").count() ||
         await page.getByText(/15482397/).count()) throw Error("offline content");
      await page.screenshot({path:path.join(out,width+"-offline.png"),fullPage:true});
      await page.evaluate(()=>window.offlineInbox=false);
      await page.getByRole("button",{name:"Làm mới",exact:true}).click();
      await page.getByText(/Chưa xác định kết quả/).waitFor();
      if(await page.evaluate(()=>window.replayed)) throw Error("automatic retry");
      await page.getByRole("log").getByText(/Mình sẽ kiểm tra với/).waitFor();
      await page.getByRole("button",{name:"Gửi",exact:true}).click();
      await page.waitForFunction(()=>window.replayed && document.querySelector("textarea")?.value==="");
      if(await page.getByRole("log").getByText(/Mình sẽ kiểm tra với/).count()!==1)throw Error("duplicate");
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
      await page.goto("http://localhost/?consent");
      await page.addStyleTag({content:css.css});
      await page.addScriptTag({content:result.outputFiles[0].text});
      await page.getByText("Kiểm tra phiếu hỗ trợ").click();
      const grant = page.getByText("Chia sẻ kèm hoạt động tại CLB");
      await grant.waitFor();
      await page.getByText(/Chia sẻ không thay đổi lựa chọn nhận tin/).waitFor();
      if (await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw Error("consent overflow");
      await page.screenshot({path:path.join(out,width+"-consent.png"),fullPage:true});
      await page.getByText("Đơn F&B được nhân viên hỗ trợ").click();
      await page.getByText("Tra đơn của tôi").click();
      await page.getByText("Chọn đơn #55555555").click();
      if (await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw Error("food overflow");
      await page.getByText("Đơn F&B được nhân viên hỗ trợ").locator("..").screenshot({path:path.join(out,width+"-credit.png")});
      await page.getByText("Đúng, ghi nhận").click();
      await page.getByText(/Đã ghi nhận nguồn hỗ trợ cho đơn/).waitFor();
      await grant.click();
      await page.getByText("Đang chia sẻ thêm hoạt động tại CLB.").waitFor();
      await page.getByRole("button",{name:"Dừng chia sẻ",exact:true}).click();
      await grant.waitFor();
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
