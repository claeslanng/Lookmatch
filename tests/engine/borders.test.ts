import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { detectContent, trimBorders } from '../../src/engine/borders';
import { analyzeReference } from '../../src/engine/analyze';
import type { RGBAImage } from '../../src/engine/types';
import { dayPhoto, GRADES, nightPhoto, reference } from '../fixtures/images';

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

  // Framing and aspect ratio are not part of a look: the same picture must analyse the same
  // however it is framed.
  it.each([
    ['pillarbox, black', { l: 60, r: 60, t: 0, b: 0, rgb: [8, 8, 8] }],
    ['letterbox, black, one side with a logo', { l: 0, r: 0, t: 40, b: 40, rgb: [0, 0, 0], logo: true }],
    ['white frame', { l: 24, r: 24, t: 24, b: 24, rgb: [250, 250, 250] }],
    ['grey screenshot margins', { l: 30, r: 30, t: 0, b: 0, rgb: [128, 128, 130] }],
  ] as const)('%s → same analysis as the bare picture', (_, f) => {
    const pic = reference('cool-cinematic');
    const bare = analyzeReference(pic);
    const framed = analyzeReference(frame(pic, f));
    expect(Math.abs(framed.tone.blackPoint - bare.tone.blackPoint)).toBeLessThan(1.5);
    expect(Math.abs(framed.tone.whitePoint - bare.tone.whitePoint)).toBeLessThan(1.5);
    expect(Math.abs(framed.tone.contrast - bare.tone.contrast)).toBeLessThan(0.03);
    expect(Math.abs(framed.texture.vignette - bare.texture.vignette)).toBeLessThan(0.1);
    expect(Math.abs(framed.grade.whiteBalance - bare.grade.whiteBalance)).toBeLessThan(1);
    expect(framed.tags).toEqual(bare.tags);
  });

  it('leaves unframed pictures whole, including a dark night shot', () => {
    for (const img of [nightPhoto(), dayPhoto(), ...GRADES.map((g) => reference(g))])
      expect(detectContent(img)).toEqual({ x: 0, y: 0, width: img.width, height: img.height });
  });

  it('leaves the real night sample whole (its dark edges are picture, not bars)', async () => {
    const { data, info } = await sharp('public/samples/photo-night.jpg').resize(512).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
    expect(detectContent(img)).toEqual({ x: 0, y: 0, width: img.width, height: img.height });
  });

  it('keeps a plain sky or wall along one edge (not a frame)', () => {
    const pic = dayPhoto();
    const sky = frame(pic, { l: 0, r: 0, t: 60, b: 0, rgb: [150, 190, 235] });
    const r = detectContent(sky);
    expect(r.y).toBe(0);
    expect(r.height).toBe(sky.height);
  });
});

type Frame = { l: number; r: number; t: number; b: number; rgb: readonly number[]; logo?: boolean };

/** Put a picture inside a flat frame, like a film still, screenshot or Instagram border. */
function frame(pic: RGBAImage, f: Frame): RGBAImage {
  const w = pic.width + f.l + f.r, h = pic.height + f.t + f.b;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const px = x - f.l, py = y - f.t;
      if (px >= 0 && py >= 0 && px < pic.width && py < pic.height) {
        data.set(pic.data.subarray((py * pic.width + px) * 4, (py * pic.width + px) * 4 + 4), i);
      } else {
        const logo = f.logo && y >= h - f.b + 8 && y < h - 8 && x > w - 90 && x < w - 20;
        data.set(logo ? [235, 235, 235, 255] : [f.rgb[0], f.rgb[1], f.rgb[2], 255], i);
      }
    }
  return { data, width: w, height: h };
}
