import { gaussian, labToSrgbGamut, rng, srgbToLab } from './color';
import { computeStats } from './stats';
import type { LabStats, Vec3 } from './types';

/**
 * The canonical "average well-exposed photo": a synthetic Lab distribution used as the
 * source when building a portable LUT (for live camera and .cube export), where there is
 * no single "my photo" to measure.
 *
 * L* is broad and centred (mean ≈ 50, std ≈ 22); a* and b* are neutral on average with a
 * chroma spread typical of everyday photos, narrowing towards black and white.
 */
let cached: { stats: LabStats; sample: Float32Array } | null = null;

export function getPrior(): { stats: LabStats; sample: Float32Array } {
  if (cached) return cached;
  const rand = rng(1234);
  const n = 16384;
  const sample = new Float32Array(n * 3);
  const rgb: Vec3 = [0, 0, 0];
  const lab: Vec3 = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    // Sum of uniforms → bell-ish, slightly flattened.
    const u = (rand() + rand() + rand()) / 3;
    const L = Math.min(99, Math.max(1, 50 + (u - 0.5) * 2 * 66));
    const taper = Math.sin((Math.PI * L) / 100); // less chroma near black / white
    const a = gaussian(rand) * 14 * taper;
    const b = gaussian(rand) * 16 * taper;
    // Round-trip through sRGB so every prior colour is displayable.
    labToSrgbGamut(L, a, b, rgb);
    srgbToLab(rgb[0], rgb[1], rgb[2], lab);
    sample[i * 3] = lab[0];
    sample[i * 3 + 1] = lab[1];
    sample[i * 3 + 2] = lab[2];
  }
  cached = { stats: computeStats(sample), sample };
  return cached;
}
