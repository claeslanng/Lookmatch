import { gaussian, rng } from '../color';

/**
 * Sliced optimal transport (Pitié / Rabin et al.): repeatedly project both point clouds onto
 * random orthonormal 3D bases, sort, and move each source point towards the reference point of
 * the same rank. Matches the full joint colour distribution, not just per-channel statistics.
 *
 * `x` is modified in place. Both are packed Lab, same length.
 */
export function slicedOT(x: Float32Array, y: Float32Array, iterations = 24, step = 1, seed = 99): Float32Array {
  const n = x.length / 3;
  if (y.length !== x.length) throw new Error('slicedOT: x and y must be the same size');
  const rand = rng(seed);
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const ix = new Uint32Array(n);
  const disp = new Float64Array(n * 3);
  // Lab ranges differ (L 0..100, a/b ±~60); scale L down so all axes weigh similarly.
  const S = [0.6, 1, 1];
  for (let it = 0; it < iterations; it++) {
    const basis = randomBasis(rand);
    disp.fill(0);
    for (const d of basis) {
      for (let i = 0; i < n; i++) {
        px[i] = (x[i * 3] * S[0]) * d[0] + x[i * 3 + 1] * d[1] + x[i * 3 + 2] * d[2];
        py[i] = (y[i * 3] * S[0]) * d[0] + y[i * 3 + 1] * d[1] + y[i * 3 + 2] * d[2];
        ix[i] = i;
      }
      ix.sort((a, b) => px[a] - px[b]);
      py.sort();
      for (let r = 0; r < n; r++) {
        const i = ix[r];
        const m = py[r] - px[i];
        disp[i * 3] += m * d[0];
        disp[i * 3 + 1] += m * d[1];
        disp[i * 3 + 2] += m * d[2];
      }
    }
    for (let i = 0; i < n; i++) {
      x[i * 3] += (step * disp[i * 3]) / S[0];
      x[i * 3 + 1] += step * disp[i * 3 + 1];
      x[i * 3 + 2] += step * disp[i * 3 + 2];
    }
  }
  return x;
}

function randomBasis(rand: () => number): number[][] {
  // Gram-Schmidt on three gaussian vectors.
  const v = [0, 1, 2].map(() => [gaussian(rand), gaussian(rand), gaussian(rand)]);
  const out: number[][] = [];
  for (const a of v) {
    const w = a.slice();
    for (const b of out) {
      const dot = w[0] * b[0] + w[1] * b[1] + w[2] * b[2];
      w[0] -= dot * b[0]; w[1] -= dot * b[1]; w[2] -= dot * b[2];
    }
    const len = Math.hypot(w[0], w[1], w[2]) || 1;
    out.push([w[0] / len, w[1] / len, w[2] / len]);
  }
  return out;
}

/** Resample packed points to exactly n points (deterministic random selection). */
export function resamplePoints(p: Float32Array, n: number, seed = 5): Float32Array {
  const m = p.length / 3;
  const out = new Float32Array(n * 3);
  const rand = rng(seed);
  for (let i = 0; i < n; i++) {
    const j = n <= m ? Math.floor((i * m) / n) : Math.floor(rand() * m);
    out[i * 3] = p[j * 3];
    out[i * 3 + 1] = p[j * 3 + 1];
    out[i * 3 + 2] = p[j * 3 + 2];
  }
  return out;
}

/** Give y the L* distribution of x (rank matching), keeping y's a*b*. */
export function matchLightnessRanks(y: Float32Array, x: Float32Array): void {
  const n = y.length / 3;
  const xl = new Float32Array(n);
  for (let i = 0; i < n; i++) xl[i] = x[i * 3];
  xl.sort();
  const iy = new Uint32Array(n).map((_, i) => i);
  iy.sort((a, b) => y[a * 3] - y[b * 3]);
  for (let r = 0; r < n; r++) y[iy[r] * 3] = xl[r];
}
