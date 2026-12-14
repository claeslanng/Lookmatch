import { clamp, hueDeg, lerp, smoothstep, wrapDeg } from '../color';
import type { Vec3 } from '../types';

/** Max hue shift (degrees) and chroma ratio allowed for skin at full protection. */
export const SKIN_MAX_HUE_SHIFT = 8;
export const SKIN_CHROMA_RANGE: [number, number] = [0.8, 1.25];

/** How strongly an (input) Lab colour belongs to the skin-tone range, 0..1, with soft edges. */
export function skinWeight(L: number, a: number, b: number): number {
  const C = Math.hypot(a, b);
  const h = hueDeg(a, b);
  const wh = smoothstep(12, 25, h) * (1 - smoothstep(68, 82, h));
  const wc = smoothstep(6, 12, C) * (1 - smoothstep(50, 62, C));
  const wl = smoothstep(15, 25, L) * (1 - smoothstep(90, 97, L));
  return wh * wc * wl;
}

/**
 * Limit how far a skin-tone input's hue and chroma may move. `strength` 0..1 (0 = off).
 * Lightness is left to the tone curve. `lookChromaGain` is the look's overall chroma ratio:
 * skin may always desaturate as much as the rest of the image does (a B&W look stays B&W).
 */
export function protectSkin(
  input: Vec3, output: Vec3, strength: number, lookChromaGain = 1, target?: { hueShift: number; chromaRatio: number },
): Vec3 {
  if (strength <= 0) return output;
  const w = skinWeight(input[0], input[1], input[2]) * strength;
  if (w <= 0) return output;
  const hin = hueDeg(input[1], input[2]);
  const cin = Math.hypot(input[1], input[2]);
  if (target) {
    // Skin follows the reference's skin, within the same limits.
    const hp = ((hin + clamp(target.hueShift, -SKIN_MAX_HUE_SHIFT, SKIN_MAX_HUE_SHIFT)) * Math.PI) / 180;
    const cp = cin * clamp(target.chromaRatio, Math.min(SKIN_CHROMA_RANGE[0], lookChromaGain), SKIN_CHROMA_RANGE[1]);
    output[1] = lerp(output[1], cp * Math.cos(hp), w);
    output[2] = lerp(output[2], cp * Math.sin(hp), w);
    return output;
  }
  const hout = hueDeg(output[1], output[2]);
  const cout = Math.hypot(output[1], output[2]);
  const hp = ((hin + clamp(wrapDeg(hout - hin), -SKIN_MAX_HUE_SHIFT, SKIN_MAX_HUE_SHIFT)) * Math.PI) / 180;
  const lo = Math.min(SKIN_CHROMA_RANGE[0], lookChromaGain);
  const cp = cin * clamp(cout / Math.max(1e-3, cin), lo, SKIN_CHROMA_RANGE[1]);
  output[1] = lerp(output[1], cp * Math.cos(hp), w);
  output[2] = lerp(output[2], cp * Math.sin(hp), w);
  return output;
}
