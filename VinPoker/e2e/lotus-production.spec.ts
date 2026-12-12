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
