/**
 * Generates the two neutral synthetic scenes (tests/fixtures, day and night) the e2e tests use as "my photo".
 * The bundled samples in public/samples are all real photos now (public/samples/CREDITS.md), so they aren't generated.
 * The graded synthetic references can still be written to tests/fixtures for experiments:
 * Run: npm run samples                  (the two fixtures)
 *      npm run samples -- ember evergreen  (also those graded references, as tests/fixtures/ref-<name>.jpg)
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeReference, renderScene, type GradeName } from './scene';

const W = 1600, H = 1067;

const FIXTURES = join(import.meta.dirname, '..', 'tests', 'fixtures');
mkdirSync(FIXTURES, { recursive: true });

async function save(name: string, data: Uint8ClampedArray, w = W, h = H, dir = FIXTURES) {
  await sharp(Buffer.from(data.buffer), { raw: { width: w, height: h, channels: 4 } })
    .removeAlpha()
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(join(dir, name));
  console.log('wrote', name);
}

const grades: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast', 'ember', 'evergreen', 'teal-night', 'bright-airy'];
const only = process.argv.slice(2);
for (const g of grades) if (only.includes(g)) await save(`ref-${g}.jpg`, makeReference(g, W, H));
if (!only.length) {
  await save('photo-day.jpg', renderScene(W, H, { seed: 3 }));
  await save('photo-night.jpg', renderScene(W, H, { seed: 3, night: true }));
}
