import { describe, expect, it } from 'vitest';
import { analyzeReference } from '../../src/engine';
import { reference } from '../fixtures/images';

describe('reference analysis', () => {
  const film = analyzeReference(reference('warm-film'));
  const cool = analyzeReference(reference('cool-cinematic'));
  const pastel = analyzeReference(reference('faded-pastel'));
  const bw = analyzeReference(reference('bw-contrast'));

  it('extracts up to 6 palette colours with weights summing to 1', () => {
    for (const a of [film, cool, pastel, bw]) {
      expect(a.palette.length).toBeGreaterThan(2);
      expect(a.palette.length).toBeLessThanOrEqual(6);
      expect(a.palette.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 5);
    }
    for (const p of bw.palette) expect(Math.hypot(p.lab[1], p.lab[2])).toBeLessThan(2);
  });

  it('measures tone: faded blacks, contrast', () => {
    expect(pastel.tone.blackPoint).toBeGreaterThan(30);
    expect(film.tone.shadowLift).toBeGreaterThan(0.5);
    expect(bw.tone.contrast).toBeGreaterThan(pastel.tone.contrast + 0.3);
    expect(pastel.tone.highlightRolloff).toBeGreaterThan(0.3);
  });

  it('measures grade and saturation', () => {
    expect(film.grade.whiteBalance).toBeGreaterThan(cool.grade.whiteBalance + 4);
    expect(bw.saturation.overall).toBeLessThan(0.05);
    expect(pastel.saturation.overall).toBeLessThan(cool.saturation.overall * 0.6);
  });

  it('measures texture: grain and vignette', () => {
    expect(film.texture.grainAmount).toBeGreaterThan(0.15);
    expect(bw.texture.grainAmount).toBeGreaterThan(0.15);
    expect(pastel.texture.grainAmount).toBeLessThan(0.1);
    expect(cool.texture.vignette).toBeGreaterThan(0.5);
  });

  it('produces sensible vibe tags', () => {
    expect(film.tags).toEqual(expect.arrayContaining(['warm', 'faded', 'film']));
    expect(cool.tags).toContain('cool');
    expect(cool.tags).not.toContain('faded');
    expect(pastel.tags).toEqual(expect.arrayContaining(['faded', 'pastel', 'low contrast']));
    expect(bw.tags).toEqual(expect.arrayContaining(['b&w', 'high contrast']));
    expect(bw.tags).not.toContain('warm');
    for (const a of [film, cool, pastel, bw]) expect(a.tags.length).toBeLessThanOrEqual(5);
  });
});
