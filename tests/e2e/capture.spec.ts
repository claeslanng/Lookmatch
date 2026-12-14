import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { isMobile } from './helpers';

declare global {
  interface Window {
    __captureFps?: number;
    __lastShot?: { files: { blob: Blob; name: string }[]; width: number; height: number; source: string };
  }
}

async function openCapture(page: Page) {
  await page.goto('/?e2e');
  await page.getByTestId('tab-capture').click();
  // First visit: the camera starts from a tap (iOS needs a user gesture).
  await page.getByTestId('start-camera').click();
  await expect(page.getByTestId('shutter')).toBeEnabled();
  await page.waitForFunction(() => (window.__captureFps ?? 0) > 0, null, { timeout: 20_000 });
}

/** Every look is in the camera's own carousel. */
async function pickSample(page: Page, id: string) {
  await page.getByTestId(`carousel-sample-${id}`).click();
  await page.waitForFunction((x) => window.__store.getState().reference?.id === x && !window.__store.getState().referenceBusy, id);
  await expect(page.getByTestId('shutter')).toBeEnabled();
}

/** Mean colour of the live canvas. */
function canvasMean(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid=capture-canvas]') as HTMLCanvasElement;
    const k = document.createElement('canvas');
    k.width = 48;
    k.height = Math.round((48 * c.height) / c.width);
    const x = k.getContext('2d')!;
    x.drawImage(c, 0, 0, k.width, k.height);
    const d = x.getImageData(0, 0, k.width, k.height).data;
    let r = 0, g = 0, b = 0, sat = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]; g += d[i + 1]; b += d[i + 2];
      sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    }
    const n = d.length / 4;
    return { r: r / n, g: g / n, b: b / n, sat: sat / n, w: c.width, h: c.height };
  });
}

test('live camera with a look, A/B, grid, shutter and look carousel', async ({ page }) => {
  await openCapture(page);
  const bw = 'sample-bw-contrast';

  // Live. This machine has no GPU: copying each 1920×1440 frame in software caps it near 9 fps.
  // Phones do that copy on the GPU; 30 fps there needs checking on a real device.
  const fps = await page.evaluate(() => window.__captureFps!);
  expect(fps).toBeGreaterThan(4);

  // Nothing fits the screen badly.
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(ov).toBeLessThanOrEqual(0);

  // The camera starts with a look; the original (B) is the untouched, colourful fake camera pattern.
  await page.waitForFunction(() => !!window.__store.getState().reference);
  await page.evaluate(() => window.__store.setState({ bypass: true }));
  await page.waitForTimeout(300);
  const plain = await canvasMean(page);
  expect(plain.sat).toBeGreaterThan(20);
  await page.evaluate(() => window.__store.setState({ bypass: false }));

  // Every look is offered here, saved or not.
  await expect(page.locator('[data-testid^=carousel-sample-]')).toHaveCount(8);
  await expect(page.locator('[data-testid^=carousel-preset-]').first()).toBeVisible();

  // Pick the B&W look: the live picture loses its colour.
  await pickSample(page, bw);
  await page.evaluate(() => window.__store.setState({ params: { ...window.__store.getState().params, intensity: 100 } }));
  await expect.poll(async () => (await canvasMean(page)).sat, { timeout: 15_000 }).toBeLessThan(plain.sat * 0.25);

  // A/B: B shows the original colours again, instantly.
  await page.getByTestId('ab-toggle').filter({ visible: true }).click();
  await expect.poll(async () => (await canvasMean(page)).sat).toBeGreaterThan(plain.sat * 0.6);
  await page.getByTestId('ab-toggle').filter({ visible: true }).click();
  await expect.poll(async () => (await canvasMean(page)).sat).toBeLessThan(plain.sat * 0.25);

  // Intensity readout follows the store.
  await expect(page.getByTestId('capture-intensity-value')).toHaveText('100');

  // Grid overlay toggles.
  await page.getByTestId('grid-toggle').click();
  await expect(page.getByTestId('grid-overlay')).toBeVisible();
  await page.getByTestId('grid-toggle').click();
  await expect(page.getByTestId('grid-overlay')).toHaveCount(0);

  // Shutter: a full-size still with the look applied (grey), plus the original when asked.
  await page.getByTestId('save-original-toggle').click();
  // The preview holds the frame on screen while the shot renders, so read it right after the press.
  await page.evaluate(() => { (document.querySelector('[data-testid=shutter]') as HTMLButtonElement).click(); });
  const onScreen = await canvasMean(page);
  await page.waitForFunction(() => !!window.__lastShot, null, { timeout: 30_000 });
  const shot = await page.evaluate(async () => {
    const s = window.__lastShot!;
    const sat = async (blob: Blob) => {
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(64, 48);
      const x = c.getContext('2d')!;
      x.drawImage(bmp, 0, 0, 64, 48);
      const d = x.getImageData(0, 0, 64, 48).data;
      let t = 0;
      for (let i = 0; i < d.length; i += 4) t += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      return { sat: t / (d.length / 4), w: bmp.width, h: bmp.height };
    };
    return { names: s.files.map((f) => f.name), graded: await sat(s.files[0].blob), orig: await sat(s.files[1].blob), source: s.source };
  });
  expect(shot.names).toHaveLength(2);
  expect(shot.names[0]).toMatch(/^lookmatch-\d{8}-\d{6}-bold-b-w\.jpg$/);
  expect(shot.names[1]).toMatch(/-original\.jpg$/);
  expect(shot.graded.sat).toBeLessThan(plain.sat * 0.25);
  // What you see is what you get: the shot is graded like the frame on screen. (The fake camera's
  // pattern moves, so the saved frame can be a frame newer than the one drawn.)
  expect(Math.abs(shot.graded.sat - onScreen.sat)).toBeLessThan(plain.sat * 0.15);
  expect(shot.orig.sat).toBeGreaterThan(20);
  const vid = await page.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>('[data-testid=camera-video]');
    return v ? { w: v.videoWidth, h: v.videoHeight } : null;
  });
  // The frame on screen, at the video's resolution.
  expect(shot.graded.w).toBe(vid?.w ?? 640);
  expect(shot.source).toBe('frame');
  await expect(page.getByTestId('last-shot').locator('img')).toBeVisible();
});

test('hi-res shot: a photo from the native camera gets the look', async ({ page }) => {
  await openCapture(page);
  await pickSample(page, 'sample-bw-contrast');
  await page.getByTestId('hires-input').setInputFiles('tests/fixtures/photo-day.jpg');
  await page.waitForFunction(() => window.__lastShot?.source === 'native', null, { timeout: 30_000 });
  const r = await page.evaluate(async () => {
    const bmp = await createImageBitmap(window.__lastShot!.files[0].blob);
    return { w: bmp.width, h: bmp.height };
  });
  expect(r).toEqual({ w: 1600, h: 1067 }); // full resolution of the input
});

test('intensity 0: the camera image is shown and saved untouched', async ({ page }) => {
  await openCapture(page);
  await pickSample(page, 'sample-warm-film');
  // Even with strong grain, vignette and glow set, 0 means nothing at all is applied.
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ params: { ...s.params, intensity: 0, grain: 100, vignette: 100, bloom: 100 } });
  });
  await expect(page.getByTestId('capture-intensity-value')).toHaveText('0');
  // Canvas vs the camera frame, and the camera against itself 120 ms later (the test camera is a
  // moving video, and the canvas can trail it by a frame or two).
  const compare = () => page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 400));
    const c = document.querySelector('[data-testid=capture-canvas]') as HTMLCanvasElement;
    const v = document.querySelector('[data-testid=camera-video]') as HTMLVideoElement;
    const grab = (src: CanvasImageSource) => {
      const k = document.createElement('canvas');
      k.width = 96; k.height = 72;
      const x = k.getContext('2d')!;
      x.drawImage(src, 0, 0, 96, 72);
      return x.getImageData(0, 0, 96, 72).data;
    };
    const mad = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let t = 0;
      for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) t += Math.abs(a[i + k] - b[i + k]);
      return t / (a.length * 0.75);
    };
    const a = grab(c), b = grab(v);
    await new Promise((r) => setTimeout(r, 120));
    return { look: mad(a, b), motion: mad(grab(v), b) };
  });
  const zero = await compare();
  expect(zero.look).toBeLessThan(zero.motion * 2.5 + 1);
  // The same check does catch a grade.
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ params: { ...s.params, intensity: 100 } });
  });
  await page.waitForFunction(() => !window.__store.getState().lutBusy);
  const full = await compare();
  expect(full.look).toBeGreaterThan(full.motion * 2.5 + 1);
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ params: { ...s.params, intensity: 0 } });
  });

  await page.getByTestId('save-original-toggle').click();
  await page.getByTestId('shutter').click();
  await page.waitForFunction(() => !!window.__lastShot, null, { timeout: 30_000 });
  const names = await page.evaluate(() => window.__lastShot!.files.map((f) => f.name));
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/-original\.jpg$/);

  // A photo from the camera app comes back byte for byte.
  await page.evaluate(() => { window.__lastShot = undefined; });
  await page.getByTestId('hires-input').setInputFiles('tests/fixtures/photo-day.jpg');
  await page.waitForFunction(() => window.__lastShot?.source === 'native', null, { timeout: 30_000 });
  const size = await page.evaluate(() => window.__lastShot!.files[0].blob.size);
  expect(size).toBe(readFileSync('tests/fixtures/photo-day.jpg').length);
});

test('camera remembers permission and restarts; controls fit one hand on a phone', async ({ page }) => {
  await openCapture(page);
  await page.reload();
  await page.getByTestId('tab-capture').click();
  // No tap needed the second time.
  await expect(page.getByTestId('shutter')).toBeEnabled({ timeout: 15_000 });
  if (isMobile(page)) {
    const vh = page.viewportSize()!.height;
    const shutter = (await page.getByTestId('shutter').boundingBox())!;
    expect(shutter.y + shutter.height).toBeLessThan(vh); // on screen
    expect(shutter.y).toBeGreaterThan(vh * 0.6); // in thumb reach
    for (const id of ['shutter', 'hires', 'last-shot', 'grid-toggle']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(43.5);
    }
    // The view fits the screen even when the look carousel holds more than fits (it scrolls instead).
    const vw = page.viewportSize()!.width;
    const view = (await page.getByTestId('capture-view').boundingBox())!;
    expect(view.width).toBeLessThanOrEqual(vw);
    for (const id of ['shutter', 'hires']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x + b.width, id).toBeLessThanOrEqual(vw);
    }
  }
});

test('smart regions: person detection runs in a background worker and pauses at intensity 0', async ({ page }) => {
  await openCapture(page);
  await pickSample(page, 'sample-bw-contrast');
  await page.evaluate(() => window.__store.setState({ params: { ...window.__store.getState().params, intensity: 100 } }));
  type LM = { current: unknown; worker: unknown; lastMs: number; lastTs: number };
  const lm = () => (window as unknown as { __liveMask: LM }).__liveMask;
  // The sample's person is found in the background after the look is applied.
  await page.waitForFunction(() => !!window.__store.getState().reference?.analysis?.regions, null, { timeout: 60_000 });
  await page.waitForFunction(`(${lm})().current`, null, { timeout: 60_000 });
  expect(await page.evaluate(`!!(${lm})().worker`)).toBe(true);
  // The preview keeps running while detection works.
  expect(await page.evaluate(() => window.__captureFps!)).toBeGreaterThan(4);
  // Intensity 0: no new detection runs.
  await page.evaluate(() => window.__store.setState({ params: { ...window.__store.getState().params, intensity: 0 } }));
  await page.waitForTimeout(300);
  const ts = await page.evaluate(`(${lm})().lastTs`);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(`(${lm})().lastTs`)).toBe(ts);
});
