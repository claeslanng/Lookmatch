import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

declare global {
  interface Window {
    __store: { getState: () => any; setState: (s: any) => void };
    __lastExport?: { blob: Blob; name: string }[];
  }
}

export const fixture = (name: string) => join(process.cwd(), 'tests', 'fixtures', name);

/** Drops a test-fixture image onto the app as "my photo", the same way a user drags one in. */
export async function dropPhoto(page: Page, name: string) {
  const b64 = readFileSync(fixture(name)).toString('base64');
  const before = await page.evaluate(() => window.__store.getState().photos.length);
  await page.evaluate(async ([b64, name]) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${b64}`)).blob();
    const dt = new DataTransfer();
    dt.items.add(new File([blob], name, { type: 'image/jpeg' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: window.innerWidth - 10, clientY: 100 }));
  }, [b64, name]);
  await page.waitForFunction((n) => window.__store.getState().photos.length > n, before);
}

/**
 * Loads a sample reference plus a photo. 'day' and 'night' are synthetic test scenes from
 * tests/fixtures; 'portrait' and 'city' are the app's own sample buttons.
 */
export async function loadSample(page: Page, ref = 'sample-warm-film', photo: 'day' | 'night' | 'portrait' | 'city' = 'day') {
  await page.goto('/?e2e');
  await page.getByTestId(`sample-ref-${ref}`).click();
  await page.waitForFunction(() => !!window.__store.getState().reference);
  if (photo === 'portrait' || photo === 'city') await page.getByTestId(`sample-photo-${photo}`).click();
  else await dropPhoto(page, `photo-${photo}.jpg`);
  await waitForLook(page);
}

export async function waitForLook(page: Page) {
  await page.waitForFunction(() => {
    const s = window.__store.getState();
    const p = s.photos.find((x: any) => x.id === s.activeId);
    return !!s.lut && !!p?.source && !s.lutBusy && !s.referenceBusy;
  });
  await page.waitForTimeout(250);
}

/** Mean RGB of the preview canvas (via a 2D copy; the GL canvas keeps its drawing buffer). */
export async function canvasStats(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid=preview-canvas]') as HTMLCanvasElement;
    const k = document.createElement('canvas');
    k.width = 64;
    k.height = Math.round((64 * c.height) / c.width);
    const x = k.getContext('2d')!;
    x.drawImage(c, 0, 0, k.width, k.height);
    const d = x.getImageData(0, 0, k.width, k.height).data;
    let r = 0, g = 0, b = 0, sat = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]; g += d[i + 1]; b += d[i + 2];
      sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    }
    const n = d.length / 4;
    return { r: r / n, g: g / n, b: b / n, sat: sat / n, pixels: Array.from(d) };
  });
}

export function meanAbsDiff(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) if (i % 4 !== 3) s += Math.abs(a[i] - b[i]);
  return s / ((a.length / 4) * 3);
}

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 1024;

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
