const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const root = process.cwd();
const out = fs.mkdtempSync(path.join(require("os").tmpdir(), "vp-private-"));
const mock = `
const batch=crypto.randomUUID(); let approved=false,stopped=null;
export const supabase={rpc:async(name)=>{
 if(name==="assistant_private_preview") return {data:{batch,body:"A".repeat(150),recipients:51}};
 if(name==="assistant_private_approve_reaction")return {data:approved=true};
 if(name==="assistant_private_stop" && approved){stopped=49;return {data:true}}
 if(name==="assistant_private_summary")return {data:{batch,stopped,total:51,accepted:2,responded:1,evidence:[crypto.randomUUID()]}};
 if(name==="assistant_private_history")return {data:approved?Array.from({length:50},(_,i)=>({binding:crypto.randomUUID(),revision:1,state:i<2?"accepted":stopped?"suppressed":"queued"})):null};
 throw Error();
}};`;
(async () => {
  console.log(out);
  const result = await esbuild.build({
    stdin: {
      resolveDir: root,
      loader: "tsx",
      contents: `
 import {createRoot} from 'react-dom/client';
 import {MemoryRouter} from 'react-router-dom';
 import {PrivateCampaign} from './src/components/marketing/CampaignReviewPrivate';
 createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={['/club/admin/daily-digest']}><PrivateCampaign club="a" review="test" body={"A".repeat(150)} schedule="08:00"/></MemoryRouter>);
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
        VITE_ASSISTANT_PRIVATE_BOT_IDS: JSON.stringify({a:411}),
        VITE_ASSISTANT_OWNER: "true",
        VITE_ASSISTANT_INVENTORY: "true",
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
    "src/components/marketing/CampaignReviewPrivate.tsx",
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
      await page.getByText("Xem trước tin riêng").click();
      const reaction=page.getByRole("checkbox",{name:/Thêm nút phản hồi/});
      if(await reaction.isChecked()) throw Error("reaction enabled by default");
      await reaction.check();
      await page.screenshot({path:path.join(out,"approval-"+width+".png"),fullPage:true});
      await page.getByText("Duyệt gửi tin riêng").click();
      await page.getByText(/Phản hồi trực tiếp.*50%/).click();
      await page.getByText("Mã lượt gửi có phản hồi").waitFor();
      await page.getByText("Xem thêm người nhận").waitFor();
      if(await page.locator("li").filter({hasText:"Đồng ý bản"}).count()!==50 || await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("layout or list");
      await page.screenshot({path:path.join(out,width+".png"),fullPage:true});
      await page.getByText("Dừng gửi tin riêng",{exact:true}).click();
      await page.getByText("Quay lại").click();
      await page.getByText("Dừng gửi tin riêng",{exact:true}).click();
      await page.getByText("Xác nhận dừng").click();
      await page.getByText("Số lượt đã chặn khi dừng: 49").waitFor();
      await page.getByText("Cập nhật kết quả").click();
      await page.getByText(/Đã dừng gửi tin riêng/).waitFor();
      if(await page.locator("li").filter({hasText:"Telegram đã nhận"}).count()!==2 ||
        await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error("stop receipt");
      await page.screenshot({path:path.join(out,"stop-"+width+".png"),fullPage:true});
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
