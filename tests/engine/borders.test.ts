import { describe, expect, it } from 'vitest';
import { detectContent, trimBorders } from '../../src/engine/borders';
import { analyzeReference } from '../../src/engine/analyze';
import type { RGBAImage } from '../../src/engine/types';

/** A bright warm picture with dark side bars, plus a white "logo" inside the right bar. */
function pillarboxed(w = 400, h = 200, bar = 50): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inBar = x < bar || x >= w - bar;
      const logo = x >= w - 35 && x < w - 15 && y >= h - 30 && y < h - 15;
      const v = inBar ? (logo ? 230 : 18 + ((x * 7 + y * 3) % 5)) : 120 + ((x + y) % 90);
      data.set([v, inBar ? v : v * 0.85, inBar ? v : v * 0.6, 255], i);
    }
  return { data, width: w, height: h };
}

describe('border trimming', () => {
  it('finds pillarbox bars even with a watermark inside one', () => {
    const r = detectContent(pillarboxed());
    expect(r.x).toBeGreaterThanOrEqual(50);
    expect(r.x).toBeLessThanOrEqual(52);
    expect(r.width).toBeGreaterThanOrEqual(296);
    expect(r.width).toBeLessThanOrEqual(300);
    expect(r.y).toBe(0);
    expect(r.height).toBe(200);
  });

  it('leaves dark but textured photos alone', () => {
    const w = 200, h = 150, data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = 10 + ((i * 2654435761) >>> 24) % 60; // noisy low-key image
      data.set([v, v, v, 255], i * 4);
    }
    const img = { data, width: w, height: h };
    expect(trimBorders(img)).toBe(img);
  });

  it('keeps bars out of the black point and palette', () => {
    const a = analyzeReference(pillarboxed());
    const dark = a.palette.filter((p) => p.lab[0] < 15).reduce((s, p) => s + p.weight, 0);
    expect(dark).toBeLessThan(0.05);
  });
});
