// Replay only the five synthetic, hash-pinned PG17 results. Auth and HTTP are intercepted.
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const windows=[
  ["Asia/Ho_Chi_Minh","2024-01-02","2024-01-01T23:00Z",24],
  ["Asia/Kathmandu","2024-01-02","2024-01-02T00:15Z",24],
  ["Pacific/Kiritimati","2024-01-02","2024-01-01T16:00Z",24],
  ["America/New_York","2024-03-09","2024-03-09T11:00Z",23],
  ["America/New_York","2024-11-02","2024-11-02T10:00Z",25],
];
module.exports=async function checkWindows(root,visit,out,shortcut="ratings"){
  const pins=require("./acceptance-evidence.json");
  const keys=Object.keys(pins).filter(x=>x.endsWith("/owner-windows.json"));
  assert.equal(keys.length,1);
  const bytes=readFileSync(join(root,keys[0]));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),pins[keys[0]]);
  const rows=JSON.parse(bytes);
  assert.equal(rows.length,windows.length);
  for(const [index,{n,original,following,reread}] of rows.entries()){
    const [zone,date,start,hours]=windows[index];
    const end=Date.parse(start)+hours*3600000;
    assert.equal(n,391+index*8);
    assert.deepEqual([original.timezone,original.day,Date.parse(original.start),Date.parse(original.endExclusive)],
      [zone,date,Date.parse(start),end]);
    assert.deepEqual([following.timezone,following.day,Date.parse(following.start)],
      [zone,new Date(Date.parse(date)+86400000).toISOString().slice(0,10),end]);
    assert.deepEqual(reread,original);
    for(const [phase,report] of Object.entries({original,following,reread})){
      const next=phase==="following";
      const width=[390,820,1440][(index+["original","following","reread"].indexOf(phase))%3];
      assert.equal(report.revision,1);
      await visit(width,report,async page=>{
        const scope=page.locator("#support-day").locator("..");
        await scope.getByText(zone+" · Bản 1 · Lịch sử",{exact:true}).waitFor();
        const text=async (el,value)=>el.getByText(value,{exact:true}).waitFor();
        if(shortcut==="invitations"){
          const panel=scope.getByRole("region",{name:"Phản hồi theo lời mời đánh giá"});
          await page.waitForFunction(()=>{
            const el=document.querySelector('[data-morning="invitations"]');
            const heading=el?.querySelector("h3")?.getBoundingClientRect();
            return el===document.activeElement && heading && heading.top>=0 && heading.bottom<innerHeight/2;
          },undefined,{timeout:5000});
          assert.deepEqual(await panel.locator("details[open] li").allInnerTexts(),next?
            ["991:4 · Chưa trả lời"]:
            ["991:1 · Đã giải quyết · Đã chấm sao","991:2 · Chưa trả lời","991:5 · Chưa trả lời · Đã chấm sao"]);
          await text(panel,next?"Đã chấm sao · 0/1 · 0%":"Đã chấm sao · 2/3 · 66,7%");
          await text(panel,next?"Xác nhận đã giải quyết · 0/1 · 0%":"Xác nhận đã giải quyết · 1/3 · 33,3%");
          assert.equal(await scope.locator('[data-morning="ratings"] details[open]').count(),0);
          assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
          await page.getByText("Đăng nhập thành công!",{exact:true}).first().waitFor({state:"hidden",timeout:12000});
          assert.ok(await panel.locator("h3").evaluate(el=>{
            const r=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          }));
          await panel.screenshot({path:join(out,"invitations-"+n+"-"+phase+"-"+width+".png")});
          return;
        }
        const expand=async label=>{
          const summary=scope.locator("summary").filter({hasText:label});
          await summary.click();
          const detail=summary.locator("..");
          assert.equal(await detail.getAttribute("open"),"");
          return detail;
        };
        const ratings=scope.getByRole("region",{name:"Điểm hài lòng của khách"});
        await page.waitForFunction(()=>{
          const top=document.querySelector('[data-morning="ratings"]')?.getBoundingClientRect().top;
          return top>=0 && top<innerHeight/2;
        });
        assert(await ratings.evaluate(el=>document.activeElement===el));
        assert.equal(await ratings.locator("details[open]").count(),next?1:2);
        assert.equal(await ratings.locator("..").locator("summary").filter({hasText:"Đã giải quyết"}).locator("..").getAttribute("open"),null);
        const activity=async (label,ids)=>{
          const detail=await expand(label);
          assert.equal(await detail.locator("summary strong").innerText(),String(ids.length));
          assert.deepEqual(await detail.locator("li").allInnerTexts(),ids);
        };
        await activity("Tài khoản Telegram tương tác với bot",next?["991:4"]:["991:1","991:3"]);
        await activity("Tin trả lời từ kho tri thức",next?["991:4"]:["991:1","991:2"]);
        await activity("Tin chưa xác nhận gửi thành công",next?[]:["991:3"]);
        if(!next){
          const quality=await expand(/2 câu trả lời · 0 đề nghị gặp nhân viên/);
          assert.deepEqual(await quality.locator("li").allInnerTexts(),["991:1","991:2"]);
          await text(quality,"Đã giải quyết · 1 / Chưa giải quyết · 0 / Chưa xác nhận · 1");
          await text(quality,"Thời gian trung vị từ lúc xếp hàng đến khi gửi · 2.500 ms (2 tin)");
          const invites=await expand("Đối chiếu 3 lời mời · 0 tin thiếu bằng chứng");
          assert.deepEqual(await invites.locator("li").allInnerTexts(),[
            "991:1 · Đã giải quyết · Đã chấm sao","991:2 · Chưa trả lời","991:5 · Chưa trả lời · Đã chấm sao"]);
          await text(scope,"Đã chấm sao · 2/3 · 66,7%");
        }
        const feedback=scope.getByRole("heading",{name:"Phản hồi về câu trả lời của bot",exact:true}).locator("..");
        await text(feedback,next?"CSAT 1/5 · 1 lượt chấm":"CSAT 3,5/5 · 2 lượt chấm");
        await scope.getByText(report.day+" · 06:00 đến 06:00 hôm sau",{exact:false}).waitFor();
        for(const [stars,source] of next?[[1,"991:2 · Chưa giải quyết"]]:[[2,"991:5 · Chưa xác nhận"],[5,"991:1 · Đã giải quyết"]]){
          const group=ratings.locator("details[open]").filter({hasText:stars+" sao · 1 lượt"});
          assert.deepEqual(await group.locator("li").allInnerTexts(),[source]);
        }
        const summary=feedback.locator("summary").filter({hasText:"Đã giải quyết"});
        await summary.click();
        const votes=summary.locator("..").locator("li");
        assert.deepEqual(await votes.allInnerTexts(),next?["991:2 · Chưa giải quyết · 1/5"]:
          ["991:1 · Đã giải quyết · 5/5","991:5 · Chưa xác nhận · 2/5"]);
        assert.equal(await scope.evaluate(el=>el.scrollWidth>el.clientWidth),false);
        await feedback.screenshot({path:join(out,"T"+(n+(next?6:phase==="reread"?7:5))+"-"+width+".png")});
      });
      if(shortcut==="invitations"){
        console.log("PASS invitations","T"+(n+(next?6:phase==="reread"?7:4)),zone,hours,phase,width);
        continue;
      }
      console.log("PASS",next?"T"+(n+6):phase==="reread"?"T"+(n+7):"T"+n+"-T"+(n+5),zone,hours,phase,width);
    }
  }
};
