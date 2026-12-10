import type { GradeAnalysis, SaturationAnalysis, TextureAnalysis, ToneAnalysis } from './types';

interface Rule {
  tag: string;
  score: (t: ToneAnalysis, g: GradeAnalysis, s: SaturationAnalysis, x: TextureAnalysis) => number;
}

const pos = (x: number) => Math.max(0, x);
const hueNear = (h: number, c: number, width: number) => {
  const d = Math.abs(((h - c + 540) % 360) - 180);
  return Math.max(0, 1 - d / width);
};

/**
 * Rule-based vibe tags. Each rule returns a score; > 0 fires, higher = more characteristic.
 * Thresholds were tuned on the bundled samples (see tests/engine/tags.test.ts).
 */
const RULES: Rule[] = [
  { tag: 'b&w', score: (_t, _g, s) => pos(0.12 - s.overall) * 20 },
  { tag: 'warm', score: (_t, g, s) => (s.overall < 0.12 ? 0 : pos(g.whiteBalance + 0.4 * (g.midtones.strength * Math.cos(((g.midtones.hue - 70) * Math.PI) / 180)) - 4) / 6) },
  { tag: 'cool', score: (_t, g, s) => (s.overall < 0.12 ? 0 : pos(-g.whiteBalance - 3) / 6) },
  { tag: 'faded', score: (t) => pos(t.shadowLift - 0.4) * 3 },
  { tag: 'matte', score: (t) => pos(t.shadowLift - 0.15) * pos(t.highlightRolloff - 0.2) * 8 },
  { tag: 'low contrast', score: (t) => pos(0.55 - t.contrast) * 4 },
  { tag: 'high contrast', score: (t) => pos(t.contrast - 0.78) * 5 },
  { tag: 'muted', score: (_t, _g, s) => (s.overall < 0.12 ? 0 : pos(0.7 - s.overall) * 3) },
  { tag: 'vivid', score: (_t, _g, s) => pos(s.overall - 1.25) * 2 },
  { tag: 'teal & orange', score: (_t, g) =>
      hueNear(g.shadows.hue, 220, 50) * hueNear(g.highlights.hue, 65, 40) * Math.min(1, g.shadows.strength / 4) * Math.min(1, g.highlights.strength / 6) * 2 },
  { tag: 'pastel', score: (t, _g, s) => (s.overall > 0.15 && s.overall < 0.8 && t.shadowLift > 0.3 ? 1 : 0) },
  { tag: 'film', score: (t, _g, _s, x) => pos(x.grainAmount - 0.15) * 2 + (x.grainAmount > 0.15 && t.shadowLift > 0.15 ? 0.5 : 0) },
  { tag: 'grainy', score: (_t, _g, _s, x) => pos(x.grainAmount - 0.5) * 2 },
  { tag: 'moody', score: (t) => (t.contrast > 0.5 && t.histogramL.slice(0, 24).reduce((a, b) => a + b, 0) > t.histogramL.slice(40).reduce((a, b) => a + b, 0) * 1.6 ? 0.8 : 0) },
  { tag: 'bright', score: (t) => (t.histogramL.slice(40).reduce((a, b) => a + b, 0) > t.histogramL.slice(0, 24).reduce((a, b) => a + b, 0) * 2 ? 0.6 : 0) },
  { tag: 'vignette', score: (_t, _g, _s, x) => pos(x.vignette - 0.35) * 2 },
  { tag: 'soft', score: (_t, _g, _s, x) => pos(x.softness - 0.88) * 4 },
  { tag: 'dreamy', score: (_t, _g, _s, x) => pos(x.bloom - 0.3) * 2 },
];

export function vibeTags(t: ToneAnalysis, g: GradeAnalysis, s: SaturationAnalysis, x: TextureAnalysis, max = 5): string[] {
  const scored = RULES.map((r) => ({ tag: r.tag, s: r.score(t, g, s, x) })).filter((r) => r.s > 0);
  scored.sort((a, b) => b.s - a.s);
  const out: string[] = [];
  for (const r of scored) {
    // Avoid contradictory or redundant pairs.
    if (r.tag === 'matte' && out.includes('faded')) continue;
    if (r.tag === 'grainy' && out.includes('film')) continue;
    out.push(r.tag);
    if (out.length >= max) break;
  }
  return out;
}
