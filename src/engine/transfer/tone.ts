import { clamp, lerp } from '../color';
import { percentileOf, quantileAt } from '../stats';
import type { LabStats } from '../types';

export const CURVE_SAMPLES = 257;

export interface ToneCurve {
  /** Output L* for input L* = i * 100 / (CURVE_SAMPLES - 1). */
  table: Float32Array;
  /** 0..1: how much of the reference's absolute brightness was matched. */
  exposure: number;
  gamma: number;
}

export interface ToneOptions {
  /** 0..1, or 'auto' (decided from how far apart the two images' brightness is). */
  exposureMatch: number | 'auto';
  /** Weight of the histogram-matched curve vs the Reinhard (mean/std) mapping for L*. */
  histWeight?: number;
  minSlope?: number;
  maxSlope?: number;
}

/** Automatic exposure match: full when the two images have a similar key, fading out as they diverge. */
export function autoExposure(src: LabStats, ref: LabStats): number {
  const d = src.mean[0] - ref.mean[0];
  return Math.exp(-((d / 22) ** 2));
}

/**
 * Lightness transfer. Histogram matching (source percentile → reference quantile) gives the
 * reference's tonal *shape*: black point, fade, contrast, roll-off. Its *key* (overall brightness)
 * is then moved between the source's own key (exposure 0) and the reference's (exposure 1) by a
 * gamma inside the reference's black/white points, so a night shot keeps looking like night
 * while still getting the reference's faded blacks and rolled-off highlights.
 * The result is blended with a Reinhard mapping, slope-limited (so noise is never amplified
 * more than maxSlope×, and tones never collapse), and smoothed.
 */
export function buildToneCurve(src: LabStats, ref: LabStats, opts: ToneOptions): ToneCurve {
  const histWeight = opts.histWeight ?? 0.8;
  const minSlope = opts.minSlope ?? 0.15;
  const maxSlope = opts.maxSlope ?? 3;
  const e = opts.exposureMatch === 'auto' ? autoExposure(src, ref) : clamp(opts.exposureMatch, 0, 1);

  const bpR = quantileAt(ref, 0.005);
  const wpR = Math.max(bpR + 5, quantileAt(ref, 0.995));
  const bpS = quantileAt(src, 0.005);
  const wpS = Math.max(bpS + 5, quantileAt(src, 0.995));
  const rangeR = wpR - bpR;
  const norm = (p: number) => (quantileAt(ref, p) - bpR) / rangeR;

  const keyR = clamp((ref.mean[0] - bpR) / rangeR, 0.04, 0.96);
  const keyS = clamp((src.mean[0] - bpS) / (wpS - bpS), 0.04, 0.96);
  const target = lerp(keyS, keyR, e);

  // Solve for gamma so that the mean of the reshaped reference curve hits the target key.
  const meanFor = (g: number) => {
    let s = 0;
    for (let i = 0; i < 64; i++) s += Math.pow(clamp(norm((i + 0.5) / 64), 0, 1), g);
    return s / 64;
  };
  let lo = 0.3, hi = 3.5;
  for (let i = 0; i < 30; i++) {
    const mid = Math.sqrt(lo * hi);
    if (meanFor(mid) > target) lo = mid;
    else hi = mid;
  }
  const gamma = e >= 0.999 ? 1 : Math.sqrt(lo * hi);

  // Black-point lift ("fade") scales with brightness when not matching exposure, so a faded
  // daylight reference doesn't wash a night shot out to grey; some fade always remains.
  const bpT = lerp(bpR * clamp(src.mean[0] / Math.max(1, ref.mean[0]), 0.25, 1), bpR, e);
  const rangeT = wpR - bpT;

  const ratio = clamp(ref.std[0] / Math.max(1, src.std[0]), 0.4, 2.5);
  const rhMean = lerp(src.mean[0], ref.mean[0], e);

  const raw = new Float32Array(CURVE_SAMPLES);
  for (let i = 0; i < CURVE_SAMPLES; i++) {
    const L = (i * 100) / (CURVE_SAMPLES - 1);
    const p = percentileOf(src, L);
    const q = norm(p);
    const shaped = q <= 0 ? q : q >= 1 ? 1 + (q - 1) : Math.pow(q, gamma);
    const lHist = bpT + rangeT * shaped;
    const lRh = (L - src.mean[0]) * ratio + rhMean;
    raw[i] = histWeight * lHist + (1 - histWeight) * lRh;
  }

  // Slope limiting, integrated outwards from the source's mean so the key is preserved.
  const step = 100 / (CURVE_SAMPLES - 1);
  const anchor = Math.round((clamp(src.mean[0], 0, 100) / 100) * (CURVE_SAMPLES - 1));
  const table = new Float32Array(CURVE_SAMPLES);
  table[anchor] = raw[anchor];
  for (let i = anchor + 1; i < CURVE_SAMPLES; i++) {
    const s = clamp((raw[i] - raw[i - 1]) / step, minSlope, maxSlope);
    table[i] = table[i - 1] + s * step;
  }
  for (let i = anchor - 1; i >= 0; i--) {
    const s = clamp((raw[i + 1] - raw[i]) / step, minSlope, maxSlope);
    table[i] = table[i + 1] - s * step;
  }
  const smoothed = gaussianSmooth1D(table, 2.5);
  for (let i = 0; i < CURVE_SAMPLES; i++) smoothed[i] = clamp(smoothed[i], 0, 100);
  return { table: smoothed, exposure: e, gamma };
}

export function evalCurve(curve: ToneCurve, L: number): number {
  const x = clamp(L, 0, 100) / 100 * (CURVE_SAMPLES - 1);
  const i = Math.min(CURVE_SAMPLES - 2, Math.floor(x));
  const t = x - i;
  return curve.table[i] * (1 - t) + curve.table[i + 1] * t;
}

export function gaussianSmooth1D(src: Float32Array, sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(2 * r + 1);
  let ks = 0;
  for (let i = -r; i <= r; i++) ks += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  const out = new Float32Array(src.length);
  const n = src.length;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) {
      // Reflect around the ends so the curve keeps its end slopes.
      let idx = i + j;
      let v: number;
      if (idx < 0) v = 2 * src[0] - src[-idx];
      else if (idx >= n) { idx = 2 * (n - 1) - idx; v = 2 * src[n - 1] - src[idx]; }
      else v = src[idx];
      s += v * k[j + r];
    }
    out[i] = s / ks;
  }
  return out;
}
