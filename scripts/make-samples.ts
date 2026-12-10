/**
 * Generates the bundled sample images (public/samples):
 *   four graded references + two neutral "my photo" scenes (day and night).
 * Run: npm run samples
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeReference, renderScene, type GradeName } from './scene';

const OUT = join(import.meta.dirname, '..', 'public', 'samples');
mkdirSync(OUT, { recursive: true });
const W = 1600, H = 1067;

async function save(name: string, data: Uint8ClampedArray, w = W, h = H) {
  await sharp(Buffer.from(data.buffer), { raw: { width: w, height: h, channels: 4 } })
    .removeAlpha()
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(join(OUT, name));
  console.log('wrote', name);
}

const grades: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast'];
for (const g of grades) await save(`ref-${g}.jpg`, makeReference(g, W, H));
await save('photo-day.jpg', renderScene(W, H, { seed: 3 }));
await save('photo-night.jpg', renderScene(W, H, { seed: 3, night: true }));
