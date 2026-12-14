import { labToSrgbGamut, srgbToLab } from './color';
import { percentileOf } from './stats';
import { applyChroma, buildChroma } from './transfer/chroma';
import { protectSkin, skinWeight } from './transfer/skin';
import { matchLightnessRanks, resamplePoints, slicedOT } from './transfer/sot';
import { buildToneCurve, evalCurve, type ToneCurve } from './transfer/tone';
import { LUT_SIZE, type LabStats, type LutData, type Vec3 } from './types';

export interface ImageModel {
  stats: LabStats;
  /** Packed Lab sample (a few thousand points). Needed only for sliced OT. */
  sample?: Float32Array;
}

export interface BuildOptions {
  /** 0..1 or 'auto'. */
  exposureMatch?: number | 'auto';
  /** Skin protection strength 0..1 (0 = off). */
  skin?: number;
  /** Sliced-OT refinement strength 0..1 (0 = off). Needs samples on both models. */
  sot?: number;
  sotIterations?: number;
  /** Gaussian sigma (in LUT nodes) for smoothing the displacement field. */
  smooth?: number;
  size?: number;
  /** Take lightness from these statistics instead of the reference's (Smart regions). */
  toneRef?: LabStats;
  /**
   * Smart regions: the mean skin colour (a*, b*) in the photo and in the reference. Skin then
   * follows the reference's skin (warmer, pinker, richer, within the protection limits) instead
   * of whatever the overall grade does to that hue, which can turn it grey or red.
   */
  skinMatch?: { src: [number, number]; ref: [number, number] };
}

export interface BuildInfo {
  exposure: number;
  gamma: number;
  ms: number;
}

export function identityLut(size = LUT_SIZE): LutData {
  const data = new Float32Array(size * size * size * 3);
  for (let b = 0, i = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++, i += 3) {
        data[i] = r / (size - 1);
        data[i + 1] = g / (size - 1);
        data[i + 2] = b / (size - 1);
      }
  return { size, data };
}

/**
 * Build a 3D LUT that maps colours with the `source` statistics to the `ref` look.
 * Pipeline per node: tone curve (L*) → zone-conditioned chroma transfer (a*b*) → optional
 * sliced-OT refinement → skin protection → gamut mapping; then the RGB displacement field is
 * smoothed so the LUT has no banding or noise-amplifying kinks.
 */
export function buildLut(source: ImageModel, ref: ImageModel, opts: BuildOptions = {}): { lut: LutData; info: BuildInfo } {
  const t0 = now();
  const size = opts.size ?? LUT_SIZE;
  const src = source.stats;
  const rst = ref.stats;
  const curve = buildToneCurve(src, opts.toneRef ?? rst, { exposureMatch: opts.exposureMatch ?? 'auto' });
  const chroma = buildChroma(src, rst);

  const transform = (inp: Vec3, out: Vec3): Vec3 => {
    const p = percentileOf(src, inp[0]);
    out[0] = evalCurve(curve, inp[0]);
    const ab: [number, number] = [0, 0];
    applyChroma(chroma, src, rst, p, inp[1], inp[2], ab, inp[0], out[0]);
    // Soft chroma ceiling that narrows towards white: tinted highlights stay displayable
    // instead of being pulled down in lightness by gamut mapping.
    // Only chroma *added* by the transfer is capped; colours that were already saturated keep theirs.
    const cmax = Math.max(4 * (100 - out[0]) + 4, Math.hypot(inp[1], inp[2]));
    const C = Math.hypot(ab[0], ab[1]);
    const k = C > cmax ? (cmax + 6 * Math.tanh((C - cmax) / 6)) / C : 1;
    out[1] = ab[0] * k;
    out[2] = ab[1] * k;
    return out;
  };

  const sotField = (opts.sot ?? 0) > 0 && source.sample && ref.sample
    ? buildSotField(source.sample, ref.sample, transform, size, opts.sotIterations ?? 24)
    : null;

  const n = size * size * size;
  const disp = new Float32Array(n * 3);
  const inLab: Vec3 = [0, 0, 0];
  const outLab: Vec3 = [0, 0, 0];
  const rgb: Vec3 = [0, 0, 0];
  // Skin protection keeps skin from going grey or green under a colour grade. For a
  // black-and-white (or nearly so) reference, grey skin *is* the look: fade protection out.
  const refChroma = ref.stats.chromaSpread;
  const skin = (opts.skin ?? 0) * Math.min(1, Math.max(0, (refChroma - 1) / 2));
  const sot = opts.sot ?? 0;
  for (let b = 0, i = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++, i++) {
        const ri = r / (size - 1), gi = g / (size - 1), bi = b / (size - 1);
        srgbToLab(ri, gi, bi, inLab);
        transform(inLab, outLab);
        if (sotField) {
          outLab[0] += sot * sotField[i * 3];
          outLab[1] += sot * sotField[i * 3 + 1];
          outLab[2] += sot * sotField[i * 3 + 2];
        }
        labToSrgbGamut(outLab[0], outLab[1], outLab[2], rgb);
        disp[i * 3] = rgb[0] - ri;
        disp[i * 3 + 1] = rgb[1] - gi;
        disp[i * 3 + 2] = rgb[2] - bi;
      }

  const smoothed = (opts.smooth ?? 0.8) > 0 ? gaussianSmooth3D(disp, size, opts.smooth ?? 0.8) : disp;
  const lut = identityLut(size);
  for (let i = 0; i < lut.data.length; i++) lut.data[i] = Math.min(1, Math.max(0, lut.data[i] + smoothed[i]));
  // Skin protection runs after smoothing: the skin wedge is only a few nodes wide, and
  // smoothing would otherwise bleed the neighbours' (unprotected) shifts back into it.
  if (skin > 0) protectSkinNodes(lut, skin, chroma.globalGain, opts.skinMatch);
  return { lut, info: { exposure: curve.exposure, gamma: curve.gamma, ms: now() - t0 } };
}

export type { ToneCurve };

function protectSkinNodes(lut: LutData, strength: number, lookChromaGain: number, match?: BuildOptions['skinMatch']): void {
  const target = match ? skinTarget(match.src, match.ref) : undefined;
  const size = lut.size;
  const inLab: Vec3 = [0, 0, 0];
  const outLab: Vec3 = [0, 0, 0];
  const rgb: Vec3 = [0, 0, 0];
  const d = lut.data;
  for (let b = 0, i = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++, i += 3) {
        srgbToLab(r / (size - 1), g / (size - 1), b / (size - 1), inLab);
        if (skinWeight(inLab[0], inLab[1], inLab[2]) <= 0) continue;
        srgbToLab(d[i], d[i + 1], d[i + 2], outLab);
        protectSkin(inLab, outLab, strength, lookChromaGain, target);
        labToSrgbGamut(outLab[0], outLab[1], outLab[2], rgb);
        d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2];
      }
}

/** Hue shift and chroma ratio that take the photo's skin part of the way to the reference's. */
function skinTarget(src: [number, number], ref: [number, number]) {
  const hs = Math.atan2(src[1], src[0]) * (180 / Math.PI), hr = Math.atan2(ref[1], ref[0]) * (180 / Math.PI);
  let d = hr - hs;
  d -= 360 * Math.round(d / 360);
  const cs = Math.max(4, Math.hypot(src[0], src[1])), cr = Math.hypot(ref[0], ref[1]);
  // Halfway in hue, a gentle share of the chroma ratio: skin should *look like* it was shot in
  // the reference's light, not be repainted in the reference model's complexion.
  const ratio = Math.min(1.2, Math.max(0.8, cr / cs));
  return { hueShift: d * 0.5, chromaRatio: 1 + (ratio - 1) * 0.6 };
}

/**
 * Run sliced OT between the transformed source sample and the reference sample, then splat the
 * per-point corrections into the LUT grid (normalised convolution). Corrections fade to zero in
 * regions of colour space the source sample doesn't cover, so the refinement never invents shifts.
 */
function buildSotField(
  srcSample: Float32Array, refSample: Float32Array, transform: (i: Vec3, o: Vec3) => Vec3, size: number, iterations: number,
): Float32Array {
  const N = 4096;
  const xs = resamplePoints(srcSample, N, 11);
  const x0 = new Float32Array(N * 3);
  const tin: Vec3 = [0, 0, 0];
  const tout: Vec3 = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    tin[0] = xs[i * 3]; tin[1] = xs[i * 3 + 1]; tin[2] = xs[i * 3 + 2];
    transform(tin, tout);
    x0[i * 3] = tout[0]; x0[i * 3 + 1] = tout[1]; x0[i * 3 + 2] = tout[2];
  }
  const y = resamplePoints(refSample, N, 13);
  // Keep the tone decision (incl. exposure match) from the curve; OT refines colour structure.
  matchLightnessRanks(y, x0);
  const x = slicedOT(Float32Array.from(x0), y, iterations, 1);

  const n = size * size * size;
  const acc = new Float32Array(n * 3);
  const wts = new Float32Array(n * 3); // weight replicated per channel to reuse the 3D blur
  const rgb: Vec3 = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    labToSrgbGamut(xs[i * 3], xs[i * 3 + 1], xs[i * 3 + 2], rgb);
    // Lightness is owned by the tone curve (incl. exposure match); OT only refines a*b*.
    const d = [0, x[i * 3 + 1] - x0[i * 3 + 1], x[i * 3 + 2] - x0[i * 3 + 2]];
    splat(acc, wts, size, rgb, d);
  }
  const bAcc = gaussianSmooth3D(acc, size, 2);
  const bW = gaussianSmooth3D(wts, size, 2);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const w = bW[i];
    const conf = Math.min(1, w / 0.05);
    out[i] = w > 1e-6 ? (bAcc[i] / w) * conf : 0;
  }
  return out;
}

function splat(acc: Float32Array, wts: Float32Array, size: number, rgb: Vec3, d: number[]): void {
  const s = size - 1;
  const fx = rgb[0] * s, fy = rgb[1] * s, fz = rgb[2] * s;
  const x0 = Math.min(s - 1, Math.floor(fx)), y0 = Math.min(s - 1, Math.floor(fy)), z0 = Math.min(s - 1, Math.floor(fz));
  const tx = fx - x0, ty = fy - y0, tz = fz - z0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
    const idx = ((z0 + dz) * size * size + (y0 + dy) * size + (x0 + dx)) * 3;
    for (let c = 0; c < 3; c++) {
      acc[idx + c] += w * d[c];
      wts[idx + c] += w;
    }
  }
}

/** Separable 3D gaussian over a packed size³×3 grid, edges clamped. */
export function gaussianSmooth3D(src: Float32Array, size: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(2 * r + 1);
  let ks = 0;
  for (let i = -r; i <= r; i++) ks += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  const strides = [3, size * 3, size * size * 3];
  for (let axis = 0; axis < 3; axis++) {
    const st = strides[axis];
    for (let z = 0; z < size; z++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const base = (z * size * size + y * size + x) * 3;
          const pos = axis === 0 ? x : axis === 1 ? y : z;
          for (let c = 0; c < 3; c++) {
            let s = 0;
            for (let j = -r; j <= r; j++) {
              const p = Math.min(size - 1, Math.max(0, pos + j));
              s += a[base + (p - pos) * st + c] * k[j + r];
            }
            b[base + c] = s;
          }
        }
    [a, b] = [b, a];
  }
  return a;
}

/** Trilinear LUT lookup for one colour (0..1). */
export function sampleLut(lut: LutData, r: number, g: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const s = lut.size - 1;
  const d = lut.data;
  const fx = Math.min(s, Math.max(0, r * s)), fy = Math.min(s, Math.max(0, g * s)), fz = Math.min(s, Math.max(0, b * s));
  const x0 = Math.min(s - 1, Math.floor(fx)), y0 = Math.min(s - 1, Math.floor(fy)), z0 = Math.min(s - 1, Math.floor(fz));
  const tx = fx - x0, ty = fy - y0, tz = fz - z0;
  const N = lut.size;
  for (let c = 0; c < 3; c++) {
    const v = (x: number, y: number, z: number) => d[((z0 + z) * N * N + (y0 + y) * N + (x0 + x)) * 3 + c];
    const c00 = v(0, 0, 0) * (1 - tx) + v(1, 0, 0) * tx;
    const c10 = v(0, 1, 0) * (1 - tx) + v(1, 1, 0) * tx;
    const c01 = v(0, 0, 1) * (1 - tx) + v(1, 0, 1) * tx;
    const c11 = v(0, 1, 1) * (1 - tx) + v(1, 1, 1) * tx;
    out[c] = (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
  }
  return out;
}

/** Apply a LUT to RGBA8 pixels on the CPU (tests, reference renderer, fallback). */
export function applyLutRGBA(lut: LutData, data: ArrayLike<number>, amount = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const o: Vec3 = [0, 0, 0];
  for (let p = 0; p < data.length; p += 4) {
    const r = data[p] / 255, g = data[p + 1] / 255, b = data[p + 2] / 255;
    sampleLut(lut, r, g, b, o);
    out[p] = (r + (o[0] - r) * amount) * 255 + 0.5;
    out[p + 1] = (g + (o[1] - g) * amount) * 255 + 0.5;
    out[p + 2] = (b + (o[2] - b) * amount) * 255 + 0.5;
    out[p + 3] = data[p + 3];
  }
  return out;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
