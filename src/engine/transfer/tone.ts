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
 * Lightness transfer, as a blend of two curves by `exposure`:
 *
 * - **match** (exposure 1): histogram matching (source percentile → reference quantile), so the
 *   result takes the reference's whole tonal distribution: key, black point, fade, roll-off.
 * - **keep** (exposure 0): the source's own tones, stretched to the reference's black and white
 *   points and given its contrast character. Your photo keeps its brightness and what is dark in
 *   it stays dark: a black shirt stays black even when a dark reference meets a bright photo.
 *
 * (An earlier version reshaped the matched curve with a gamma to restore the source's key. With a
 * low-key reference and a bright photo that gamma lifted the shadows to mid-grey.)
 * The result is blended with a Reinhard mapping, slope-limited (so noise is never amplified
 * more than maxSlope×, and tones never collapse), and smoothed.
 */
/** The most a look may lift pure black (L*), however faded the reference. */
export const MAX_FADE = 16;

export function buildToneCurve(src: LabStats, ref: LabStats, opts: ToneOptions): ToneCurve {
  const histWeight = opts.histWeight ?? 0.8;
  const minSlope = opts.minSlope ?? 0.15;
  const maxSlope = opts.maxSlope ?? 3;
  const e = opts.exposureMatch === 'auto' ? autoExposure(src, ref) : clamp(opts.exposureMatch, 0, 1);

  const bpR = quantileAt(ref, 0.005);
  const wpR = Math.max(bpR + 5, quantileAt(ref, 0.995));
  const bpS = quantileAt(src, 0.005);
  const wpS = Math.max(bpS + 5, quantileAt(src, 0.995));

  // Black-point lift ("fade") scales with brightness when not matching exposure, so a faded
  // daylight reference doesn't wash a night shot out to grey; some fade always remains.
  const bpK = bpR * clamp(src.mean[0] / Math.max(1, ref.mean[0]), 0.25, 1);

  // Contrast character for the keep curve: an S-curve (k > 0) or a flattening (k < 0), from the
  // two images' spread of lightness, damped because spread also depends on what's in the picture.
  const ratio = clamp(ref.std[0] / Math.max(1, src.std[0]), 0.4, 2.5);
  const k = clamp((ratio - 1) * 0.5, -0.35, 0.5);

  const stretchW = clamp((wpS - bpS - 30) / 40, 0, 1);
  const raw = new Float32Array(CURVE_SAMPLES);
  const rhRatio = lerp(1, ratio, e);
  const rhMean = lerp(src.mean[0], ref.mean[0], e);
  for (let i = 0; i < CURVE_SAMPLES; i++) {
    const L = (i * 100) / (CURVE_SAMPLES - 1);
    const lMatch = quantileAt(ref, percentileOf(src, L));
    const x = (L - bpS) / (wpS - bpS);
    const xc = clamp(x, 0, 1);
    const sx = xc * xc * (3 - 2 * xc);
    // Inside the source's own range: stretched and shaped. Outside it (pure black, the brightest
    // few pixels): eased into 0 and 100, so nothing is pushed to clipping.
    const lStretch = x <= 0 ? bpK * (L / Math.max(1e-3, bpS))
      : x >= 1 ? wpR + (100 - wpR) * ((L - wpS) / Math.max(1e-3, 100 - wpS))
      : bpK + (wpR - bpK) * (xc + k * (sx - xc));
    // A narrow tonal range (a plain wall, a night sky) isn't stretched to the full scale: that
    // would turn a flat backdrop into noise. It's scaled gently around its own brightness.
    const lCentre = src.mean[0] + (L - src.mean[0]) * clamp(ratio, 0.6, 1.6);
    const lKeep = lerp(lCentre, lStretch, stretchW);
    const lHist = lerp(lKeep, lMatch, e);
    const lRh = (L - src.mean[0]) * rhRatio + rhMean;
    raw[i] = histWeight * lHist + (1 - histWeight) * lRh;
  }
  const gamma = 1;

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
  // A faded reference lifts black, but never past MAX_FADE: beyond that a photo stops looking
  // faded and starts looking milky. The excess is eased out towards the mid-tones, which only
  // steepens the curve there, so it stays monotonic.
  const lift = smoothed[0] - MAX_FADE;
  if (lift > 0) {
    const end = Math.max(1, Math.round(CURVE_SAMPLES * 0.6));
    for (let i = 0; i < end; i++) smoothed[i] -= lift * (1 - i / end) ** 1.5;
  }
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
