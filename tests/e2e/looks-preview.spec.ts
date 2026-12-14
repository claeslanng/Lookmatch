import { expect, test } from '@playwright/test';
import { isMobile, loadSample, waitForLook } from './helpers';

/** Mean RGB of an <img> (a data URL tile). */
async function tileMean(page: import('@playwright/test').Page, selector: string) {
  return page.evaluate(async (sel) => {
    const img = document.querySelector(`${sel} img`) as HTMLImageElement;
    await img.decode();
    const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const m = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
    return m.map((v) => v / (d.length / 4));
  }, selector);
}

test('the look picker previews every look on my photo', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'day');
  const strip = 'look-strip';
  const tile = (id: string) => `[data-testid=${strip}] [data-testid=strip-sample-${id}]`;
  for (const id of ['sample-bw-contrast', 'sample-ember', 'sample-evergreen']) {
    await expect(page.locator(tile(id))).toHaveAttribute('data-preview', 'ready', { timeout: 60_000 });
  }
  // The B&W preview is nearly grey (75% intensity keeps a hint of colour); Ember is warmer than
  // Evergreen; Evergreen is greener than Ember.
  const bw = await tileMean(page, tile('sample-bw-contrast'));
  expect(Math.max(...bw) - Math.min(...bw)).toBeLessThan(10);
  const ember = await tileMean(page, tile('sample-ember'));
  const green = await tileMean(page, tile('sample-evergreen'));
  expect(ember[0] - ember[2]).toBeGreaterThan(green[0] - green[2]);
  expect(green[1] - green[0]).toBeGreaterThan(ember[1] - ember[0]);

  // Tapping a tile picks that look.
  await page.locator(tile('sample-ember')).click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'sample-ember');
});

test('family chips narrow the looks', async ({ page }) => {
  test.skip(isMobile(page), 'chips live in the reference panel on desktop');
  await loadSample(page, 'sample-warm-film', 'day');
  const strip = page.getByTestId('look-strip');
  await expect(strip.locator('[data-testid^=strip-sample-]')).toHaveCount(8);
  await page.getByTestId('family-nature').click();
  await expect(strip.locator('[data-testid^=strip-sample-]')).toHaveCount(1);
  await expect(strip.getByTestId('strip-sample-sample-evergreen')).toBeVisible();
  await page.getByTestId('family-mono').click();
  await expect(strip.getByTestId('strip-sample-sample-bw-contrast')).toBeVisible();
  await expect(strip.locator('[data-testid^=strip-sample-]')).toHaveCount(1);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(strip.locator('[data-testid^=strip-sample-]')).toHaveCount(8);
});

test('match the other photos to one of mine', async ({ page }) => {
  test.skip(isMobile(page), 'same action on both; the desktop panel shows the photo list');
  await loadSample(page, 'sample-cool-cinematic', 'day');
  await page.evaluate(async () => {
    const r = await fetch('/samples/photo-night.jpg');
    const file = new File([await r.blob()], 'photo-night.jpg', { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(file);
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: window.innerWidth - 10, clientY: 100 }));
  });
  await page.waitForFunction(() => window.__store.getState().photos.length === 2);
  await page.getByTestId('photo-as-reference').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id?.startsWith('photo-ref-'));
  const active = await page.evaluate(() => {
    const s = window.__store.getState();
    return s.photos.find((p: any) => p.id === s.activeId).name.replace(/\.[^.]+$/, '');
  });
  await expect(page.getByTestId('reference-name')).toHaveText(active);
  await expect(page.getByTestId('photo-as-reference')).toBeDisabled();
  await waitForLook(page);
});

test('the category of the look on screen is highlighted', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'day');
  const strip = page.getByTestId('look-strip');
  await expect(page.getByTestId('family-warm')).toHaveAttribute('data-current', 'true');
  await strip.getByTestId('strip-preset-noir').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'preset-noir');
  await expect(page.getByTestId('family-mono')).toHaveAttribute('data-current', 'true');
  await expect(page.getByTestId('family-warm')).toHaveAttribute('data-current', 'false');
  await expect(page.getByTestId('family-mono')).toBeInViewport();
});

test('the chosen look is centred in the strip', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'day');
  const strip = page.getByTestId('look-strip');
  const tiles = strip.locator('[data-preview]');
  const n = await tiles.count();
  const mid = tiles.nth(Math.floor(n / 2));
  await mid.click();
  const offset = async () => page.waitForFunction(() => {
    const row = document.querySelector('[data-testid=look-strip]')!;
    const el = row.querySelector('[data-preview][aria-pressed=true]');
    if (!el) return null;
    const r = row.getBoundingClientRect(), e = el.getBoundingClientRect();
    const d = Math.abs(e.left + e.width / 2 - (r.left + r.width / 2));
    return d < 4 ? d : null;
  }, null, { timeout: 5000 });
  await offset();
  // The first look can't be centred: the strip just stays at its start.
  await tiles.first().click();
  await page.waitForFunction(() => document.querySelector('[data-testid=look-strip]')!.scrollLeft === 0);

  // The look browser opens with the chosen look in view.
  if (isMobile(page)) {
    await tiles.last().click();
    await page.getByTestId('open-reference').click();
    await expect(page.getByTestId('look-browser').locator('[data-preview][aria-pressed=true]').last()).toBeInViewport();
  }
});

test('every built-in look starts at 75% strength', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'day');
  await page.evaluate(() => window.__store.setState({ params: { ...window.__store.getState().params, intensity: 30 } }));
  await page.getByTestId('look-strip').getByTestId('strip-preset-noir').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'preset-noir');
  expect(await page.evaluate(() => window.__store.getState().params.intensity)).toBe(75);
});

test('the Looks tab shows sharper examples than the editor strip', async ({ page }) => {
  await loadSample(page, 'sample-warm-film', 'portrait');
  await page.getByRole('button', { name: 'Looks' }).last().click();
  await page.getByText(/Built-in/).first().click();
  const tile = page.getByTestId('library-preset-orange-teal').locator('img');
  await expect.poll(async () => tile.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 30000 }).toBeGreaterThan(200);
  // The editor's strip keeps its small, fast tiles.
  await page.getByRole('button', { name: 'Edit' }).last().click();
  const small = page.getByTestId('look-strip').locator('[data-preview=ready] img').first();
  expect(await small.evaluate((img: HTMLImageElement) => Math.max(img.naturalWidth, img.naturalHeight))).toBeLessThanOrEqual(128);
});
