import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderReference, srgbToLab } from '../../src/engine';
import { canvasStats, expectNoHorizontalOverflow, isMobile, dropPhoto, fixture, loadSample, meanAbsDiff, waitForLook } from './helpers';

test('start screen asks for a photo first, with samples and the reference route', async ({ page }) => {
  await page.goto('/?e2e');
  await expect(page.getByTestId('pick-photos')).toBeVisible();
  await expect(page.getByTestId('pick-reference')).toBeVisible();
  await expect(page.getByTestId('sample-photo-portrait')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // A photo gets a look straight away.
  await page.getByTestId('sample-photo-portrait').click();
  await page.waitForFunction(() => {
    const s = window.__store.getState();
    return s.reference?.id === 'preset-warm-fade' && !!s.lut && !s.lutBusy;
  });
});

test('the last look used is the next photo\'s starting look', async ({ page }) => {
  await loadSample(page, 'sample-ember', 'portrait');
  await page.reload();
  await page.getByTestId('sample-photo-city').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'sample-ember');
});

test('matches a sample and shows palette and tags', async ({ page }) => {
  await loadSample(page);
  if (isMobile(page)) {
    await expect(page.getByTestId('mobile-controls')).toBeVisible();
    await page.getByTestId('open-reference').click();
    await expect(page.getByTestId('sheet-reference').getByTestId('tags')).toContainText('warm');
    await page.keyboard.press('Escape');
  } else {
    await expect(page.getByTestId('side-panel').getByTestId('tags')).toContainText('warm');
    await expect(page.getByTestId('side-panel').getByTestId('palette')).toBeVisible();
  }
  const look = await canvasStats(page);
  expect(look.r + look.g + look.b).toBeGreaterThan(60); // not blank
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `test-results/match-${test.info().project.name}.png` });
});

test('A/B toggle, hold-to-compare and split view', async ({ page }) => {
  await loadSample(page, 'sample-bw-contrast');
  const look = await canvasStats(page);
  expect(look.sat).toBeLessThan(25); // B&W look at 75% intensity

  await page.getByTestId('ab-toggle').click();
  await expect(page.getByTestId('original-badge')).toBeVisible();
  await page.waitForTimeout(150);
  const orig = await canvasStats(page);
  expect(orig.sat).toBeGreaterThan(look.sat + 20);
  await page.getByTestId('ab-toggle').click();
  await expect(page.getByTestId('original-badge')).toBeHidden();

  // Press and hold on the image
  const box = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId('original-badge')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId('original-badge')).toBeHidden();

  // Split view: drag to the far right → (almost) all original
  await page.getByTestId('split-toggle').click();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__store.getState().split)).toBeGreaterThan(0.95);
  await page.waitForTimeout(150);
  const split = await canvasStats(page);
  expect(meanAbsDiff(split.pixels, orig.pixels)).toBeLessThan(4);
});

test('intensity slider: drag shows the value, 0 gives the original', async ({ page }) => {
  await loadSample(page, 'sample-cool-cinematic');
  const slider = page.getByTestId('slider-intensity').filter({ visible: true });
  await slider.scrollIntoViewIfNeeded();
  const b = (await slider.boundingBox())!;
  const y = b.y + b.height / 2;
  // Relative drag (touch-style) works for mouse too after the initial jump; drag fully left.
  await page.mouse.move(b.x + b.width * 0.75, y);
  await page.mouse.down();
  await expect(page.getByTestId('slider-intensity-bubble').filter({ visible: true })).toBeVisible();
  await page.mouse.move(b.x - 50, y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('intensity-value').filter({ visible: true })).toHaveText('0');
  await page.waitForTimeout(150);
  const zero = await canvasStats(page);
  await page.getByTestId('ab-toggle').click();
  await page.waitForTimeout(150);
  const orig = await canvasStats(page);
  expect(meanAbsDiff(zero.pixels, orig.pixels)).toBeLessThan(1.5);
});

test('fine-tune: skin protection toggle rebuilds the look', async ({ page }) => {
  await loadSample(page, 'sample-faded-pastel');
  if (isMobile(page)) await page.getByTestId('open-finetune').click();
  const panel = isMobile(page) ? page.getByTestId('sheet-finetune') : page.getByTestId('side-panel');
  const before = await page.evaluate(() => window.__store.getState().lut);
  await panel.getByTestId('toggle-skin').click();
  await page.waitForFunction((b) => window.__store.getState().lut !== b && !window.__store.getState().lutBusy, before);
  expect(await page.evaluate(() => window.__store.getState().params.skinProtect)).toBe(false);
  await expect(panel.getByTestId('slider-skin')).toBeHidden();
  await panel.getByTestId('toggle-skin').click();
  await expect(panel.getByTestId('slider-skin')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('sample photos: the unedited portrait and city shot load and get the look', async ({ page }) => {
  for (const photo of ['portrait', 'city'] as const) {
    await loadSample(page, 'sample-warm-film', photo);
    const s = await page.evaluate(() => window.__store.getState().photos.map((p: { name: string }) => p.name));
    expect(s).toEqual([`photo-${photo}.jpg`]);
  }
});

test('presets: a portrait and a city preset apply their look from the one look picker, with no Unsplash photo shipped', async ({ page }) => {
  await page.goto('/?e2e');
  await page.getByTestId('sample-photo-portrait').click();
  await page.waitForFunction(() => !!window.__store.getState().reference && !window.__store.getState().referenceBusy);
  await page.getByTestId('strip-preset-soft-mono').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'preset-soft-mono');
  const ref = await page.evaluate(() => {
    const r = window.__store.getState().reference!;
    return { name: r.name, regions: !!r.analysis?.regions, sample: r.analysis?.sample instanceof Float32Array && r.analysis.sample.length };
  });
  expect(ref).toEqual({ name: 'Soft Mono', regions: true, sample: 12288 });
  await waitForLook(page);
  // A black-and-white look leaves the portrait nearly without colour.
  const m = await canvasStats(page);
  expect(Math.max(Math.abs(m.r - m.g), Math.abs(m.g - m.b))).toBeLessThan(6);

  if (isMobile(page)) return;
  const side = page.getByTestId('side-panel');
  // Presets sit in the same picker as everything else, filtered by family.
  await side.getByTestId('family-warm').click();
  await side.getByTestId('strip-preset-golden-hour').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'preset-golden-hour' && !window.__store.getState().lutBusy);
});

test('Subtle looks: a recipe look applies as a fixed LUT, lifting black, and is what the photo is drawn with', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'night');
  await page.getByTestId('look-strip').getByTestId('strip-preset-low-light').click();
  await page.waitForFunction(() => { const s = window.__store.getState(); return s.reference?.id === 'preset-low-light' && !!s.reference.fixedLut && s.lut === s.reference.fixedLut; });
  const ref = await page.evaluate(() => {
    const s = window.__store.getState();
    return { name: s.reference!.name, fixed: !!s.reference!.fixedLut, analysis: !!s.reference!.analysis, adaptive: s.params.adaptive, black: Array.from(s.lut!.data.slice(0, 3)) as number[] };
  });
  expect(ref).toMatchObject({ name: 'Low Light', fixed: true, analysis: false, adaptive: false });
  // Black becomes a lifted, teal-leaning floor (green and blue above red), not 0.
  expect(Math.min(...ref.black)).toBeGreaterThan(0.03);
  expect(ref.black[2]).toBeGreaterThan(ref.black[0]);
  await waitForLook(page);
});

test('night photo: auto exposure keeps it dark, manual override brightens it', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'night');
  const auto = await canvasStats(page);
  expect(await page.evaluate(() => window.__store.getState().exposureUsed)).toBeLessThan(0.2);
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ params: { ...s.params, exposureMatch: 100 } });
  });
  const before = await page.evaluate(() => window.__store.getState().lut);
  // Trigger the rebuild the same way the UI does.
  if (isMobile(page)) await page.getByTestId('open-finetune').click();
  const panel = isMobile(page) ? page.getByTestId('sheet-finetune') : page.getByTestId('side-panel');
  await expect(panel.getByTestId('slider-exposure')).toBeVisible();
  await panel.getByTestId('slider-exposure').focus();
  await page.keyboard.press('End');
  await page.waitForFunction((b) => window.__store.getState().lut !== b && !window.__store.getState().lutBusy, before);
  // The new LUT reaches the canvas on a later frame; a fixed wait sometimes read the old one.
  await expect.poll(async () => { const m = await canvasStats(page); return m.r + m.g + m.b; }, { timeout: 10_000 })
    .toBeGreaterThan((auto.r + auto.g + auto.b) * 1.8);
});

test('export matches the CPU reference render (mean ΔE < 1.5)', async ({ page }) => {
  await loadSample(page, 'sample-cool-cinematic');
  // Deterministic: no grain/bloom (random / not mirrored on the CPU); keep vignette.
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ params: { ...s.params, grain: 0, bloom: 0, vignette: 60, intensity: 85, color: 90, saturation: 80, tone: 100 } });
    // PNG: JPEG artefacts on a detailed real photo (hair, embroidery) would dominate the p99 difference.
    window.__store.setState({ exportFormat: 'png' });
  });
  // The CPU reference applies one LUT to the whole picture, so compare without Smart regions (the
  // day sample has a person in it, whose region LUTs the reference renderer doesn't model).
  if (isMobile(page)) await page.getByTestId('open-finetune').click();
  const panel = isMobile(page) ? page.getByTestId('sheet-finetune') : page.getByTestId('side-panel');
  await panel.getByTestId('toggle-regions').click();
  await page.waitForFunction(() => { const s = window.__store.getState(); return s.params.regions === false && !s.regionLuts && !s.lutBusy; });
  await waitForLook(page);
  if (isMobile(page)) await page.keyboard.press('Escape');
  const download = isMobile(page) ? page.getByTestId('save') : page.getByTestId('export');
  await download.click();
  await page.waitForFunction(() => !!window.__lastExport?.length, null, { timeout: 60_000 });
  const { b64, name } = await page.evaluate(async () => {
    const f = window.__lastExport![0];
    const buf = new Uint8Array(await f.blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { b64: btoa(s), name: f.name };
  });
  expect(name).toBe('photo-day-cool-cinematic.png');
  const exported = await sharp(Buffer.from(b64, 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const src = await sharp(readFileSync(join(process.cwd(), 'tests/fixtures/photo-day.jpg'))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(exported.info.width).toBe(src.info.width); // full resolution
  expect(exported.info.height).toBe(src.info.height);

  const { lut, params } = await page.evaluate(() => {
    const s = window.__store.getState();
    return { lut: { size: s.lut.size, data: Array.from(s.lut.data as Float32Array) }, params: s.params };
  });
  const ref = renderReference({ size: lut.size, data: Float32Array.from(lut.data) }, src.data, src.info.width, src.info.height, {
    intensity: params.intensity / 100, color: params.color / 100, tone: params.tone / 100, saturation: params.saturation / 100, vignette: params.vignette / 100,
  });
  let sum = 0, n = 0;
  const de: number[] = [];
  for (let i = 0; i < ref.length; i += 4 * 7) {
    const a = srgbToLab(ref[i] / 255, ref[i + 1] / 255, ref[i + 2] / 255);
    const b = srgbToLab(exported.data[i] / 255, exported.data[i + 1] / 255, exported.data[i + 2] / 255);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    de.push(d);
    sum += d;
    n++;
  }
  de.sort((x, y) => x - y);
  const mean = sum / n;
  console.log(`export vs CPU reference: mean ΔE ${mean.toFixed(2)}, p99 ${de[Math.floor(n * 0.99)].toFixed(2)}`);
  expect(mean).toBeLessThan(1.5);
  expect(de[Math.floor(n * 0.99)]).toBeLessThan(6);
});

test('batch: add a second photo and export all', async ({ page }) => {
  await loadSample(page, 'sample-warm-film');
  // Add the night scene as a second photo, dropped in like a user would.
  await dropPhoto(page, 'photo-night.jpg');
  await page.waitForFunction(() => window.__store.getState().photos.length === 2);
  await waitForLook(page);
  await expect(page.getByTestId('photo-strip').filter({ visible: true })).toBeVisible();
  if (isMobile(page)) {
    await page.getByTestId('save').click();
    await page.getByRole('button', { name: 'All 2 photos' }).click();
  } else {
    await page.getByTestId('export-all').click();
  }
  await page.waitForFunction(() => window.__lastExport?.length === 2, null, { timeout: 90_000 });
  const names = await page.evaluate(() => window.__lastExport!.map((f) => f.name));
  expect(names).toEqual(['photo-day-warm-film.jpg', 'photo-night-warm-film.jpg']);
});

test('keyboard: 1–4 switch looks, space holds for original', async ({ page }) => {
  test.skip(isMobile(page), 'desktop shortcuts');
  await loadSample(page, 'sample-warm-film');
  await page.keyboard.press('2');
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'sample-cool-cinematic');
  await waitForLook(page);
  await page.keyboard.down('Space');
  await expect(page.getByTestId('original-badge')).toBeVisible();
  await page.keyboard.up('Space');
  await expect(page.getByTestId('original-badge')).toBeHidden();
  await page.keyboard.press('b');
  expect(await page.evaluate(() => window.__store.getState().bypass)).toBe(true);
});

test('mobile layout: big touch targets, controls within the viewport', async ({ page }) => {
  test.skip(!isMobile(page), 'mobile only');
  await loadSample(page);
  const vp = page.viewportSize()!;
  for (const id of ['ab-toggle', 'split-toggle', 'open-finetune', 'open-reference', 'save']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(43.5); // 44 px (sub-pixel rounding)
    expect(b.y + b.height, id).toBeLessThanOrEqual(vp.height);
    expect(b.x + b.width, id).toBeLessThanOrEqual(vp.width);
  }
  await page.getByTestId('open-finetune').click();
  await expect(page.getByTestId('sheet-finetune')).toBeVisible();
  await page.screenshot({ path: 'test-results/finetune-iphone.png' });
});

test('bars in my photo stay untouched; only the picture gets the look', async ({ page }) => {
  await loadSample(page, 'sample-faded-pastel', 'day');
  // Drop a letterboxed version of the day sample (black bars top and bottom).
  const dayB64 = readFileSync(fixture('photo-day.jpg')).toString('base64');
  await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height + 400;
    const x = c.getContext('2d')!;
    x.fillStyle = '#000';
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 200);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'letterboxed.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: window.innerWidth - 10, clientY: 300, bubbles: true, cancelable: true }));
  }, dayB64);
  await page.waitForFunction(() => window.__store.getState().photos.length === 2);
  await page.evaluate(() => {
    const s = window.__store.getState();
    window.__store.setState({ activeId: s.photos[1].id, params: { ...s.params, intensity: 100 } });
  });
  await waitForLook(page);
  const content = await page.evaluate(() => window.__store.getState().photos[1].content);
  expect(content[1]).toBeGreaterThan(0.1);
  expect(content[3]).toBeLessThan(0.85);

  await page.evaluate(() => (window.__lastExport = undefined));
  if (isMobile(page)) {
    await page.getByTestId('save').click();
    await page.getByRole('button', { name: 'This photo' }).click(); // two photos: it asks which
  } else await page.getByTestId('export').click();
  await page.waitForFunction(() => !!window.__lastExport?.length, null, { timeout: 60_000 });
  const r = await page.evaluate(async () => {
    const bmp = await createImageBitmap(window.__lastExport![0].blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const x = c.getContext('2d')!;
    x.drawImage(bmp, 0, 0);
    const mean = (y: number, h: number) => {
      const d = x.getImageData(0, y, bmp.width, h).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
      return s / (d.length / 4) / 3;
    };
    return { top: mean(0, 190), bottom: mean(bmp.height - 190, 190), h: bmp.height };
  });
  // A faded look lifts blacks inside the picture, but the bars stay black.
  expect(r.top).toBeLessThan(3);
  expect(r.bottom).toBeLessThan(3);
});
