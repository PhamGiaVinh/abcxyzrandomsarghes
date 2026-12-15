import {expect,test} from '@playwright/test';
test.use({baseURL:process.env.PLAYWRIGHT_BASE_URL??'http://localhost:8080',reducedMotion:'reduce'});
for(const width of [320,390,1088]){
 test('production felt '+width,async({page})=>{
  await page.setViewportSize({width,height:850});
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=9&orientation=landscape');
  const table=page.locator('[data-lotus-table]');
  await expect(table.locator('.lotus-seat')).toHaveCount(9);
  await expect(table.getByRole('img',{name:'Nút dealer, ghế 1'})).toHaveCount(1);
  await expect(table.locator('[data-physical-seat="2"] [data-card-code]')).toHaveCount(2);
  await expect(table.locator('[data-physical-seat="1"] [data-card-code]')).toHaveCount(2);
  await table.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
  expect(await table.evaluate(el=>el.clientWidth/el.clientHeight)).toBeGreaterThan(1.55);
  expect(errors).toEqual([]);
  await table.screenshot({path:'output/n8-preview/production-'+width+'.png'});
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=9&step=2');
  await expect(table.locator('[data-card-code]')).toHaveCount(0);
  await expect(table.locator('.lotus-card-back')).toHaveCount(18);
 });
}
for(const width of [320,390,1088])test('dealer marker remains clear at each physical seat '+width,async({page})=>{
 await page.setViewportSize({width,height:850});
 for(let button=1;button<=9;button++){
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=allin-sidepots&seats=9&buttonSeat='+button);
  const table=page.locator('[data-lotus-table]');
  const marker=table.getByRole('img',{name:'Nút dealer, ghế '+button});
  await expect(marker).toHaveCount(1);
  await expect.poll(async () => table.evaluate(el=>{
    const scene=el.getBoundingClientRect(), marker=el.querySelector('.lotus-dealer')!.getBoundingClientRect();
    const x=marker.x+marker.width/2, y=marker.y+marker.height/2;
    return [...el.querySelectorAll<HTMLElement>('[data-physical-seat]')].map(seat=>({
      number:Number(seat.dataset.physicalSeat),
      distance:(x-scene.x-parseFloat(seat.style.left)*scene.width/100)**2+(y-scene.y-parseFloat(seat.style.top)*scene.height/100)**2,
    })).sort((a,b)=>a.distance-b.distance)[0]?.number;
  })).toBe(button);
  const conflict=await table.evaluate(el=>{
    const marker=el.querySelector('.lotus-dealer')!.getBoundingClientRect();
    return [...el.querySelectorAll('[data-read-zone],.lotus-hand-card,.lotus-seat-state')].some(node=>{
      const b=node.getBoundingClientRect();
      return Math.min(marker.right,b.right)-Math.max(marker.left,b.left)>1&&Math.min(marker.bottom,b.bottom)-Math.max(marker.top,b.top)>1;
    });
  });
  expect(conflict,'dealer at seat '+button).toBe(false);
  const collisions=await table.evaluate(el=>{
    const zones=[...el.querySelectorAll('[data-read-zone]')].map(n=>({kind:n.getAttribute('data-read-zone'),r:n.getBoundingClientRect()}));
    return zones.some((a,i)=>zones.slice(i+1).some(b=>Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left)>1&&Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>1));
  });
  expect(collisions,'readable BB pots and wagers at '+width).toBe(false);
 }
});
test('split pots use individual chips and amounts while Variance stays visible',async({page})=>{
  await page.setViewportSize({width:390,height:850});
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=verified-sidepots&seats=9');
  const table=page.locator('[data-lotus-table]');
  await expect(table.locator('.lotus-pot-group')).toHaveCount(2);
  await expect(table.locator('.lotus-pot-group .lotus-chips')).toHaveCount(2);
  await expect(table.locator('select')).toHaveCount(0);
  await expect(table.locator('.tilted-logo')).toHaveText('Variance');
  await expect(table.locator('.tilted-logo')).toBeVisible();
  await table.getByRole('button',{name:/^Side pot 1 ·/}).click();
  await expect(table.getByRole('button',{name:/^Side pot 1 ·/})).toHaveAttribute('aria-pressed','true');
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=allin-sidepots&seats=9&allbets=1');
  await expect(table.locator('.tilted-bet')).not.toHaveCount(0);
  await expect(table.locator('.tilted-logo')).toHaveText('Variance');
  await expect(table.locator('.tilted-logo')).toBeVisible();
});
test('a blind still facing a raise does not create a visible side pot',async({page})=>{
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=3&step=4');
  const pot=page.locator('[data-lotus-table] .tilted-pot');
  await expect(pot).toContainText('7 BB');
  await expect(pot.locator('.lotus-pot-group')).toHaveCount(0);
  await expect(pot.locator('.lotus-chips')).toHaveCount(1);
});
