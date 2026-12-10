import { labToSrgbGamut, rng } from './color';
import type { PaletteColor, Vec3 } from './types';

/**
 * Dominant colours by k-means++ in Lab. Clusters closer than `mergeDE` are merged,
 * so a near-monochrome image returns fewer swatches instead of six near-identical ones.
 */
export function extractPalette(lab: Float32Array, k = 6, opts: { maxSamples?: number; iterations?: number; mergeDE?: number; seed?: number } = {}): PaletteColor[] {
  const { maxSamples = 20000, iterations = 12, mergeDE = 8, seed = 7 } = opts;
  const rand = rng(seed);
  const total = lab.length / 3;
  const step = Math.max(1, Math.floor(total / maxSamples));
  const n = Math.floor(total / step);
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = i * step * 3;
    pts[i * 3] = lab[s];
    pts[i * 3 + 1] = lab[s + 1];
    pts[i * 3 + 2] = lab[s + 2];
  }
  k = Math.min(k, n);

  // k-means++ seeding
  const centers = new Float64Array(k * 3);
  const d2 = new Float64Array(n).fill(Infinity);
  let idx = Math.floor(rand() * n);
  for (let c = 0; c < k; c++) {
    centers[c * 3] = pts[idx * 3];
    centers[c * 3 + 1] = pts[idx * 3 + 1];
    centers[c * 3 + 2] = pts[idx * 3 + 2];
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const d = dist2(pts, i, centers, c);
      if (d < d2[i]) d2[i] = d;
      sum += d2[i];
    }
    if (sum <= 0) break;
    let r = rand() * sum;
    idx = 0;
    for (let i = 0; i < n; i++) {
      r -= d2[i];
      if (r <= 0) { idx = i; break; }
    }
  }

  const assign = new Int32Array(n);
  const counts = new Float64Array(k);
  for (let it = 0; it < iterations; it++) {
    const sums = new Float64Array(k * 3);
    counts.fill(0);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = dist2(pts, i, centers, c);
        if (d < bd) { bd = d; best = c; }
      }
      assign[i] = best;
      counts[best]++;
      sums[best * 3] += pts[i * 3];
      sums[best * 3 + 1] += pts[i * 3 + 1];
      sums[best * 3 + 2] += pts[i * 3 + 2];
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centers[c * 3] = sums[c * 3] / counts[c];
        centers[c * 3 + 1] = sums[c * 3 + 1] / counts[c];
        centers[c * 3 + 2] = sums[c * 3 + 2] / counts[c];
      }
    }
  }

  let clusters = Array.from({ length: k }, (_, c) => ({
    lab: [centers[c * 3], centers[c * 3 + 1], centers[c * 3 + 2]] as Vec3,
    weight: counts[c] / n,
  })).filter((c) => c.weight > 0);

  // Merge near-duplicates (weighted average), heaviest first.
  clusters.sort((a, b) => b.weight - a.weight);
  const merged: typeof clusters = [];
  for (const c of clusters) {
    const m = merged.find((o) => Math.hypot(o.lab[0] - c.lab[0], o.lab[1] - c.lab[1], o.lab[2] - c.lab[2]) < mergeDE);
    if (m) {
      const w = m.weight + c.weight;
      m.lab = [0, 1, 2].map((j) => (m.lab[j] * m.weight + c.lab[j] * c.weight) / w) as Vec3;
      m.weight = w;
    } else merged.push({ ...c });
  }
  clusters = merged.sort((a, b) => b.weight - a.weight);

  return clusters.map((c) => {
    const rgb = labToSrgbGamut(c.lab[0], c.lab[1], c.lab[2]);
    return {
      lab: c.lab,
      rgb: [Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255)] as Vec3,
      weight: c.weight,
    };
  });
}

function dist2(p: Float32Array, i: number, c: Float64Array, j: number): number {
  const a = p[i * 3] - c[j * 3];
  const b = p[i * 3 + 1] - c[j * 3 + 1];
  const d = p[i * 3 + 2] - c[j * 3 + 2];
  return a * a + b * b + d * d;
}
