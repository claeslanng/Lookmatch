/**
 * Thumbnails for the Subtle looks (src/recipes.ts): our portrait sample in each look, at the 75%
 * strength every built-in look starts at, as public/presets/<id>.jpg. The looks themselves are built
 * in the app from the recipe, so nothing else is shipped.
 * Run: npx tsx scripts/make-recipes.ts
 */
import sharp from 'sharp';
import { join } from 'node:path';
import { applyLutRGBA } from '../src/engine/lut';
import { buildRecipeLut } from '../src/engine/recipe';
import { RECIPES } from '../src/recipes';

const OUT = join(import.meta.dirname, '..', 'public', 'presets');
const { data, info } = await sharp(join(import.meta.dirname, '..', 'public', 'samples', 'photo-portrait.jpg'))
  .resize({ width: 320, height: 480, fit: 'cover' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
for (const [id, recipe] of Object.entries(RECIPES)) {
  const out = applyLutRGBA(buildRecipeLut(recipe), data, 0.75);
  await sharp(Buffer.from(out.buffer), { raw: { width: info.width, height: info.height, channels: 4 } }).removeAlpha().jpeg({ quality: 82, mozjpeg: true }).toFile(join(OUT, `${id}.jpg`));
  console.log('wrote', id);
}
