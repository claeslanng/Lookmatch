import { expect, test, type Page } from '@playwright/test';
import { parseCube } from '../../src/engine/cube';
import { canvasStats, expectNoHorizontalOverflow, isMobile, loadSample, meanAbsDiff, waitForLook } from './helpers';

const vis = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function saveLook(page: Page, name: string) {
  await vis(page, 'save-look').click();
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('name-confirm').click();
  await expect(page.getByTestId('toast')).toContainText(`Saved “${name}”`);
  await expect(vis(page, 'save-look')).toHaveText('Saved ✓');
}

async function openLibrary(page: Page) {
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('library')).toBeVisible();
}

const names = (page: Page) => page.getByTestId('look-name').allTextContents();

test('save looks, persist across reloads, rename, reorder, delete with undo', async ({ page }) => {
  await loadSample(page, 'sample-warm-film');
  await saveLook(page, 'Golden hour');
  // Switch reference via the visible sample button and save a second look.
  await page.evaluate(() => (window as any).__store.setState({ sheet: null }));
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const r = await fetch('/samples/ref-cool-cinematic.jpg');
    const f = new File([await r.blob()], 'ref-cool-cinematic.jpg', { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(f);
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: 5, clientY: 100 }));
  });
  await page.waitForFunction(() => (window as any).__store.getState().reference?.name === 'ref-cool-cinematic');
  await waitForLook(page);
  await saveLook(page, 'Teal night');

  await openLibrary(page);
  expect(await names(page)).toEqual(['Golden hour', 'Teal night']);
  await expectNoHorizontalOverflow(page);

  // Persisted in IndexedDB
  await page.reload();
  await openLibrary(page);
  await expect(page.getByTestId('look-row')).toHaveCount(2);
  expect(await names(page)).toEqual(['Golden hour', 'Teal night']);

  // Rename
  await page.getByTestId('look-menu').nth(1).click();
  await page.getByTestId('look-rename').click();
  await page.getByTestId('name-input').fill('Blue hour');
  await page.getByTestId('name-confirm').click();
  await expect(page.getByTestId('look-name').nth(1)).toHaveText('Blue hour');

  // Reorder: drag the second row's handle above the first (from the top of the list: clicking the
  // ⋯ menu may have scrolled it on a phone, now that the samples make the page longer)
  await page.getByTestId('library').evaluate((el) => el.scrollTo(0, 0));
  await page.getByTestId('reorder').click();
  const handle = page.getByTestId('drag-handle').nth(1);
  const hb = (await handle.boundingBox())!;
  const rowH = (await page.getByTestId('look-row').first().boundingBox())!.height;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - rowH - 10, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('look-name').first()).toHaveText('Blue hour');
  // Wait for the new order to reach IndexedDB before reloading.
  await expect.poll(() => storedOrder(page)).toEqual(['Blue hour', 'Golden hour']);
  await page.getByTestId('reorder').click();
  await page.reload();
  await openLibrary(page);
  expect(await names(page)).toEqual(['Blue hour', 'Golden hour']);

  // Delete with undo
  await page.getByTestId('look-menu').first().click();
  await page.getByTestId('look-delete').click();
  await expect(page.getByTestId('look-row')).toHaveCount(1);
  await page.getByTestId('toast-action').click();
  await expect(page.getByTestId('look-row')).toHaveCount(2);
  await page.reload();
  await openLibrary(page);
  await expect(page.getByTestId('look-row')).toHaveCount(2);

  // Delete for real
  await page.getByTestId('look-menu').first().click();
  await page.getByTestId('look-delete').click();
  await expect(page.getByTestId('look-row')).toHaveCount(1);
  await page.reload();
  await openLibrary(page);
  expect(await names(page)).toEqual(['Golden hour']);
});

test('saved looks restore their settings; changes offer "Update look"', async ({ page }) => {
  await loadSample(page, 'sample-faded-pastel');
  await page.evaluate(() => {
    const s = (window as any).__store.getState();
    (window as any).__store.setState({ params: { ...s.params, intensity: 40, vignette: 0 } });
  });
  await saveLook(page, 'Soft');
  await page.evaluate(() => {
    const s = (window as any).__store.getState();
    (window as any).__store.setState({ params: { ...s.params, intensity: 90 } });
  });
  await expect(vis(page, 'save-look')).toHaveText('Update look');
  await vis(page, 'save-look').click();
  await expect(page.getByTestId('toast')).toContainText('Updated “Soft”');

  // Load another reference, then come back to the saved look from the library.
  await page.evaluate(() => {
    const s = (window as any).__store.getState();
    (window as any).__store.setState({ params: { ...s.params, intensity: 10 } });
  });
  await openLibrary(page);
  await page.getByTestId('look-open').first().click();
  await expect(page.getByTestId('tab-match')).toHaveAttribute('aria-current', 'page');
  await waitForLook(page);
  expect(await page.evaluate(() => (window as any).__store.getState().params.intensity)).toBe(90);
  expect(await page.evaluate(() => (window as any).__store.getState().params.vignette)).toBe(0);
});

test('.cube export → import round-trips and renders identically', async ({ page }) => {
  await loadSample(page, 'sample-cool-cinematic');
  // Compare against the portable LUT (what .cube exports), not the adaptive one.
  await page.evaluate(() => {
    const s = (window as any).__store.getState();
    (window as any).__store.setState({ params: { ...s.params, adaptive: false, grain: 0, bloom: 0, vignette: 0, intensity: 100 } });
  });
  await saveLook(page, 'Cinema');
  await openLibrary(page);
  await page.getByTestId('look-open').first().click();
  await waitForLook(page);
  const original = await canvasStats(page);

  await openLibrary(page);
  await page.getByTestId('look-menu').first().click();
  await page.getByTestId('look-export-cube').click();
  await page.waitForFunction(() => !!(window as any).__lastCube);
  const cube = await page.evaluate(() => (window as any).__lastCube as { name: string; text: string });
  expect(cube.name).toBe('Cinema.cube');
  const parsed = parseCube(cube.text).lut;
  const stored = await page.evaluate(() => Array.from((window as any).__store.getState().looks[0].lut.data as Float32Array));
  let maxErr = 0;
  for (let i = 0; i < stored.length; i++) maxErr = Math.max(maxErr, Math.abs(parsed.data[i] - stored[i]));
  expect(maxErr).toBeLessThan(1e-6);

  // Re-import it
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-cube').click();
  await (await chooser).setFiles({ name: 'Cinema.cube', mimeType: 'text/plain', buffer: Buffer.from(cube.text) });
  // Importing adds it to the library and opens it in Match
  await page.waitForFunction(() => (window as any).__store.getState().looks.length === 2);
  await page.waitForFunction(() => (window as any).__store.getState().reference?.fixedLut);
  await expect(page.getByTestId('tab-match')).toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => {
    const s = (window as any).__store.getState();
    (window as any).__store.setState({ params: { ...s.params, grain: 0, bloom: 0, vignette: 0, intensity: 100 } });
  });
  await waitForLook(page);
  const imported = await canvasStats(page);
  expect(meanAbsDiff(imported.pixels, original.pixels)).toBeLessThan(1);

  // Fine-tune hides the controls an imported LUT can't support
  if (isMobile(page)) await page.getByTestId('open-finetune').click();
  await expect(vis(page, 'toggle-skin')).toHaveCount(0);
});

test('keyboard 1–9 switches between saved looks', async ({ page }) => {
  test.skip(isMobile(page), 'desktop shortcuts');
  await loadSample(page, 'sample-warm-film');
  await saveLook(page, 'One');
  await page.keyboard.press('3'); // no third saved look → samples are not used once looks exist
  await page.keyboard.press('2'); // nothing
  await page.keyboard.press('1');
  await waitForLook(page);
  expect(await page.evaluate(() => (window as any).__store.getState().reference.name)).toBe('One');
});

test('library on a phone: big targets, nothing overflows', async ({ page }) => {
  test.skip(!isMobile(page), 'mobile only');
  await loadSample(page);
  await saveLook(page, 'Phone look');
  await openLibrary(page);
  for (const id of ['look-menu', 'look-open', 'import-cube']) {
    const b = (await page.getByTestId(id).first().boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(43.5); // 44 px (sub-pixel rounding)
  }
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'test-results/library-iphone.png' });
});

/** Look names in IndexedDB, sorted by their saved order. */
function storedOrder(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('lookmatch');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction('looks').objectStore('looks').getAll();
          all.onsuccess = () => {
            req.result.close();
            resolve((all.result as { name: string; order: number }[]).sort((a, b) => a.order - b.order).map((l) => l.name));
          };
        };
      }),
  );
}

test('star favourite looks: they come first, and stay starred after a reload', async ({ page }) => {
  await loadSample(page);
  const strip = page.getByTestId('look-strip');
  // The look on screen shows its star in the strip; starring it moves it to the front.
  await strip.getByTestId('strip-preset-noir').click();
  await page.waitForFunction(() => window.__store.getState().reference?.id === 'preset-noir');
  await strip.getByTestId('fav-preset-noir').click();
  await expect(strip.getByTestId('fav-preset-noir')).toHaveAttribute('aria-pressed', 'true');
  await expect(strip.locator('button[data-testid^=strip-]').first()).toHaveAttribute('data-testid', 'strip-preset-noir');
  // The Favourites chip narrows the strip to starred looks.
  await page.getByTestId('family-fav').click();
  await expect(strip.locator('button[data-testid^=strip-]')).toHaveCount(1);
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lookmatch.favourites') ?? '[]'))).toEqual(['preset-noir']);
  await openLibrary(page);
  await page.getByTestId('looks-built-in').click();
  await expect(page.getByTestId('library-favourites').getByTestId('library-fav-preset-noir')).toBeVisible();
  // Unstar it again.
  await page.getByTestId('library-favourites').getByTestId('fav-preset-noir').click();
  await expect(page.getByTestId('library-favourites')).toHaveCount(0);
});

test('copy a look from an image in Looks saves it to Mine, and Edit can delete it', async ({ page }) => {
  await page.goto('/?e2e');
  await openLibrary(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('library-copy').click();
  await (await chooser).setFiles('public/samples/ref-evergreen.jpg');
  await expect(page.getByTestId('look-name')).toHaveText(['ref-evergreen']);
  await expect(page.getByTestId('looks-mine')).toHaveText('Mine · 1');
  await page.getByTestId('reorder').click(); // "Edit"
  await page.getByTestId('look-row-delete').click();
  await expect(page.getByTestId('look-row')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('Deleted');
  await expect.poll(() => storedOrder(page)).toEqual([]);
});
