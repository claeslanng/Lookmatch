import { describe, expect, it } from 'vitest';
import { analyzeReference, analyzeSource, buildLut, hueDeg, sampleLut, skinWeight, srgbToLab, labToSrgb, wrapDeg, SKIN_MAX_HUE_SHIFT } from '../../src/engine';
import { dayPhoto, H, reference, W } from '../fixtures/images';
import { renderScene } from '../../scripts/scene';

/** A reference with a strong magenta/green split that would drag skin far off its hue. */
function harshReference() {
  const d = renderScene(W, H, { seed: 5 });
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, d[i] * 1.1 + 30);
    d[i + 1] = d[i + 1] * 0.55;
    d[i + 2] = Math.min(255, d[i + 2] * 1.25 + 20);
  }
  return { data: d, width: W, height: H };
}

const SKIN_LAB: [number, number, number][] = [
  [75, 12, 20], [65, 16, 24], [55, 18, 26], [45, 15, 20], [70, 10, 16], [60, 20, 30],
];

describe('skin protection', () => {
  const ref = analyzeReference(harshReference());
  const src = analyzeSource(dayPhoto());
  const off = buildLut(src, ref, { skin: 0 }).lut;
  const on = buildLut(src, ref, { skin: 1 }).lut;

  it('identifies skin tones and not sky/grass', () => {
    for (const s of SKIN_LAB) expect(skinWeight(...s)).toBeGreaterThan(0.9);
    expect(skinWeight(60, -20, 30)).toBe(0); // grass
    expect(skinWeight(70, -5, -30)).toBe(0); // sky
  });

  it(`limits skin hue shift to about ±${SKIN_MAX_HUE_SHIFT}° when on, and lets it move when off`, () => {
    let maxOn = 0, maxOff = 0;
    for (const s of SKIN_LAB) {
      const rgb = labToSrgb(...s);
      const shift = (lut: typeof on) => {
        const o = sampleLut(lut, rgb[0], rgb[1], rgb[2]);
        const lab = srgbToLab(o[0], o[1], o[2]);
        return Math.abs(wrapDeg(hueDeg(lab[1], lab[2]) - hueDeg(s[1], s[2])));
      };
      maxOn = Math.max(maxOn, shift(on));
      maxOff = Math.max(maxOff, shift(off));
    }
    expect(maxOff).toBeGreaterThan(15);
    // LUT smoothing and trilinear interpolation add a little on top of the hard limit.
    expect(maxOn).toBeLessThan(SKIN_MAX_HUE_SHIFT + 3);
  });

  it('leaves non-skin colours graded the same', () => {
    const blue = labToSrgb(50, 0, -40);
    const a = sampleLut(on, blue[0], blue[1], blue[2]);
    const b = sampleLut(off, blue[0], blue[1], blue[2]);
    for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.01);
  });

  it('still lets a B&W look desaturate skin', () => {
    const bw = analyzeReference(reference('bw-contrast'));
    const lut = buildLut(src, bw, { skin: 1 }).lut;
    for (const s of SKIN_LAB) {
      const rgb = labToSrgb(...s);
      const o = sampleLut(lut, rgb[0], rgb[1], rgb[2]);
      const lab = srgbToLab(o[0], o[1], o[2]);
      expect(Math.hypot(lab[1], lab[2])).toBeLessThan(3);
    }
  });
});
