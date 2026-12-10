import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { splashLinks } from './scripts/pwa-assets';

// `npm run dev:https` serves over HTTPS with a self-signed certificate, so the camera works
// when you open the dev server from a phone on the same Wi-Fi (browsers only allow the camera
// on https:// or localhost).
const https = process.env.HTTPS === '1';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(https ? [basicSsl()] : []),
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
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,webmanifest}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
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
