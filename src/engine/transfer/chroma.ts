import { clamp, hueBandWeights, hueDeg, smoothstep } from '../color';
import { lumABAt, zoneABAt } from '../stats';
import { HUE_BANDS, type LabStats } from '../types';

export interface ChromaTransfer {
  globalGain: number;
  bandRel: Float32Array;
}

/**
 * Colour transfer for a*b*, conditioned on tonal zone: the mean a*b* of each zone (shadows …
 * highlights, by the image's *own* percentiles) is replaced by the reference's, which carries
 * split toning across. Spread around the zone mean is scaled by the chroma ratio (Reinhard's
 * σ-matching), modulated per hue band so e.g. "muted greens, rich reds" transfer too.
 */
export function buildChroma(src: LabStats, ref: LabStats): ChromaTransfer {
  const globalGain = clamp(ref.chromaSpread / Math.max(1, src.chromaSpread), 0, 2.2);
  const meanBand = (s: LabStats) => {
    let c = 0, w = 0;
    for (let k = 0; k < HUE_BANDS; k++) { c += s.bandChroma[k] * s.bandWeight[k]; w += s.bandWeight[k]; }
    return w > 0 ? c / w : 1;
  };
  const mr = Math.max(1, meanBand(ref));
  const ms = Math.max(1, meanBand(src));
  const bandRel = new Float32Array(HUE_BANDS);
  for (let k = 0; k < HUE_BANDS; k++) {
    // Without enough evidence in either image, leave the band alone.
    if (ref.bandWeight[k] < 0.004 || src.bandWeight[k] < 0.004) { bandRel[k] = 1; continue; }
    bandRel[k] = clamp((ref.bandChroma[k] / mr) / Math.max(0.05, src.bandChroma[k] / ms), 0.5, 1.6);
  }
  return { globalGain, bandRel };
}

const TINT_CAP = 14;
const wTmp = new Float32Array(HUE_BANDS);
const mS: [number, number] = [0, 0];
const mR: [number, number] = [0, 0];

export function applyChroma(
  ct: ChromaTransfer, src: LabStats, ref: LabStats, p: number, a: number, b: number, out: [number, number],
  lIn?: number, lOut?: number,
): [number, number] {
  // The grade's tint is read at the colour's lightness: "what colour are the reference's
  // L*≈30 pixels". Matching by percentile instead would hand my black T-shirt whatever
  // happened to fill that percentile in the reference — e.g. somebody's blue jacket.
  if (lIn === undefined || lOut === undefined || !lumABAt(src, lIn, mS) || !lumABAt(ref, lOut, mR)) {
    zoneABAt(src, p, mS);
    zoneABAt(ref, p, mR);
  }
  // A grade tints by a modest amount around the reference's overall cast; a zone that is far
  // more colourful than that is content (a jacket, a neon sign), so its pull is capped.
  const sa = mR[0] - ref.neutralAB[0], sb = mR[1] - ref.neutralAB[1];
  const sh = Math.hypot(sa, sb);
  if (sh > 1e-6) {
    const k = (TINT_CAP * Math.tanh(sh / TINT_CAP)) / sh;
    mR[0] = ref.neutralAB[0] + sa * k;
    mR[1] = ref.neutralAB[1] + sb * k;
  }
  // A near-neutral input (a white print, grey ink, a white wall) is measured against the
  // photo's neutral cast, not against its average at that lightness: in a portrait the light
  // tones are mostly skin, and "less orange than skin" would otherwise come out teal.
  const kn = 1 - smoothstep(5, 14, Math.hypot(a - src.neutralAB[0], b - src.neutralAB[1]));
  if (kn > 0) {
    mS[0] += (src.neutralAB[0] - mS[0]) * kn;
    mS[1] += (src.neutralAB[1] - mS[1]) * kn;
  }
  const da = a - mS[0];
  const db = b - mS[1];
  const C = Math.hypot(da, db);
  let band = 1;
  if (C > 2) {
    hueBandWeights(hueDeg(da, db), wTmp);
    let s = 0;
    for (let k = 0; k < HUE_BANDS; k++) s += wTmp[k] * ct.bandRel[k];
    band = 1 + (s - 1) * smoothstep(2, 10, C);
  }
  let g = ct.globalGain * band;
  if (g > 1) {
    // Near-neutrals (a white wall, black ink, a grey print) carry only a camera's faint cast.
    // Boosting that cast by the look's chroma ratio paints them teal or blue; they get the
    // look's tint (mR) instead, and the boost ramps in as colours become real colours.
    g = 1 + (g - 1) * smoothstep(3, 12, C);
    // Roll the boost off for colours already beyond the source's typical chroma: Reinhard's
    // σ-ratio is fitted to the bulk of the distribution, not to its saturated tail.
    const k = C / (2.5 * Math.max(4, src.chromaSpread));
    g = 1 + (g - 1) / (1 + k * k);
  }
  out[0] = mR[0] + da * g;
  out[1] = mR[1] + db * g;
  return out;
}
