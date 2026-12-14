/**
 * Generates the bundled sample images (public/samples):
 *   eight graded references (one or more per look family).
 *   The "my photo" samples (day and night) are real photos (public/samples/CREDITS.md), so they aren't generated.
 * Run: npm run samples            (everything)
 *      npm run samples -- ember   (only the named references)
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeReference, type GradeName } from './scene';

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

const grades: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast', 'ember', 'evergreen', 'teal-night', 'bright-airy'];
const only = process.argv.slice(2);
for (const g of grades) if (!only.length || only.includes(g)) await save(`ref-${g}.jpg`, makeReference(g, W, H));
