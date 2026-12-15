import {test,expect} from '@playwright/test';
test.use({baseURL:process.env.PLAYWRIGHT_BASE_URL??'http://localhost:8080'});
for(const width of [320,390,1440])test(`tilted ${width}`,async({page})=>{
 await page.setViewportSize({width,height:950});await page.goto('/__dev/livefelt?design=tilted&fixture=showdown&seats=9&orientation=landscape&stress=1&compare=1',{timeout:120000,waitUntil:'domcontentloaded'});
 const scene=page.locator('[data-tilted-scene]').first();await expect(scene).toBeVisible({timeout:60000});await expect(scene.locator('[data-physical-seat]')).toHaveCount(9);
 const result=await scene.evaluate(el=>{const zones=[...el.querySelectorAll('[data-read-zone]')].map(e=>({kind:e.getAttribute('data-read-zone'),r:e.getBoundingClientRect()}));const collisions=[];for(let i=0;i<zones.length;i++)for(let j=i+1;j<zones.length;j++){const a=zones[i],b=zones[j];if(Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left)>2&&Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>2)collisions.push(a.kind+'-'+b.kind)}return {collisions,overflow:document.documentElement.scrollWidth>innerWidth,names:[...el.querySelectorAll('.tracker-seat-name')].map(e=>parseFloat(getComputedStyle(e).fontSize))}});
 expect(result.collisions).toEqual([]);expect(result.overflow).toBe(false);expect(Math.min(...result.names)).toBeGreaterThanOrEqual(11);
 await page.screenshot({path:`output/n8-preview/compare-${width}.png`,fullPage:true});
 await page.getByRole('button',{name:'sparse',exact:true}).click();await expect(scene.locator('[data-physical-seat]')).toHaveCount(2);await expect(scene.locator('[data-physical-seat="2"]')).toHaveCount(1);await expect(scene.locator('[data-physical-seat="8"]')).toHaveCount(1);
});
test('appearance, SVG instances, container and replay fixtures',async({page})=>{
 await page.setViewportSize({width:1440,height:1000});await page.goto('/__dev/livefelt?design=tilted&width=320&fixture=allin-sidepots&play=1&autoplay=0',{waitUntil:'domcontentloaded'});
 const scene=page.locator('[data-tilted-scene]').first();await expect(scene).toBeVisible();expect(await scene.evaluate(e=>e.clientWidth)).toBeLessThan(320);
 for(const value of ['default','stored','stored-old','loading-known','loading','error-known','error','unknown','logo-error','logo-only','partial']){await page.getByLabel('Appearance',{exact:true}).selectOption(value);await expect(scene.locator('[data-tilted-surface]')).toHaveCount(1)}
 const ids=await page.locator('[data-tilted-surface] [id]').evaluateAll(es=>es.map(e=>e.id));expect(new Set(ids).size).toBe(ids.length);
 await page.getByRole('button',{name:'Thử đường chip',exact:true}).click();await expect(scene.locator('.tilted-motion')).toHaveCount(1);
 await page.screenshot({path:'output/n8-preview/panel-and-appearances.png',fullPage:true});
});
