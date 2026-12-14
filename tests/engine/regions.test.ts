import { describe, expect, it } from 'vitest';
import { analyzeReference, analyzeSource, buildRegionLuts, sampleLut } from '../../src/engine';
import { srgbToLab } from '../../src/engine/color';
import { DEFAULT_PARAMS, type RegionMask, type RGBAImage } from '../../src/engine/types';

/**
 * A "portrait": a person (an ellipse with a skin-coloured face and a dark shirt) in front of a
 * flat backdrop. Brightness of each part is set per test.
 */
function portrait(o: { bg: [number, number, number]; shirt: [number, number, number]; skin: [number, number, number] }, w = 240, h = 300) {
  const data = new Uint8ClampedArray(w * h * 4);
  const person = new Uint8Array(w * h), skin = new Uint8Array(w * h);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 10;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const face = ((x - w / 2) / (w * 0.14)) ** 2 + ((y - h * 0.28) / (h * 0.13)) ** 2 < 1;
      const body = y > h * 0.42 && Math.abs(x - w / 2) < w * 0.32;
      const hair = !face && ((x - w / 2) / (w * 0.15)) ** 2 + ((y - h * 0.2) / (h * 0.1)) ** 2 < 1;
      const c = hair ? [22, 19, 18] : face ? o.skin : body ? o.shirt : o.bg;
      const n = noise();
      data.set([c[0] + n, c[1] + n, c[2] + n, 255], i * 4);
      person[i] = face || body || hair ? 255 : 0;
      skin[i] = face ? 255 : 0;
    }
  const img: RGBAImage = { data, width: w, height: h };
  const mask: RegionMask = { width: w, height: h, person, skin };
  return { img, mask };
}

const L = (lut: Parameters<typeof sampleLut>[0], c: [number, number, number]) => {
  const o = sampleLut(lut, c[0] / 255, c[1] / 255, c[2] / 255);
  return srgbToLab(o[0], o[1], o[2])[0];
};

// Low-key studio reference: dark backdrop, lit face, dark clothes.
const studio = portrait({ bg: [32, 28, 25], shirt: [40, 40, 42], skin: [214, 160, 130] });
// Snapshot against a white wall.
const snapshot = portrait({ bg: [225, 222, 215], shirt: [30, 30, 32], skin: [200, 150, 128] });

describe('Smart regions', () => {
  const ref = analyzeReference(studio.img, studio.mask);
  it('measures the person, skin and background separately', () => {
    expect(ref.regions?.person).toBeTruthy();
    expect(ref.regions?.background).toBeTruthy();
    expect(ref.regions!.background!.stats.mean[0]).toBeLessThan(15);
  });

  it('darkens a white wall towards the dark backdrop, without cutting the person out', () => {
    const src = analyzeSource(snapshot.img, 384, snapshot.mask);
    const r = buildRegionLuts(ref, src, DEFAULT_PARAMS)!;
    expect(r).toBeTruthy();
    const wall0 = srgbToLab(225 / 255, 222 / 255, 215 / 255)[0], face0 = srgbToLab(200 / 255, 150 / 255, 128 / 255)[0];
    const wall = L(r.background, [225, 222, 215]);
    const face = L(r.person, [200, 150, 128]);
    expect(wall).toBeLessThan(wall0 - 12); // the wall moves towards the studio backdrop (was ≈ 88)
    expect(face).toBeGreaterThan(55); // the face stays lit
    // …but only so far: a wall crushed to black around a lit face reads as a cut-out.
    expect((wall - wall0) - (face - face0)).toBeGreaterThan(-26);
    // The shirt stays dark (no lifted blacks).
    expect(L(r.person, [30, 30, 32])).toBeLessThan(22);
  });

  it("never copies the reference person's clothes or skin tone", () => {
    // Reference subject in a bright blue jacket with darker skin; my photo: black hoodie, lighter skin.
    const blueJacket = portrait({ bg: [120, 100, 70], shirt: [110, 140, 220], skin: [120, 80, 60] });
    const mine = portrait({ bg: [200, 185, 160], shirt: [28, 28, 30], skin: [205, 155, 130] });
    const a = analyzeReference(blueJacket.img, blueJacket.mask);
    const r = buildRegionLuts(a, analyzeSource(mine.img, 384, mine.mask), DEFAULT_PARAMS)!;
    const hoodie = sampleLut(r.person, 28 / 255, 28 / 255, 30 / 255);
    const hb = srgbToLab(hoodie[0], hoodie[1], hoodie[2]);
    expect(hb[0]).toBeLessThan(25); // stays black, not lifted to the jacket's brightness
    expect(hb[2]).toBeGreaterThan(-6); // and doesn't turn blue (the backdrop's warm cast is fine)
    expect(Math.hypot(hb[1], hb[2])).toBeLessThan(20);
    const face = sampleLut(r.person, 205 / 255, 155 / 255, 130 / 255);
    expect(srgbToLab(face[0], face[1], face[2])[0]).toBeGreaterThan(55); // my skin isn't darkened to theirs
  });

  it('keeps a night shot dark: the backdrop follows the person, not the reference', () => {
    const night = portrait({ bg: [14, 16, 24], shirt: [12, 12, 14], skin: [70, 52, 45] });
    const brightRef = portrait({ bg: [200, 215, 235], shirt: [60, 70, 90], skin: [220, 170, 140] });
    const a = analyzeReference(brightRef.img, brightRef.mask);
    const src = analyzeSource(night.img, 384, night.mask);
    const r = buildRegionLuts(a, src, DEFAULT_PARAMS)!;
    // Person keeps (most of) its night key, so the sky must not jump to daylight.
    expect(r.exposure.person).toBeLessThan(0.3);
    expect(L(r.background, [14, 16, 24])).toBeLessThan(55);
  });

  it('keeps neutral prints and ink neutral on a skin-heavy person (no teal)', () => {
    // Lots of warm skin, a black shirt: the light tones of the person are nearly all skin.
    const mine = portrait({ bg: [225, 222, 215], shirt: [30, 30, 32], skin: [215, 160, 135] });
    const r = buildRegionLuts(ref, analyzeSource(mine.img, 384, mine.mask), DEFAULT_PARAMS)!;
    for (const g of [120, 170, 215]) {
      const o = sampleLut(r.person, g / 255, g / 255, g / 255);
      const [, a, b] = srgbToLab(o[0], o[1], o[2]);
      // The reference's warm-brown cast is fine; teal (was a* ≈ −10, b* ≈ −10) is not.
      expect(Math.hypot(a, b)).toBeLessThan(10);
      expect(a).toBeGreaterThan(-4);
      expect(b).toBeGreaterThan(-4);
    }
  });

  it("moves skin towards the reference's skin: warmer for a golden reference", () => {
    const golden = portrait({ bg: [40, 36, 30], shirt: [40, 40, 42], skin: [215, 160, 100] });
    const pink = portrait({ bg: [40, 36, 30], shirt: [40, 40, 42], skin: [215, 150, 160] });
    const mine = portrait({ bg: [225, 222, 215], shirt: [30, 30, 32], skin: [205, 150, 130] });
    const src = analyzeSource(mine.img, 384, mine.mask);
    const hue = (a: ReturnType<typeof analyzeReference>) => {
      const o = sampleLut(buildRegionLuts(a, src, DEFAULT_PARAMS)!.person, 205 / 255, 150 / 255, 130 / 255);
      const [, x, y] = srgbToLab(o[0], o[1], o[2]);
      return (Math.atan2(y, x) * 180) / Math.PI;
    };
    const hg = hue(analyzeReference(golden.img, golden.mask)), hp = hue(analyzeReference(pink.img, pink.mask));
    expect(hg - hp).toBeGreaterThan(6);
    expect(hg - hp).toBeLessThan(30); // a shift, not a repaint
  });

  it('falls back to one grade when either image has no person', () => {
    const noMask = analyzeSource(snapshot.img);
    expect(buildRegionLuts(ref, noMask, DEFAULT_PARAMS)).toBeNull();
    const empty: RegionMask = { ...snapshot.mask, person: new Uint8Array(snapshot.mask.person.length), skin: new Uint8Array(snapshot.mask.skin.length) };
    expect(analyzeSource(snapshot.img, 384, empty).regions).toBeUndefined();
  });
});
