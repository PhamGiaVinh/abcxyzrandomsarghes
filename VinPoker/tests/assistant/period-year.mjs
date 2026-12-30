import assert from "node:assert/strict";
import { join } from "node:path";

export async function checkPeriodYear({club,proprietor,staff,guest,screen,call,rpc,dir}) {

  const endpoint="assistant_owner_period";
  const args={p_club:club,p_day:"2024-12-31",p_period:"from:2024-01-01"};
  for(const actor of [guest,staff]) assert.equal((await call(actor,endpoint,args)).status,403);
  assert.equal((await call(proprietor,endpoint,{...args,p_period:"from:2023-12-31"})).status,400);
  const read=async()=>{
    const began=performance.now();
    const result=await rpc(proprietor,endpoint,args);
    console.log("366-day PostgREST read ms",Math.round(performance.now()-began),"bytes",Buffer.byteLength(JSON.stringify(result)));
    return result;
  };
  const result=await read();
  assert.equal(result.sources.length,366);
  assert.equal(result.metrics.contacts,6);
  assert.equal(result.metrics.answers,2196);
  assert.equal(result.metrics.verified,2196);
  assert.equal(result.intake.total,2196);
  assert.equal(result.intake.verified,2196);
  const {days,...effort}=result.effort;
  assert.deepEqual(effort,{from:"2023-12-02",until:"2023-12-31",cases:2196,ai:2196,
    samples:180,missingTime:0,missingSample:0,followups:0,savedSeconds:85644});
  assert.equal(days.length,366);
  for(let i=0;i<366;i++) {
    const day=new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10);
    assert.deepEqual(result.sources[i],{day,revision:1});
    assert.deepEqual(days[i],{day,revision:1,cases:6,ai:6,followups:0,missingTime:0,missingSample:0,savedSeconds:234});
  }
  assert.deepEqual(await read(),result);
  console.log("PASS owner-only 366 days, six distinct accounts, 2196 requests, 180 distinct samples, 85644 seconds, replay and 367-day rejection");
  const page=await screen(proprietor,390,[endpoint]);
  for(const width of [390,820,1440]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(day=>window.showPeriod(day),"2024-12-31");
    if(width===390) {
      await page.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
      await page.getByLabel("Từ ngày",{exact:true}).fill("2023-12-31");
      const load=page.getByText("Xem kỳ đã chọn",{exact:true});
      assert.equal(await load.isDisabled(),true);
      await page.getByLabel("Từ ngày",{exact:true}).fill("2024-01-01");
      await load.click();
    }
    const panel=page.getByRole("region",{name:"Thời gian tiết kiệm theo kỳ"});
    await panel.getByText("Tiết kiệm 23 giờ 47 phút 24 giây",{exact:true}).waitFor();
    if(width===390) await panel.locator("summary").click();
    assert.equal(await panel.locator("li").count(),366);
    const leap=panel.getByText("29/02/2024 · Bản 1 · Tiết kiệm 3 phút 54 giây",{exact:true});
    assert.equal(await leap.getAttribute("href"),"/club/admin/daily-digest?club="+club+"&date=2024-02-29&supportRevision=1#support-day");
    await leap.scrollIntoViewIfNeeded();
    assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await panel.screenshot({path:join(dir,"year-"+width+".png")});
    console.log("PASS leap year browser totals and daily drilldown",width);
  }
}
