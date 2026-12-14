import type { LookAnalysis } from './types';

/**
 * Look families: broad mood and colour groups for browsing looks ("warm and dark", "nature greens"…).
 * A look's family is worked out from its analysis, so saved looks are grouped without any tagging.
 */
export type FamilyId = 'classic' | 'warm' | 'moody' | 'night' | 'nature' | 'soft' | 'mono';

export const FAMILIES: { id: FamilyId; label: string }[] = [
  // Well-known grading styles (orange & teal, bleach bypass…). Only built-in looks: never worked out from an analysis.
  { id: 'classic', label: 'Classics' },
  { id: 'warm', label: 'Warm' },
  { id: 'moody', label: 'Cool & moody' },
  { id: 'night', label: 'Night & neon' },
  { id: 'nature', label: 'Nature' },
  { id: 'soft', label: 'Soft & bright' },
  { id: 'mono', label: 'Black & white' },
];

export const familyLabel = (id: FamilyId) => FAMILIES.find((f) => f.id === id)?.label ?? id;

/** Share of the palette (by weight) in a Lab hue range, counting only swatches with at least minChroma. */
function paletteShare(a: LookAnalysis, from: number, to: number, minChroma = 12): number {
  let hit = 0, total = 0;
  for (const c of a.palette) {
    total += c.weight;
    const chroma = Math.hypot(c.lab[1], c.lab[2]);
    if (chroma < minChroma) continue;
    const h = ((Math.atan2(c.lab[2], c.lab[1]) * 180) / Math.PI + 360) % 360;
    if (h >= from && h <= to) hit += c.weight;
  }
  return total ? hit / total : 0;
}

/** Fraction of the luminance histogram above / below a bin (64 bins). */
function histShare(a: LookAnalysis, fromBin: number, toBin: number): number {
  const h = a.tone.histogramL;
  let s = 0, t = 0;
  for (let i = 0; i < h.length; i++) {
    t += h[i];
    if (i >= fromBin && i < toBin) s += h[i];
  }
  return t ? s / t : 0;
}

/** The family a look belongs to. Ordered checks: tuned on the bundled samples (tests/engine/families.test.ts). */
export function lookFamily(a: LookAnalysis): FamilyId {
  const g = a.grade;
  if (a.saturation.overall < 0.12 || a.tags.includes('b&w')) return 'mono';
  // Night & neon: mostly dark, with strong colour in what light there is.
  if (histShare(a, 0, 24) > 0.45 && a.saturation.overall > 0.3) return 'night';
  // Soft & bright: mostly light, with almost nothing in the deep shadows.
  const bright = histShare(a, 40, 64);
  const dark = histShare(a, 0, 24);
  if ((bright > 0.4 && dark < 0.08) || a.tags.includes('pastel')) return 'soft';
  // Nature: a green cast in the midtones, or a palette dominated by strong greens (Lab hue ~115–175°).
  const greenMid = g.midtones.hue > 115 && g.midtones.hue < 175 && g.midtones.strength > 12;
  if (greenMid || paletteShare(a, 115, 175, 25) > 0.35) return 'nature';
  // Warm: amber/orange highlights, or a warm white balance.
  const warmHi = g.highlights.hue > 35 && g.highlights.hue < 110 && g.highlights.strength > 5;
  if (warmHi || g.whiteBalance > 2 || a.tags.includes('warm')) return 'warm';
  return 'moody';
}
