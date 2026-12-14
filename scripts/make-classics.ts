/**
 * Builds the "Classics" presets: well-known grading styles (orange & teal, bleach bypass, cross
 * process…), made by hand-grading our own sample photos (scripts/classics-grade.py writes them to
 * a folder), then shipped like every other preset: the colour analysis as public/presets/<id>.json
 * and a thumbnail of photo-portrait.jpg in that look as <id>.jpg.
 * Run: python3 scripts/classics-grade.py /tmp/classics && npx tsx scripts/make-classics.ts /tmp/classics
 */
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeReference } from '../src/engine/analyze';
import { buildPortableLut, defaultParamsFor } from '../src/engine/look';
import { applyLutRGBA } from '../src/engine/lut';

const IDS = ['orange-teal', 'muted-cinematic', 'bleach-bypass', 'golden-film', 'emerald-film', 'matte-film', 'cross-process', 'pine-shadow', 'highland', 'golden-ridge', 'stage-teal', 'high-key-mono', 'storm-blue', 'autumn-ember', 'sunset-glow', 'dark-contrast'];
const dir = process.argv[2] ?? '/tmp/classics';
const OUT = join(import.meta.dirname, '..', 'public', 'presets');

/** Inverse of decode() in src/presets.ts: typed arrays as base64 int16, scaled by 100. */
function encode(v: unknown): unknown {
  if (v instanceof Float32Array || v instanceof Float64Array || v instanceof Uint32Array || v instanceof Int32Array) {
    const ints = Int16Array.from(v, (x) => Math.max(-32768, Math.min(32767, Math.round(x * 100))));
    return { q: Buffer.from(ints.buffer).toString('base64') };
  }
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return typeof v === 'number' ? Math.round(v * 10000) / 10000 : v;
}

async function rgba(file: string, resize?: { width: number; height: number }) {
  let img = sharp(file).ensureAlpha();
  if (resize) img = img.resize({ ...resize, fit: 'cover' });
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

const portrait = await rgba(join(import.meta.dirname, '..', 'public', 'samples', 'photo-portrait.jpg'), { width: 320, height: 480 });
for (const id of IDS) {
  const analysis = analyzeReference(await rgba(join(dir, `${id}.png`)));
  writeFileSync(join(OUT, `${id}.json`), JSON.stringify(encode(analysis)));
  const params = defaultParamsFor(analysis);
  const out = applyLutRGBA(buildPortableLut(analysis, params), portrait.data, (params.intensity || 75) / 100);
  await sharp(Buffer.from(out.buffer), { raw: { width: portrait.width, height: portrait.height, channels: 4 } }).removeAlpha().jpeg({ quality: 82, mozjpeg: true }).toFile(join(OUT, `${id}.jpg`));
  console.log('wrote', id);
}
