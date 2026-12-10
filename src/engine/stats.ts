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
    zoneSum[z * 2] += a;
    zoneSum[z * 2 + 1] += b;
    zoneCount[z]++;
    const C = Math.hypot(a, b);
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
    const c = Math.max(1, zoneCount[z]);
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
  for (let z = 0; z < ZONES; z++) zoneSpread[z] = Math.sqrt(zoneSq[z] / Math.max(1, zoneCount[z]));

  const bc = new Float32Array(HUE_BANDS);
  const bw = new Float32Array(HUE_BANDS);
  for (let k = 0; k < HUE_BANDS; k++) {
    bc[k] = bandWeight[k] > 0 ? bandChroma[k] / bandWeight[k] : 0;
    bw[k] = bandWeight[k] / n;
  }

  return {
    count: n,
    mean,
    std,
    lQuantiles,
    zoneAB,
    zoneSpread,
    chromaSpread: Math.sqrt(total / n),
    bandChroma: bc,
    bandWeight: bw,
    neutralAB: nN > 0 ? [nA / nN, nB / nN] : [0, 0],
  };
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
