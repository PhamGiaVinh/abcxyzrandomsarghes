import { test, expect } from '@playwright/test';
test.use({baseURL:process.env.PLAYWRIGHT_BASE_URL??'http://localhost:8080'});
test('a card in flight keeps its 5:7 shape at desktop and phone widths', async ({page}) => {
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=best-five-quads&seats=2&play=1');
  await page.getByRole('button',{name:'Về đầu',exact:true}).click();
  await page.getByRole('button',{name:'Phát',exact:true}).click();
  const flying = page.locator('.lotus-flying-card').first();
  await flying.waitFor();
  await page.getByRole('button',{name:'Tạm dừng',exact:true}).click();
  for (const width of [1440,320]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(async () => {
      const box = await flying.boundingBox();
      return box ? box.height / box.width : 0;
    }).toBeCloseTo(7/5,1);
    const box = await flying.boundingBox();
    expect(box!.height).toBeLessThan(70);
  }
});

test('called all-in exposes recorded hands before flop and updates equity on turn', async ({page}) => {
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=verified-bba-jj&seats=9&play=1');
  const faces = page.locator('.lotus-hand [data-card-code]');
  const odds = page.locator('.lotus-equity strong');
  await page.getByRole('button',{name:'FLOP',exact:true}).click();
  await expect(faces).toHaveCount(4);
  await expect(odds).toHaveCount(2);
  const flop = await odds.allTextContents();
  await page.getByRole('button',{name:'TURN',exact:true}).click();
  await expect(odds).toHaveCount(2);
  expect(await odds.allTextContents()).not.toEqual(flop);
  await page.getByRole('button',{name:'Về đầu',exact:true}).click();
  await expect(faces).toHaveCount(0);
  await expect(odds).toHaveCount(0);
});
test('keeps the previous odds through a street reveal and peels the river suit before rank', async ({page}) => {
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=verified-bba-jj&seats=9&play=1&autoplay=0');
  const table = page.locator('[data-lotus-table]');
  const odds = table.locator('.lotus-equity strong');
  const turn = page.getByRole('button',{name:'TURN',exact:true});
  const play = page.getByRole('button',{name:'Phát',exact:true});
  await page.getByRole('button',{name:'FLOP',exact:true}).click();
  await expect(odds).toHaveCount(2);
  const flopOdds = await odds.allTextContents();
  await play.click();
  await expect(table.locator('.lotus-board-slot')).toHaveCount(4);
  await expect(odds).toHaveText(flopOdds);
  await expect.poll(() => odds.allTextContents()).not.toEqual(flopOdds);

  await turn.click();
  const turnOdds = await odds.allTextContents();
  expect(turnOdds).toHaveLength(2);
  await play.click();
  const river = table.locator('.lotus-board-slot').nth(4);
  await expect(river).toHaveAttribute('data-peel','back');
  await expect(odds).toHaveText(turnOdds);
  await expect(river).toHaveAttribute('data-peel','suit');
  await expect(river.locator('.lotus-board-face')).toBeHidden();
  await expect(odds).toHaveText(turnOdds);
  await expect(river).not.toHaveAttribute('data-peel', /.+/, {timeout: 7000});
  await expect(odds).toHaveText([/^(100|0)\.0%$/, /^(100|0)\.0%$/]);
  await page.getByRole('button',{name:'Tạm dừng',exact:true}).click();
  await page.getByRole('button',{name:'FLOP',exact:true}).click();
  await expect(river).toHaveCount(0);
  await expect(odds).toHaveText(flopOdds);
});

test('mobile equity stays clear of Variance and neighbouring plates', async ({page}) => {
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=verified-bba-jj&seats=9&play=1&autoplay=0');
  await page.getByRole('button',{name:'TURN',exact:true}).click();
  const table = page.locator('[data-lotus-table]');
  await expect(table.locator('.lotus-equity strong')).toHaveCount(2);
  for (const width of [278,348]) {
    await page.locator('.lotus-preview__panel').evaluate((el,w) => { el.style.width = w+'px'; },width);
    await expect.poll(() => table.evaluate(el => {
      const obstacles = [...el.querySelectorAll('.tilted-logo,.lotus-seat-label,.lotus-board-slot')];
      return [...el.querySelectorAll('.lotus-equity')].every(badge => {
        const a = badge.getBoundingClientRect();
        return obstacles.every(other => {
          const b = other.getBoundingClientRect();
          return a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right;
        });
      });
    })).toBe(true);
  }
  await table.getByRole('button',{name:'Xem các lá giúp vượt lên hoặc hòa'}).first().click();
  await expect(page.locator('.lotus-outs-panel')).toBeVisible();
});

test('one cursor controls steps, board, pause, seek and speeds',async({page})=>{
  await page.setViewportSize({width:1088,height:900});
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=9&play=1&autoplay=0');
  const table=page.locator('[data-lotus-table]');
  await expect(page.getByLabel('Điều khiển replay')).toBeVisible();
  await expect(page.getByRole('button',{name:'1×',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'4×',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Tới cuối',exact:true}).click();
  await expect(page.getByRole('button',{name:'Phát',exact:true})).toBeVisible();
  await expect(table.locator('.lotus-board-slot')).toHaveCount(5);
  await page.getByRole('button',{name:'Về đầu',exact:true}).click();
  await expect(table.locator('.lotus-board-slot')).toHaveCount(0);
  await expect(table.locator('.lotus-hand')).toHaveCount(0);
  await page.getByRole('button',{name:'Phát',exact:true}).click();
  await page.waitForTimeout(650);
  await page.getByRole('button',{name:'Tạm dừng',exact:true}).click();
  const before=await table.innerHTML();
  await page.waitForTimeout(500);
  expect(await table.innerHTML()).toBe(before);
  await page.getByRole('button',{name:'2×',exact:true}).click();
  expect(await table.innerHTML()).toBe(before);
  await page.getByRole('button',{name:'Mở flop',exact:true}).count().then(()=>{});
  await page.getByRole('button',{name:'FLOP',exact:true}).click();
  await expect(table.locator('.lotus-board-slot')).toHaveCount(3);
  await expect(page.getByRole('button',{name:'Phát',exact:true})).toBeVisible();
  await table.screenshot({path:'output/n8-preview/timeline-flop-desktop.png'});
  for(const width of [320,390]){
    await page.setViewportSize({width,height:950});
    await expect(table.locator('.lotus-board-slot')).toHaveCount(3);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await table.screenshot({path:`output/n8-preview/timeline-${width}.png`});
  }
});
test('pauses midway through the flop and resumes the same motion',async({page})=>{
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=9&play=1&autoplay=0');
  const slots=page.locator('.lotus-board-slot');
  await page.getByRole('button',{name:'FLOP',exact:true}).click();
  await page.getByRole('button',{name:'Lùi 1 bước',exact:true}).click();
  await page.getByRole('button',{name:'Phát',exact:true}).click();
  await expect(slots.first()).toHaveCSS('opacity','1');
  await expect(slots.first()).not.toHaveCSS('transform','none');
  await page.getByRole('button',{name:'Tạm dừng',exact:true}).click();
  const frozen=await slots.evaluateAll(es=>es.map(e=>(e as HTMLElement).style.transform));
  await page.waitForTimeout(450);
  expect(await slots.evaluateAll(es=>es.map(e=>(e as HTMLElement).style.transform))).toEqual(frozen);
  await page.getByRole('button',{name:'2×',exact:true}).click();
  await page.getByRole('button',{name:'Phát',exact:true}).click();
  await expect.poll(() => slots.evaluateAll(es=>es.map(e=>(e as HTMLElement).style.transform))).not.toEqual(frozen);
});
test('worker returns exact backdoor equity and the outs label without blocking controls',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/__dev/livefelt?design=production-lotus&fixture=showdown&seats=9&equity=runner');
  await expect(page.getByText('Runner-runner',{exact:true})).toBeVisible();
  const percent=page.locator('.lotus-equity strong').first();
  expect(parseFloat(await percent.innerText())).toBeGreaterThan(0);
  const badge=await percent.locator('..').boundingBox();
  const table=await page.locator('[data-lotus-table]').boundingBox();
  expect(badge!.y).toBeGreaterThanOrEqual(table!.y);
  expect(badge!.y+badge!.height).toBeLessThanOrEqual(table!.y+table!.height);
  await page.locator('[data-lotus-table]').screenshot({path:'output/n8-preview/equity-runner-390.png'});
});
