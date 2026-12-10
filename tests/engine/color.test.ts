import { describe, expect, it } from 'vitest';
import { labToSrgb, labToSrgbGamut, linearToOklab, oklabToLinear, srgbToLab, wrapDeg } from '../../src/engine/color';

describe('colour conversions', () => {
  it('matches reference Lab values', () => {
    const white = srgbToLab(1, 1, 1);
    expect(white[0]).toBeCloseTo(100, 2);
    expect(Math.abs(white[1])).toBeLessThan(0.01);
    expect(Math.abs(white[2])).toBeLessThan(0.01);
    const red = srgbToLab(1, 0, 0);
    expect(red[0]).toBeCloseTo(53.24, 1);
    expect(red[1]).toBeCloseTo(80.09, 1);
    expect(red[2]).toBeCloseTo(67.2, 1);
  });

  it('round-trips sRGB → Lab → sRGB', () => {
    for (let i = 0; i < 500; i++) {
      const c = [Math.random(), Math.random(), Math.random()];
      const lab = srgbToLab(c[0], c[1], c[2]);
      const back = labToSrgb(lab[0], lab[1], lab[2]);
      for (let k = 0; k < 3; k++) expect(back[k]).toBeCloseTo(c[k], 4);
    }
  });

  it('round-trips OKLab', () => {
    const lab = linearToOklab(0.2, 0.5, 0.8);
    const back = oklabToLinear(lab[0], lab[1], lab[2]);
    expect(back[0]).toBeCloseTo(0.2, 5);
    expect(back[1]).toBeCloseTo(0.5, 5);
    expect(back[2]).toBeCloseTo(0.8, 5);
  });

  it('gamut-maps by reducing chroma, keeping hue', () => {
    const out = labToSrgbGamut(60, 120, 0); // far outside sRGB
    out.forEach((v) => expect(v).toBeGreaterThanOrEqual(0));
    out.forEach((v) => expect(v).toBeLessThanOrEqual(1));
    const lab = srgbToLab(out[0], out[1], out[2]);
    expect(lab[0]).toBeCloseTo(60, 0);
    expect(Math.abs(wrapDeg((Math.atan2(lab[2], lab[1]) * 180) / Math.PI))).toBeLessThan(6);
  });
});
