import { expect, test } from '@playwright/test';

test('installable: manifest, icons and iOS tags', async ({ page, request }) => {
  await page.goto('/');
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Lookmatch', display: 'standalone', start_url: '/', background_color: '#000000' });
  const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ':' + i.purpose : ''}`);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512', '512x512:maskable']));
  for (const i of manifest.icons) expect((await request.get(i.src)).status()).toBe(200);

  const head = await page.evaluate(() => ({
    touchIcon: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'),
    splash: [...document.querySelectorAll('link[rel=apple-touch-startup-image]')].map((l) => l.getAttribute('href')!),
    capable: document.querySelector('meta[name=apple-mobile-web-app-capable]')?.getAttribute('content'),
  }));
  expect(head.capable).toBe('yes');
  expect((await request.get(head.touchIcon!)).status()).toBe(200);
  expect(head.splash.length).toBeGreaterThanOrEqual(12);
  // iPhone 15 / 16: 1179×2556
  expect(head.splash).toContain('/splash/launch-1179x2556.png');
  for (const s of head.splash) expect((await request.get(s)).status(), s).toBe(200);
});

test('works offline once loaded: samples, analysis and the look', async ({ page, context }) => {
  await page.goto('/?e2e');
  // Wait for the service worker to finish precaching and take control.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // The "works offline" toast was shown once (and remembered).
  await page.waitForFunction(() => localStorage.getItem('lookmatch.offline-ready') === '1');

  await context.setOffline(true);
  await page.reload();
  await page.getByTestId('sample-ref-sample-warm-film').click();
  await page.waitForFunction(() => !!window.__store.getState().reference);
  await page.getByTestId('sample-photo-portrait').click();
  await page.waitForFunction(() => {
    const s = window.__store.getState();
    return !!s.lut && !s.lutBusy && s.photos.length === 1;
  });
  // The engine worker and the lazily-loaded JPEG encoder come from the cache too.
  const ok = await page.evaluate(async () => {
    const r = await fetch('/samples/ref-faded-pastel.jpg');
    return r.ok;
  });
  expect(ok).toBe(true);
  await context.setOffline(false);
});
