import type { RGBAImage } from './types';

/**
 * Detect letterbox / pillarbox bars (film stills, screenshots, video frames) so they don't
 * skew the analysis: a black frame drags the black point down, fakes a vignette and takes
 * over the palette.
 *
 * A row or column counts as border when ≥ 92% of its pixels are within ±0.05 luma of its
 * median and darker than 0.3 or very uniform. The robust share (not the std) means a
 * watermark or channel logo sitting in the bar doesn't stop detection. Each side can trim up to
 * 35%, and a side is only trimmed if at least 1% qualifies.
 */
export function detectContent(img: RGBAImage): { x: number; y: number; width: number; height: number } {
  const { data, width: w, height: h } = img;
  const Y = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) Y[i] = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;

  const isBorder = (get: (k: number) => number, n: number) => {
    const vals = new Float32Array(n);
    for (let k = 0; k < n; k++) vals[k] = get(k);
    const sorted = Float32Array.from(vals).sort();
    const med = sorted[n >> 1];
    let near = 0;
    for (let k = 0; k < n; k++) if (Math.abs(vals[k] - med) < 0.05) near++;
    return near / n >= 0.92 && med < 0.3;
  };
  const col = (x: number) => isBorder((k) => Y[k * w + x], h);
  const row = (y: number) => isBorder((k) => Y[y * w + k], w);

  const scan = (n: number, test: (i: number) => boolean, from: 'start' | 'end') => {
    const max = Math.floor(n * 0.35);
    let c = 0;
    while (c < max && test(from === 'start' ? c : n - 1 - c)) c++;
    return c >= Math.max(1, Math.round(n * 0.01)) ? c : 0;
  };
  const left = scan(w, col, 'start');
  const right = scan(w, col, 'end');
  const top = scan(h, row, 'start');
  const bottom = scan(h, row, 'end');
  // Step a pixel further in to skip the soft edge where bar meets picture.
  const pad = (v: number) => (v > 0 ? v + 1 : 0);
  return { x: pad(left), y: pad(top), width: w - pad(left) - pad(right), height: h - pad(top) - pad(bottom) };
}

export function cropRGBA(img: RGBAImage, r: { x: number; y: number; width: number; height: number }): RGBAImage {
  if (r.x === 0 && r.y === 0 && r.width === img.width && r.height === img.height) return img;
  const out = new Uint8ClampedArray(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const s = ((r.y + y) * img.width + r.x) * 4;
    out.set(img.data.subarray(s, s + r.width * 4), y * r.width * 4);
  }
  return { data: out, width: r.width, height: r.height };
}

/** Trim detected bars, unless that would leave too little of the image. */
export function trimBorders(img: RGBAImage): RGBAImage {
  const r = detectContent(img);
  if (r.width < img.width * 0.3 || r.height < img.height * 0.3) return img;
  return cropRGBA(img, r);
}
