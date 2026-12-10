/**
 * Renders a contact sheet of the engine's output (CPU, LUT only — no grain/vignette passes):
 * row 1: references; row 2: day photo matched (adaptive); row 3: night photo matched (auto exposure).
 * Usage: npx tsx scripts/preview-transfer.ts <out.png>
 */
import sharp from 'sharp';
import { analyzeReference, analyzeSource, applyLutRGBA, buildLut } from '../src/engine';
import { makeReference, renderScene, type GradeName } from './scene';

const W = 480, H = 320;
const grades: GradeName[] = ['warm-film', 'cool-cinematic', 'faded-pastel', 'bw-contrast'];
const day = renderScene(W, H, { seed: 3 });
const night = renderScene(W, H, { seed: 3, night: true });
const tiles: Buffer[] = [];
const refs = grades.map((g) => makeReference(g, W, H));
const analyses = refs.map((r) => analyzeReference({ data: r, width: W, height: H }));
const sDay = analyzeSource({ data: day, width: W, height: H });
const sNight = analyzeSource({ data: night, width: W, height: H });
const rows: Uint8ClampedArray[][] = [refs, [], []];
for (const a of analyses) {
  rows[1].push(applyLutRGBA(buildLut(sDay, a, { sot: 0.6, skin: 0.7 }).lut, day));
  rows[2].push(applyLutRGBA(buildLut(sNight, a, { sot: 0.6, skin: 0.7 }).lut, night));
}
for (const row of rows) for (const d of row) tiles.push(await sharp(Buffer.from(d.buffer), { raw: { width: W, height: H, channels: 4 } }).png().toBuffer());
await sharp({ create: { width: W * 4, height: H * 3, channels: 3, background: '#000' } })
  .composite(tiles.map((input, i) => ({ input, left: (i % 4) * W, top: Math.floor(i / 4) * H })))
  .jpeg({ quality: 85 })
  .toFile(process.argv[2] ?? 'transfer-preview.jpg');
