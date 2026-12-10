import { clamp, SRGB8_TO_LINEAR } from './color';
import type { TextureAnalysis } from './types';

/** Perceptual luminance plane (0..1, gamma-encoded like the image) of an RGBA image. */
export function lumaPlane(data: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const y = 0.2126 * SRGB8_TO_LINEAR[data[p]] + 0.7152 * SRGB8_TO_LINEAR[data[p + 1]] + 0.0722 * SRGB8_TO_LINEAR[data[p + 2]];
    out[i] = Math.pow(y, 1 / 2.2);
  }
  return out;
}

export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + clampI(x, w)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / (2 * r + 1);
      s += src[y * w + clampI(x + r + 1, w)] - src[y * w + clampI(x - r, w)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[clampI(y, h) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1);
      s += tmp[clampI(y + r + 1, h) * w + x] - tmp[clampI(y - r, h) * w + x];
    }
  }
  return out;
}
const clampI = (i: number, n: number) => (i < 0 ? 0 : i >= n ? n - 1 : i);

/**
 * Estimate texture from a ~512px luma plane:
 * - grain: robust sigma (MAD) of the high-pass residual in flat regions, size from its
 *   lag-1 autocorrelation (fine grain decorrelates within a pixel, coarse grain doesn't)
 * - vignette: least-squares fit of brightness against r² over ring averages
 * - softness: Laplacian energy relative to image contrast
 * - bloom: brightness of the halo around highlight clusters
 */
export function analyzeTexture(Y: Float32Array, w: number, h: number): TextureAnalysis {
  const blur1 = boxBlur(Y, w, h, 1);
  const blur4 = boxBlur(Y, w, h, 4);
  const resid = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) resid[i] = Y[i] - blur1[i];

  // Flatness from the local gradient of the blurred image.
  const absR: number[] = [];
  let c0 = 0, c1 = 0;
  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      const i = y * w + x;
      const gx = blur4[i + 2] - blur4[i - 2];
      const gy = blur4[i + 2 * w] - blur4[i - 2 * w];
      if (Math.abs(gx) + Math.abs(gy) < 0.02 && Y[i] > 0.06 && Y[i] < 0.94) {
        absR.push(Math.abs(resid[i]));
        c0 += resid[i] * resid[i];
        c1 += resid[i] * resid[i + 1];
      }
    }
  }
  let sigma = 0;
  let rho = 0;
  if (absR.length > 200) {
    absR.sort((a, b) => a - b);
    sigma = 1.4826 * absR[absR.length >> 1];
    rho = c0 > 0 ? c1 / c0 : 0;
  }
  const grainAmount = clamp((sigma - 0.004) / 0.03, 0, 1);
  // White noise through a 3×3 high-pass gives rho ≈ -0.3; blobby grain pushes it up.
  const grainSize = grainAmount > 0.05 ? clamp((rho + 0.3) / 0.7, 0, 1) : 0;

  // Vignette: ring means vs r².
  const rings = 12;
  const rs = new Float64Array(rings);
  const rc = new Float64Array(rings);
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  const rmax = Math.hypot(cx, cy);
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      const r2 = ((x - cx) ** 2 + (y - cy) ** 2) / (rmax * rmax);
      const k = Math.min(rings - 1, Math.floor(r2 * rings));
      rs[k] += Y[y * w + x];
      rc[k]++;
    }
  let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
  for (let k = 0; k < rings; k++) {
    if (!rc[k]) continue;
    const x = (k + 0.5) / rings, yv = rs[k] / rc[k];
    sx += x; sy += yv; sxx += x * x; sxy += x * yv; m++;
  }
  const slope = (m * sxy - sx * sy) / Math.max(1e-9, m * sxx - sx * sx);
  const intercept = (sy - slope * sx) / m;
  const vignette = clamp((-slope / Math.max(0.05, intercept)) / 0.6, 0, 1);

  // Softness: Laplacian variance vs local contrast (of the grain-free image).
  let lap = 0, varY = 0, meanY = 0;
  for (let i = 0; i < w * h; i++) meanY += blur1[i];
  meanY /= w * h;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = 4 * blur1[i] - blur1[i - 1] - blur1[i + 1] - blur1[i - w] - blur1[i + w];
      lap += l * l;
      varY += (blur1[i] - meanY) ** 2;
    }
  const sharp = lap / Math.max(1e-9, varY);
  const softness = clamp(1 - sharp / 0.08, 0, 1);

  // Bloom: halo around bright regions.
  const bright = new Float32Array(w * h);
  let nb = 0;
  for (let i = 0; i < w * h; i++) if (Y[i] > 0.92) { bright[i] = 1; nb++; }
  let bloom = 0;
  if (nb / (w * h) > 0.001) {
    const near = boxBlur(bright, w, h, 6);
    let hs = 0, hc = 0, gs = 0;
    for (let i = 0; i < w * h; i++) {
      gs += Y[i];
      if (!bright[i] && near[i] > 0.08) { hs += Y[i]; hc++; }
    }
    const g = gs / (w * h);
    if (hc > 0) bloom = clamp(((hs / hc - g) / Math.max(0.05, 1 - g) - 0.35) / 0.45, 0, 1);
  }
  return { grainAmount, grainSize, vignette, softness, bloom };
}
