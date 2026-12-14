import type { RGBAImage } from './types';

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * Find the picture inside any framing: letterbox / pillarbox bars from film stills and video
 * frames, white Instagram-style frames, flat screenshot margins. Framing and aspect ratio are
 * not part of a look, so analysis only ever sees the picture itself.
 *
 * A row or column is framing when nearly all its pixels share one colour:
 * - dark bars (luma < 0.3): ≥ 98% of pixels within tolerance; lines carrying a channel logo
 *   or subtitles are crossed. (Real bars are flat; the dark edge of a night photo only looks flat,
 *   ~93% of it, and must never be cut out.)
 * - light or coloured frames: ≥ 97% within tolerance.
 * Either way the opposite side needs a matching frame of similar colour and size. That keeps
 * a night sky, a clear sky or a plain wall at one edge of a real photo from being cut away.
 * Short gaps (a logo, a subtitle) inside a bar are bridged. Each side trims at most 35%.
 */
export function detectContent(img: RGBAImage): Rect {
  const { data, width: w, height: h } = img;
  const px = (x: number, y: number) => (y * w + x) * 4;

  type Line = { ok: boolean; weak: boolean; dark: boolean; rgb: [number, number, number] };
  const line = (n: number, at: (k: number) => number): Line => {
    const ch: Float32Array[] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let k = 0; k < n; k++) {
      const i = at(k);
      ch[0][k] = data[i] / 255; ch[1][k] = data[i + 1] / 255; ch[2][k] = data[i + 2] / 255;
    }
    const med = ch.map((c) => Float32Array.from(c).sort()[n >> 1]) as [number, number, number];
    let near = 0;
    for (let k = 0; k < n; k++)
      if (Math.max(Math.abs(ch[0][k] - med[0]), Math.abs(ch[1][k] - med[1]), Math.abs(ch[2][k] - med[2])) < 0.05) near++;
    const dark = 0.2126 * med[0] + 0.7152 * med[1] + 0.0722 * med[2] < 0.3;
    // weak: mostly bar with something drawn on it (a logo, subtitles).
    return { ok: near / n >= (dark ? 0.98 : 0.97), weak: dark && near / n >= 0.55, dark, rgb: med };
  };
  const colAt = (x: number) => line(h, (k) => px(x, k));
  const rowAt = (y: number) => line(w, (k) => px(k, y));

  type Side = { size: number; dark: boolean; rgb: [number, number, number] };
  const scan = (n: number, get: (i: number) => Line, fromEnd: boolean): Side => {
    const max = Math.floor(n * 0.35);
    const first = get(fromEnd ? n - 1 : 0);
    if (!first.ok) return { size: 0, dark: false, rgb: first.rgb };
    // Take the deepest clean frame line. Lines with a logo or subtitles on them (weak) are
    // crossed, as are a few odd lines, as long as a clean frame line lies beyond them.
    let c = 1, ok = 1;
    for (let k = 1; k < max; k++) {
      const l = get(fromEnd ? n - 1 - k : k);
      const same = l.ok && dist(l.rgb, first.rgb) <= 0.08;
      if (same) ok++;
      const weak = l.weak && dist(l.rgb, first.rgb) <= 0.08;
      if (!weak && ok / (k + 1) < 0.75) break;
      if (same) c = k + 1;
    }
    const minSize = Math.max(2, Math.round(n * 0.01));
    return { size: c >= minSize ? c : 0, dark: first.dark, rgb: first.rgb };
  };

  // Frames come in matching pairs (both sides of a letterbox, all round a white border). A
  // one-sided "bar" is almost always picture: a night sky, a plain wall, a studio backdrop.
  const pairUp = (a: Side, b: Side, n: number): [number, number] => {
    const max = Math.floor(n * 0.35);
    const real = (s: Side) => s.size > 0 && s.size < max - 1; // ran to the limit: no edge found
    const match =
      real(a) && real(b) &&
      a.dark === b.dark &&
      dist(a.rgb, b.rgb) < 0.1 &&
      Math.abs(a.size - b.size) <= Math.max(3, 0.5 * Math.max(a.size, b.size), n * 0.02);
    return match ? [a.size, b.size] : [0, 0];
  };

  const [left, right] = pairUp(scan(w, colAt, false), scan(w, colAt, true), w);
  const [top, bottom] = pairUp(scan(h, rowAt, false), scan(h, rowAt, true), h);
  // Step a pixel past the soft edge where frame meets picture (scaling blurs it).
  const pad = (v: number) => (v > 0 ? v + Math.max(1, Math.round(Math.min(w, h) * 0.004)) : 0);
  return { x: pad(left), y: pad(top), width: w - pad(left) - pad(right), height: h - pad(top) - pad(bottom) };
}

function dist(a: [number, number, number], b: [number, number, number]) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

export function cropRGBA(img: RGBAImage, r: Rect): RGBAImage {
  if (r.x === 0 && r.y === 0 && r.width === img.width && r.height === img.height) return img;
  const out = new Uint8ClampedArray(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const s = ((r.y + y) * img.width + r.x) * 4;
    out.set(img.data.subarray(s, s + r.width * 4), y * r.width * 4);
  }
  return { data: out, width: r.width, height: r.height };
}

/** Trim detected framing, unless that would leave too little of the image. */
export function trimBorders(img: RGBAImage): RGBAImage {
  const r = detectContent(img);
  if (r.width < img.width * 0.3 || r.height < img.height * 0.3) return img;
  return cropRGBA(img, r);
}
