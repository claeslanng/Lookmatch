/**
 * Generates the app icons, favicon and iOS launch screens into public/.
 * Run with: npm run icons
 */
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SPLASH, splashName } from './pwa-assets';

const out = new URL('../public/', import.meta.url).pathname;
mkdirSync(out + 'icons', { recursive: true });
mkdirSync(out + 'splash', { recursive: true });

/**
 * The mark: a lens split down the middle, original (grey) on the left, the look (warm gradient)
 * on the right — the before/after the app is about. `pad` shrinks it for maskable icons.
 */
function mark(size: number, opts: { bg: boolean; pad?: number; radius?: number }) {
  const s = size, c = s / 2, r = (s / 2) * (1 - (opts.pad ?? 0.24));
  const ring = Math.max(1, s * 0.035);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs>
    <linearGradient id="look" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffcf6e"/><stop offset="0.55" stop-color="#f08a4b"/><stop offset="1" stop-color="#3b8f9a"/>
    </linearGradient>
    <linearGradient id="orig" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9a9a9a"/><stop offset="1" stop-color="#4a4a4a"/>
    </linearGradient>
    <clipPath id="lens"><circle cx="${c}" cy="${c}" r="${r}"/></clipPath>
  </defs>
  ${opts.bg ? `<rect width="${s}" height="${s}" rx="${opts.radius ?? 0}" fill="#0b0b0c"/>` : ''}
  <g clip-path="url(#lens)">
    <rect x="${c - r}" y="${c - r}" width="${r}" height="${2 * r}" fill="url(#orig)"/>
    <rect x="${c}" y="${c - r}" width="${r}" height="${2 * r}" fill="url(#look)"/>
  </g>
  <circle cx="${c}" cy="${c}" r="${r - ring / 2}" fill="none" stroke="#fff" stroke-opacity="0.92" stroke-width="${ring}"/>
  <line x1="${c}" y1="${c - r + ring}" x2="${c}" y2="${c + r - ring}" stroke="#fff" stroke-width="${ring * 0.7}"/>
</svg>`;
}

const png = (svg: string, file: string) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out + file);

await png(mark(192, { bg: true, radius: 0 }), 'icons/icon-192.png');
await png(mark(512, { bg: true, radius: 0 }), 'icons/icon-512.png');
// Maskable: the platform crops to its own shape; keep the mark inside the 80% safe zone.
await png(mark(512, { bg: true, pad: 0.4 }), 'icons/maskable-512.png');
// iOS rounds the corners itself and doesn't like transparency.
await png(mark(180, { bg: true }), 'icons/apple-touch-icon.png');
await png(mark(32, { bg: true, radius: 7, pad: 0.14 }), 'icons/favicon-32.png');
writeFileSync(out + 'favicon.svg', mark(64, { bg: true, radius: 14, pad: 0.14 }));

// Launch screens: the mark centred on black, like the app's first frame.
for (const [w, h, d] of SPLASH) {
  const W = w * d, H = h * d, m = Math.round(Math.min(W, H) * 0.28);
  const icon = await sharp(Buffer.from(mark(m, { bg: false, pad: 0 }))).png().toBuffer();
  await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
    .composite([{ input: icon, left: Math.round((W - m) / 2), top: Math.round((H - m) / 2 - H * 0.04) }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(out + splashName(w, h, d));
}
console.log(`icons and ${SPLASH.length} launch screens written to public/`);
