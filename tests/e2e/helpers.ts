import { expect, type Page } from '@playwright/test';

declare global {
  interface Window {
    __store: { getState: () => any; setState: (s: any) => void };
    __lastExport?: { blob: Blob; name: string }[];
  }
}

export async function loadSample(page: Page, ref = 'sample-warm-film', photo: 'day' | 'night' = 'day') {
  await page.goto('/?e2e');
  await page.getByTestId(`sample-ref-${ref}`).click();
  await page.waitForFunction(() => !!window.__store.getState().reference);
  await page.getByTestId(`sample-photo-${photo}`).click();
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
