/**
 * Generates the bundled sample images (public/samples):
 *   eight graded references (one or more per look family).
 *   The "my photo" samples are real photos (public/samples/CREDITS.md), so they aren't generated.
 *   Also the two neutral synthetic scenes (tests/fixtures, day and night) the e2e tests use as "my photo".
 * Run: npm run samples            (everything)
 *      npm run samples -- ember   (only the named references)
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeReference, renderScene, type GradeName } from './scene';

const OUT = join(import.meta.dirname, '..', 'public', 'samples');
mkdirSync(OUT, { recursive: true });
const W = 1600, H = 1067;

const FIXTURES = join(import.meta.dirname, '..', 'tests', 'fixtures');
mkdirSync(FIXTURES, { recursive: true });

async function save(name: string, data: Uint8ClampedArray, w = W, h = H, dir = OUT) {
  await sharp(Buffer.from(data.buffer), { raw: { width: w, height: h, channels: 4 } })
    .removeAlpha()
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(join(dir, name));
  console.log('wrote', name);
}

const grades: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast', 'ember', 'evergreen', 'teal-night', 'bright-airy'];
const only = process.argv.slice(2);
for (const g of grades) if (!only.length || only.includes(g)) await save(`ref-${g}.jpg`, makeReference(g, W, H));
if (!only.length) {
  await save('photo-day.jpg', renderScene(W, H, { seed: 3 }), W, H, FIXTURES);
  await save('photo-night.jpg', renderScene(W, H, { seed: 3, night: true }), W, H, FIXTURES);
}
