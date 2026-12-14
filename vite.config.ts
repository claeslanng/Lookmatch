import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { splashLinks } from './scripts/pwa-assets';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Serve MediaPipe's WebAssembly runtime from our own origin (dev) and copy it into the build,
 * so person detection works offline and never calls a CDN. Only the two variants the loader
 * picks from (SIMD and no-SIMD) are included.
 */
function mediapipeWasm(): Plugin {
  const dir = join(dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision')), 'wasm');
  const files = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm'];
  return {
    name: 'lookmatch-mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/^\/mediapipe\/([\w.]+)$/);
        if (!m || !files.includes(m[1])) return next();
        res.setHeader('Content-Type', m[1].endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(join(dir, m[1])));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `mediapipe/${f}`, source: readFileSync(join(dir, f)) });
    },
  };
}

// `npm run dev:https` serves over HTTPS with a self-signed certificate, so the camera works
// when you open the dev server from a phone on the same Wi-Fi (browsers only allow the camera
// on https:// or localhost).
const https = process.env.HTTPS === '1';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(https ? [basicSsl()] : []),
    mediapipeWasm(),
    {
      name: 'lookmatch-ios-splash',
      transformIndexHtml: (html) => html.replace('<!-- ios-splash -->', splashLinks()),
    },
    VitePWA({
      // We show our own "update available" toast (see src/pwa.ts).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/*.png', 'splash/*.png', 'samples/*.jpg'],
      manifest: {
        id: '/',
        name: 'Lookmatch',
        short_name: 'Lookmatch',
        description: 'Copy the look of any photo onto your own photos and live camera. Runs entirely on your device.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['photo', 'graphics'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Everything the app needs offline, including the lazily loaded HEIC decoder and the samples.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,json,webmanifest}'],
        // Person detection (~27 MB) is fetched the first time it's used, then cached for offline.
        globIgnores: ['mediapipe/**', 'models/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/mediapipe/') || url.pathname.startsWith('/models/'),
            handler: 'CacheFirst',
            options: { cacheName: 'lookmatch-segmentation', expiration: { maxEntries: 8 } },
          },
        ],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1600 },
  server: { host: true },
  preview: { host: true },
});
