import { linearToOklab, linearToSrgb, oklabToLinear, srgbToLinear } from './color';
import { sampleLut } from './lut';
import type { LutData, Vec3 } from './types';

/**
 * CPU mirror of the GRADE shader and FINISH's vignette (no grain or bloom), used to verify
 * GPU exports in the end-to-end tests. Keep in sync with src/gl/shaders.ts.
 */
export interface ReferenceParams {
  intensity: number;
  color: number;
  tone: number;
  saturation: number;
  vignette: number;
}

export function renderReference(lut: LutData, data: ArrayLike<number>, w: number, h: number, p: ReferenceParams): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const lutc: Vec3 = [0, 0, 0];
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [0, 0, 0];
  const lin: Vec3 = [0, 0, 0];
  const vig = p.vignette * p.intensity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const src = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
      sampleLut(lut, src[0], src[1], src[2], lutc);
      linearToOklab(srgbToLinear(src[0]), srgbToLinear(src[1]), srgbToLinear(src[2]), a);
      linearToOklab(srgbToLinear(lutc[0]), srgbToLinear(lutc[1]), srgbToLinear(lutc[2]), b);
      const L = a[0] + (b[0] - a[0]) * p.tone;
      const ca = Math.hypot(a[1], a[2]);
      const cb = Math.hypot(b[1], b[2]);
      const ha = Math.atan2(a[2], a[1]);
      const hb = Math.atan2(b[2], b[1]);
      let d = hb - ha;
      d -= 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
      const hh = ca < 1e-4 ? hb : cb < 1e-4 ? ha : ha + p.color * d;
      const C = ca + (cb - ca) * p.saturation;
      oklabToLinear(L, C * Math.cos(hh), C * Math.sin(hh), lin);
      // GPU image is bottom-up, but vignette is symmetric so y orientation doesn't matter.
      const gx = (x + 0.5) / w, gy = (y + 0.5) / h;
      const px = (gx - 0.5) * 2, py = (gy - 0.5) * 2;
      const vf = 1 - vig * 0.6 * Math.pow((px * px + py * py) * 0.5, 1.25);
      for (let c = 0; c < 3; c++) {
        const graded = linearToSrgb(Math.min(1, Math.max(0, lin[c])));
        const mixed = src[c] + (graded - src[c]) * p.intensity;
        out[i + c] = Math.round(Math.min(1, Math.max(0, mixed * vf)) * 255);
      }
      out[i + 3] = 255;
    }
  }
  return out;
}
