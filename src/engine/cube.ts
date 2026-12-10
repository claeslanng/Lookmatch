import { identityLut, sampleLut } from './lut';
import { LUT_SIZE, type LutData } from './types';

/** Parse an Adobe/Resolve `.cube` 3D LUT. Resamples to `targetSize` (default 33). */
export function parseCube(text: string, targetSize: number | null = LUT_SIZE): { lut: LutData; title?: string } {
  let size = 0;
  let title: string | undefined;
  let dmin = [0, 0, 0];
  let dmax = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (key === 'LUT_3D_SIZE') size = parseInt(parts[1], 10);
    else if (key === 'LUT_1D_SIZE') throw new Error('1D .cube LUTs are not supported');
    else if (key === 'DOMAIN_MIN') dmin = parts.slice(1, 4).map(Number);
    else if (key === 'DOMAIN_MAX') dmax = parts.slice(1, 4).map(Number);
    else if (key === 'LUT_3D_INPUT_RANGE') { dmin = [+parts[1], +parts[1], +parts[1]]; dmax = [+parts[2], +parts[2], +parts[2]]; }
    else if (/^[-+.\deE]/.test(parts[0])) {
      if (parts.length < 3) throw new Error(`Bad .cube line: "${line}"`);
      values.push(+parts[0], +parts[1], +parts[2]);
    }
    // Unknown keywords are ignored, as the spec allows.
  }
  if (!size || size < 2 || size > 256) throw new Error('Missing or invalid LUT_3D_SIZE');
  if (values.length !== size ** 3 * 3) throw new Error(`Expected ${size ** 3} entries, found ${values.length / 3}`);
  if (values.some((v) => !Number.isFinite(v))) throw new Error('Non-numeric value in .cube');
  let lut: LutData = { size, data: Float32Array.from(values) };
  const domainIsUnit = dmin.every((v) => v === 0) && dmax.every((v) => v === 1);
  if ((targetSize && targetSize !== size) || !domainIsUnit) lut = resampleLut(lut, targetSize ?? size, dmin, dmax);
  return { lut, title };
}

/** Resample a LUT to another grid size (and map a non-unit input domain onto 0..1). */
export function resampleLut(src: LutData, size: number, dmin = [0, 0, 0], dmax = [1, 1, 1]): LutData {
  const out = identityLut(size);
  const o: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < out.data.length; i += 3) {
    const r = (out.data[i] - dmin[0]) / (dmax[0] - dmin[0]);
    const g = (out.data[i + 1] - dmin[1]) / (dmax[1] - dmin[1]);
    const b = (out.data[i + 2] - dmin[2]) / (dmax[2] - dmin[2]);
    sampleLut(src, r, g, b, o);
    out.data[i] = o[0]; out.data[i + 1] = o[1]; out.data[i + 2] = o[2];
  }
  return out;
}

export function serializeCube(lut: LutData, title = 'Lookmatch'): string {
  const lines = [
    `TITLE "${title.replace(/"/g, "'")}"`,
    '# Created with Lookmatch',
    `LUT_3D_SIZE ${lut.size}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
    '',
  ];
  const d = lut.data;
  for (let i = 0; i < d.length; i += 3) lines.push(`${d[i].toFixed(6)} ${d[i + 1].toFixed(6)} ${d[i + 2].toFixed(6)}`);
  return lines.join('\n') + '\n';
}
