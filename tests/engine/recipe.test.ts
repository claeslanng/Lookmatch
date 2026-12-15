import { describe, expect, it } from 'vitest';
import { linearToOklab, srgbToLinear } from '../../src/engine/color';
import { sampleLut } from '../../src/engine/lut';
import { buildRecipeLut, monotoneCurve, recipeFn } from '../../src/engine/recipe';
import { RECIPES } from '../../src/recipes';
import { PRESETS } from '../../src/presets';

const ok = (c: number[]) => linearToOklab(srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2]));

describe('recipe looks', () => {
  it('monotone curve passes through its points and never goes back down', () => {
    const f = monotoneCurve([[0, 0.2], [0.3, 0.25], [0.6, 0.6], [1, 0.9]]);
    expect(f(0)).toBeCloseTo(0.2);
    expect(f(0.6)).toBeCloseTo(0.6);
    let prev = -1;
    for (let x = 0; x <= 1; x += 0.01) { expect(f(x)).toBeGreaterThanOrEqual(prev - 1e-9); prev = f(x); }
  });

  for (const [id, recipe] of Object.entries(RECIPES)) {
    describe(id, () => {
      const f = recipeFn(recipe);
      it('lifts black and rolls off white', () => {
        expect(ok(f([0, 0, 0]))[0]).toBeGreaterThan(0.14);
        expect(ok(f([1, 1, 1]))[0]).toBeLessThan(0.96);
      });
      it('keeps the grey ramp in order and smooth (no banding)', () => {
        let prev = -1, prevStep = 0;
        for (let v = 0; v <= 1.0001; v += 1 / 64) {
          const L = ok(f([v, v, v]))[0];
          expect(L).toBeGreaterThan(prev - 1e-6);
          if (prev >= 0 && v > 0.07) { const step = L - prev; expect(step).toBeLessThan(0.03); if (prevStep) expect(Math.abs(step - prevStep)).toBeLessThan(0.012); prevStep = step; }
          prev = L;
        }
      });
      it('bakes into a finite LUT inside 0..1', () => {
        const lut = buildRecipeLut(recipe, 17);
        expect(lut.data.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)).toBe(true);
        const s = sampleLut(lut, 0.8, 0.6, 0.5);
        expect(s[0]).toBeGreaterThan(s[2]); // skin stays warm
      });
    });
  }

  it('Quiet Mono has no colour beyond its faint tint', () => {
    const f = recipeFn(RECIPES['quiet-mono']);
    for (const c of [[0.9, 0.1, 0.1], [0.1, 0.8, 0.2], [0.2, 0.3, 0.9]]) {
      const [, a, b] = ok(f(c as [number, number, number]));
      expect(Math.hypot(a, b)).toBeLessThan(0.015);
    }
  });

  it('every recipe is a preset with a thumbnail id', () => {
    for (const id of Object.keys(RECIPES)) expect(PRESETS.find((p) => p.id === id)?.recipe).toBe(RECIPES[id]);
  });
});
