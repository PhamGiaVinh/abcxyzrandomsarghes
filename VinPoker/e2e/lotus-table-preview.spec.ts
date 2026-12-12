import { expect, test } from '@playwright/test';

test.use({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:8080', reducedMotion: 'reduce' });

for (const width of [320, 390, 1088]) {
  test(`lotus table with nine players at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/__dev/livefelt?design=lotus&seats=9&fixture=showdown', { waitUntil: 'domcontentloaded' });
    const scene = page.locator('[data-tilted-scene][data-skin=lotus]');
    await expect(scene.locator('[data-physical-seat]')).toHaveCount(9);
    await expect(scene.locator('[data-seat-state=folded] .lotus-hand')).toHaveCount(0);
    await expect(scene.locator('[data-seat-state=active] .lotus-card-back')).toHaveCount(2);
    await expect(scene.locator('[data-seat-state=active] [data-card-code]')).toHaveCount(0);
    await expect(scene.locator('[data-seat-state=all-in] [data-card-code]')).toHaveCount(2);
    await expect(scene.locator('[data-seat-state=all-in] .lotus-portrait-window')).toBeHidden();
    await expect(scene.locator('[data-read-zone=board] > *')).toHaveCount(5);
    await expect(scene.locator('[data-read-zone=pot]')).toContainText('7M');
    await scene.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    await page.evaluate(() => document.fonts.ready);
    const layout = await scene.evaluate(el => {
      const boxes = Array.from(el.querySelectorAll('[data-read-zone]'), e => e.getBoundingClientRect());
      const collisions = boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2));
      const font = (selector: string) => parseFloat(getComputedStyle(el.querySelector(selector)!).fontSize);
      const seats = Array.from(el.querySelectorAll('[data-physical-seat]'));
      const scene = el.getBoundingClientRect();
      const withinScene = seats.every(s => {
        const r = s.getBoundingClientRect();
        return r.top >= scene.top && r.bottom <= scene.bottom && r.left >= scene.left && r.right <= scene.right;
      });
      const clearCards = seats.every(a => [...a.querySelectorAll('.lotus-hand-card')].every(card => seats.filter(b => a !== b).every(b => {
        const hand = card.getBoundingClientRect();
        const plate = b.querySelector('.tracker-seat-plate')!.getBoundingClientRect();
        return hand.right <= plate.left || hand.left >= plate.right || hand.top >= plate.bottom || hand.bottom <= plate.top;
      })));
      const angled = [...el.querySelectorAll('.lotus-hand')].every(hand => {
        const [left,right] = [...hand.children].map(card=>new DOMMatrix(getComputedStyle(card).transform).b);
        return left < 0 && right > 0;
      });
      const window = el.querySelector('.lotus-portrait-window')!.getBoundingClientRect();
      const portrait = el.querySelector('.tracker-seat-medallion')!.getBoundingClientRect();
      return { overlaps: collisions.length, clearCards, withinScene, angled, portraitFraction: window.height / portrait.height,
        ratio: scene.width / scene.height, overflow: document.documentElement.scrollWidth > innerWidth,
        name: font('.tracker-seat-name'), stack: font('.tracker-seat-stack') };
    });
    expect(layout.overlaps).toBe(0);
    expect(layout.overflow).toBe(false);
    expect(layout.withinScene).toBe(true);
    expect(layout.clearCards).toBe(true);
    expect(layout.angled).toBe(true);
    expect(layout.portraitFraction).toBeGreaterThan(.48);
    expect(layout.portraitFraction).toBeLessThan(.62);
    expect(layout.ratio).toBeGreaterThan(1.55);
    expect(layout.name).toBeGreaterThanOrEqual(11);
    expect(layout.stack).toBeGreaterThanOrEqual(12);
    // Hit-test the two rotated card surfaces near their tops. Overlapping
    // bounding boxes alone can still leave a visible wedge between the cards.
    const pointerStyle = await page.addStyleTag({content: '.lotus-hand-card > * {pointer-events:auto !important}'});
    const fans = await scene.locator('.lotus-hand').evaluateAll(hands => hands.map(hand => {
      const seat = hand.closest('.lotus-seat')!;
      const plate = seat.querySelector('.tracker-seat-plate')!.getBoundingClientRect();
      const avatar = seat.querySelector('.tracker-seat-medallion')!.getBoundingClientRect();
      const cards = Array.from(hand.children, c => c.firstElementChild as HTMLElement);
      const [a,b] = cards.map(card => card.getBoundingClientRect());
      const top = Math.min(a.top,b.top);
      const width = Math.max(a.right,b.right) - Math.min(a.left,b.left);
      const scanY = Math.max(a.top,b.top) + cards[0].offsetHeight * .17;
      let sharedPixels = 0;
      for (let x = Math.ceil(Math.max(a.left,b.left)); x < Math.min(a.right,b.right); x++) {
        const hits = document.elementsFromPoint(x,scanY);
        if (cards.every(card => hits.includes(card))) sharedPixels++;
      }
      return {
        overlap: sharedPixels / cards[0].offsetWidth,
        centerError: Math.abs((a.left + b.right - plate.left - plate.right) / 2),
        widthRatio: width / plate.width,
        cap: seat.getAttribute('data-expanded') === 'false' ? (top - avatar.top) / avatar.height : null,
      };
    }));
    await pointerStyle.evaluate(node => node.remove());
    for (const fan of fans) {
      expect(fan.overlap).toBeGreaterThan(.12);
      expect(fan.centerError).toBeLessThan(1.5);
      expect(fan.widthRatio).toBeGreaterThan(.53);
      expect(fan.widthRatio).toBeLessThan(.88);
      if (fan.cap !== null) {
        expect(fan.cap).toBeGreaterThan(.06);
        expect(fan.cap).toBeLessThan(.21);
      }
    }
    await scene.screenshot({path: `output/n8-preview/lotus-${info.project.name}-${width}.png`});
    await page.getByText('Công cụ xem thử', { exact: true }).click();
    await page.getByRole('button', {name: 'Khuôn trống'}).click();
    await expect(scene.locator('[data-physical-seat]')).toHaveCount(0);
    await page.getByRole('button', {name: 'Khuôn trống'}).click();
    await expect(scene.locator('[data-physical-seat]')).toHaveCount(9);
    await page.getByRole('button', {name: 'So với bàn hiện tại'}).click();
    await expect(page.getByRole('heading', {name: 'Bàn hiện tại'})).toBeVisible();
  });
}

test('narrow desktop panel keeps bets, all-in hands and side pot readable', async ({page}) => {
  await page.setViewportSize({width:1280, height:800});
  await page.goto('/__dev/livefelt?design=lotus&fixture=allin-sidepots&width=320&seats=9&stress=1');
  const scene = page.locator('[data-skin=lotus]');
  await expect(scene.locator('[data-seat-state=all-in] [data-card-code]')).toHaveCount(10);
  await expect(scene.locator('.tilted-bet')).toHaveCount(5);
  await expect(scene.locator('.tracker-pot-button')).toBeVisible();
  const geometry = await scene.evaluate(root => {
    const bounds = root.getBoundingClientRect();
    const boxes = [...root.querySelectorAll('[data-read-zone], .lotus-seat-state, .lotus-hand-card')].map(e => ({
      seat: e.closest('[data-physical-seat]'), rect: e.getBoundingClientRect(),
    }));
    const inside = boxes.every(({rect}) => rect.top >= bounds.top-.5 && rect.bottom <= bounds.bottom+.5 &&
      rect.left >= bounds.left-.5 && rect.right <= bounds.right+.5);
    const conflicts = boxes.some(({seat,rect:a},i) => boxes.slice(i+1).some(({seat:other,rect:b}) =>
      !(seat && seat === other) && Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
    return {inside, conflicts};
  });
  expect(geometry).toEqual({inside:true,conflicts:false});
  const r = await scene.boundingBox();
  expect(r!.width / r!.height).toBeGreaterThan(1.55);
});

test('all-in before the public reveal keeps both faces hidden', async ({ page }) => {
  await page.goto('/__dev/livefelt?design=lotus&fixture=allin-sidepots&seats=9&step=7');
  const seat = page.locator('[data-physical-seat="1"]');
  await expect(seat).toHaveAttribute('data-expanded','true');
  await expect(seat.locator('.lotus-portrait-window')).toBeHidden();
  await expect(seat.locator('.lotus-card-back')).toHaveCount(2);
  await expect(seat.locator('[data-card-code]')).toHaveCount(0);
});
