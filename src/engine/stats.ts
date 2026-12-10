import { hueBandWeights, hueDeg } from './color';
import { HUE_BANDS, ZONES, type LabStats } from './types';

const HIST_BINS = 1024;

/** Compute everything the transfer needs from packed Lab samples. */
export function computeStats(lab: Float32Array): LabStats {
  const n = lab.length / 3;
  if (n === 0) throw new Error('computeStats: empty sample');

  // Means / stds and L histogram
  let sL = 0, sa = 0, sb = 0, qL = 0, qa = 0, qb = 0;
  const hist = new Float64Array(HIST_BINS);
  for (let i = 0; i < n; i++) {
    const L = lab[i * 3], a = lab[i * 3 + 1], b = lab[i * 3 + 2];
    sL += L; sa += a; sb += b;
    qL += L * L; qa += a * a; qb += b * b;
    hist[lBin(L)]++;
  }
  const mean: [number, number, number] = [sL / n, sa / n, sb / n];
  const std: [number, number, number] = [
    Math.sqrt(Math.max(1e-9, qL / n - mean[0] ** 2)),
    Math.sqrt(Math.max(1e-9, qa / n - mean[1] ** 2)),
    Math.sqrt(Math.max(1e-9, qb / n - mean[2] ** 2)),
  ];

  // CDF over L, and quantiles
  const cdf = new Float64Array(HIST_BINS + 1);
  for (let i = 0; i < HIST_BINS; i++) cdf[i + 1] = cdf[i] + hist[i] / n;
  const lQuantiles = new Float32Array(257);
  let j = 0;
  for (let q = 0; q <= 256; q++) {
    const p = q / 256;
    while (j < HIST_BINS && cdf[j + 1] < p) j++;
    if (j >= HIST_BINS) {
      lQuantiles[q] = 100;
      continue;
    }
    const span = cdf[j + 1] - cdf[j];
    const t = span > 0 ? (p - cdf[j]) / span : 0.5;
    lQuantiles[q] = ((j + Math.min(1, Math.max(0, t))) / HIST_BINS) * 100;
  }

  // Tonal zones (by percentile), hue bands, neutrals
  const zoneSum = new Float64Array(ZONES * 2);
  const zoneSq = new Float64Array(ZONES);
  const zoneCount = new Float64Array(ZONES);
  const zoneN = new Float64Array(ZONES);
  const lumSum = new Float64Array(LUM_BINS * 2);
  const lumW = new Float64Array(LUM_BINS);
  const bandChroma = new Float64Array(HUE_BANDS);
  const bandWeight = new Float64Array(HUE_BANDS);
  const w = new Float32Array(HUE_BANDS);
  let nA = 0, nB = 0, nN = 0;
  const pct = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const L = lab[i * 3], a = lab[i * 3 + 1], b = lab[i * 3 + 2];
    const p = cdfAt(cdf, L);
    pct[i] = p;
    const z = Math.min(ZONES - 1, Math.floor(p * ZONES));
    const C = Math.hypot(a, b);
    // For the per-lightness tint (used by the transfer): a grade tints *everything*, neutrals
    // included, while a saturated object (a blue jacket, a red wall) is content. Down-weighting
    // saturated pixels makes it measure the grade rather than what happened to be in the picture.
    // (zoneAB stays a plain mean: it describes the image for the tags.)
    const wz = 1 / (1 + (C / 14) * (C / 14));
    zoneSum[z * 2] += a;
    zoneSum[z * 2 + 1] += b;
    zoneCount[z]++;
    zoneN[z]++;
    // Same robust tint, binned by absolute lightness (tent weights, so it is continuous in L).
    const fl = Math.min(LUM_BINS - 1 - 1e-6, Math.max(0, (L / 100) * (LUM_BINS - 1)));
    const l0 = Math.floor(fl), t = fl - l0;
    lumSum[l0 * 2] += a * wz * (1 - t); lumSum[l0 * 2 + 1] += b * wz * (1 - t); lumW[l0] += wz * (1 - t);
    lumSum[l0 * 2 + 2] += a * wz * t; lumSum[l0 * 2 + 3] += b * wz * t; lumW[l0 + 1] += wz * t;
    if (C > 4) {
      hueBandWeights(hueDeg(a, b), w);
      for (let k = 0; k < HUE_BANDS; k++) {
        if (w[k] > 0) {
          bandChroma[k] += w[k] * C;
          bandWeight[k] += w[k];
        }
      }
    }
    if (C < 12) {
      nA += a; nB += b; nN++;
    }
  }
  const zoneAB = new Float32Array(ZONES * 2);
  for (let z = 0; z < ZONES; z++) {
    const c = Math.max(1e-6, zoneCount[z]);
    zoneAB[z * 2] = zoneSum[z * 2] / c;
    zoneAB[z * 2 + 1] = zoneSum[z * 2 + 1] / c;
  }
  // Spread around zone means
  let total = 0;
  for (let i = 0; i < n; i++) {
    const z = Math.min(ZONES - 1, Math.floor(pct[i] * ZONES));
    const da = lab[i * 3 + 1] - zoneAB[z * 2];
    const db = lab[i * 3 + 2] - zoneAB[z * 2 + 1];
    const d2 = da * da + db * db;
    zoneSq[z] += d2;
    total += d2;
  }
  const zoneSpread = new Float32Array(ZONES);
  for (let z = 0; z < ZONES; z++) zoneSpread[z] = Math.sqrt(zoneSq[z] / Math.max(1, zoneN[z]));

  const bc = new Float32Array(HUE_BANDS);
  const bw = new Float32Array(HUE_BANDS);
  for (let k = 0; k < HUE_BANDS; k++) {
    bc[k] = bandWeight[k] > 0 ? bandChroma[k] / bandWeight[k] : 0;
    bw[k] = bandWeight[k] / n;
  }

  const neutral: [number, number] = nN > 0 ? [nA / nN, nB / nN] : [0, 0];
  return {
    count: n,
    lumAB: fillLumAB(lumSum, lumW, n, neutral),
    mean,
    std,
    lQuantiles,
    zoneAB,
    zoneSpread,
    chromaSpread: Math.sqrt(total / n),
    bandChroma: bc,
    bandWeight: bw,
    neutralAB: neutral,
  };
}

export const LUM_BINS = 11; // L* = 0, 10, … 100

/**
 * Per-lightness tint. Bins with little evidence lean towards their neighbours, then towards
 * the image's neutral cast, so an empty bin never invents a colour.
 */
function fillLumAB(sum: Float64Array, w: Float64Array, n: number, neutral: [number, number]): Float32Array {
  const out = new Float32Array(LUM_BINS * 2);
  const have: number[] = [];
  for (let i = 0; i < LUM_BINS; i++) if (w[i] > Math.max(2, n * 0.002)) have.push(i);
  for (let i = 0; i < LUM_BINS; i++) {
    let a: number, b: number;
    if (have.includes(i)) { a = sum[i * 2] / w[i]; b = sum[i * 2 + 1] / w[i]; }
    else {
      const lo = [...have].reverse().find((j) => j < i);
      const hi = have.find((j) => j > i);
      const at = (j: number) => [sum[j * 2] / w[j], sum[j * 2 + 1] / w[j]];
      if (lo !== undefined && hi !== undefined) {
        const t = (i - lo) / (hi - lo); const A = at(lo), B = at(hi);
        a = A[0] + (B[0] - A[0]) * t; b = A[1] + (B[1] - A[1]) * t;
      } else if (lo !== undefined || hi !== undefined) {
        const j = (lo ?? hi)!; const A = at(j); const f = Math.exp(-Math.abs(i - j) / 2);
        a = neutral[0] + (A[0] - neutral[0]) * f; b = neutral[1] + (A[1] - neutral[1]) * f;
      } else { a = neutral[0]; b = neutral[1]; }
    }
    // Evidence-weighted pull towards the neutral cast for thin bins.
    const conf = Math.min(1, w[i] / Math.max(4, n * 0.01));
    out[i * 2] = neutral[0] + (a - neutral[0]) * (0.5 + 0.5 * conf);
    out[i * 2 + 1] = neutral[1] + (b - neutral[1]) * (0.5 + 0.5 * conf);
  }
  return out;
}

/** Tint at lightness L (linear between bins). Older saved stats lack it: undefined. */
export function lumABAt(stats: LabStats, L: number, out: [number, number]): [number, number] | undefined {
  const t = stats.lumAB;
  if (!t) return undefined;
  const f = Math.min(LUM_BINS - 1, Math.max(0, (L / 100) * (LUM_BINS - 1)));
  const i = Math.min(LUM_BINS - 2, Math.floor(f)), u = f - i;
  out[0] = t[i * 2] * (1 - u) + t[i * 2 + 2] * u;
  out[1] = t[i * 2 + 1] * (1 - u) + t[i * 2 + 3] * u;
  return out;
}

function lBin(L: number): number {
  return Math.min(HIST_BINS - 1, Math.max(0, Math.floor((L / 100) * HIST_BINS)));
}

function cdfAt(cdf: Float64Array, L: number): number {
  const x = Math.min(HIST_BINS, Math.max(0, (L / 100) * HIST_BINS));
  const i = Math.min(HIST_BINS - 1, Math.floor(x));
  const t = x - i;
  return cdf[i] + (cdf[i + 1] - cdf[i]) * t;
}

/** Percentile (0..1) of lightness L within an image, from its quantile table. */
export function percentileOf(stats: LabStats, L: number): number {
  const q = stats.lQuantiles;
  if (L <= q[0]) return 0;
  if (L >= q[256]) return 1;
  // binary search
  let lo = 0, hi = 256;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (q[mid] <= L) lo = mid;
    else hi = mid;
  }
  const span = q[hi] - q[lo];
  const t = span > 1e-6 ? (L - q[lo]) / span : 0.5;
  return (lo + t) / 256;
}

/** Lightness at percentile p (0..1). */
export function quantileAt(stats: LabStats, p: number): number {
  const x = Math.min(256, Math.max(0, p * 256));
  const i = Math.min(255, Math.floor(x));
  const t = x - i;
  return stats.lQuantiles[i] * (1 - t) + stats.lQuantiles[i + 1] * t;
}

/** Zone mean a*b* interpolated at percentile p (zone centres at (i+0.5)/ZONES). */
export function zoneABAt(stats: LabStats, p: number, out: [number, number]): [number, number] {
  const x = Math.min(ZONES - 1, Math.max(0, p * ZONES - 0.5));
  const i = Math.min(ZONES - 2, Math.floor(x));
  const t = x - i;
  out[0] = stats.zoneAB[i * 2] * (1 - t) + stats.zoneAB[(i + 1) * 2] * t;
  out[1] = stats.zoneAB[i * 2 + 1] * (1 - t) + stats.zoneAB[(i + 1) * 2 + 1] * t;
  return out;
}

/** Downsample an RGBA image so its long edge is at most `maxEdge` (box filter). */
export function downsampleRGBA(
  data: ArrayLike<number>,
  width: number,
  height: number,
  maxEdge: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  if (scale >= 1) return { data: Uint8ClampedArray.from(data as ArrayLike<number>), width, height };
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * width + xx) * 4;
          r += data[p]; g += data[p + 1]; b += data[p + 2]; a += data[p + 3]; c++;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / c; out[o + 1] = g / c; out[o + 2] = b / c; out[o + 3] = a / c;
    }
  }
  return { data: out, width: w, height: h };
}
