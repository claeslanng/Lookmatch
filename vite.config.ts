import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` serves over HTTPS with a self-signed certificate, so the camera works
// when you open the dev server from a phone on the same Wi-Fi (browsers only allow the camera
// on https:// or localhost).
const https = process.env.HTTPS === '1';

export default defineConfig({
  plugins: [react(), tailwindcss(), ...(https ? [basicSsl()] : [])],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1600 },
  server: { host: true },
  preview: { host: true },
});
