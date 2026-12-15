import { clamp, linearToOklab, linearToSrgb, oklabToLinear, srgbToLinear } from './color';
import { LUT_SIZE, type LutData, type Vec3 } from './types';

/**
 * A "recipe" look: a fixed colour grade written as a few readable numbers, built into a LUT here.
 * Unlike the looks taken from a photo, a recipe isn't stretched to match a reference's histogram,
 * so a dark, noisy webcam frame is never pushed brighter or harder than it can take.
 *
 * Everything happens in OKLab (L 0..1, a/b roughly −0.3..0.3), in this order:
 *  1. tone:   OKLab L in → out. Lifted black, a flat stretch through the dark background tones
 *             (that's what hides low-light noise), a steeper slope through faces, a soft white.
 *  2. hues:   per-hue moves (shift the hue, scale its chroma, lighten or darken it), weighted by
 *             chroma so greys are left alone. This is where yellows turn orange and purples fade.
 *  3. chroma: overall saturation with a soft knee, so muted colours keep their colour while loud ones
 *             are compressed (it also keeps colour speckle from turning into confetti).
 *  4. tint:   an a/b colour cast by output lightness: teal blacks, cream highlights and so on.
 */
export interface Recipe {
  /** OKLab L in → out control points, sorted by input, interpolated with a monotone cubic. */
  tone: [number, number][];
  /** Colour cast [L, a, b] by output lightness, interpolated linearly. */
  tint: [number, number, number][];
  /** Hue moves: centre and half-width in degrees (OKLab hue), hue shift in degrees, chroma scale, L shift. */
  hues?: [number, number, number, number, number][];
  /** Chroma = scale × knee × tanh(C / knee). */
  chroma: { scale: number; knee: number };
  /** Black and white: drop all colour after the hue moves (which still lighten or darken by hue), before the tint. */
  mono?: boolean;
}

/** Monotone cubic (Fritsch–Carlson) through the points, clamped at the ends. */
export function monotoneCurve(pts: [number, number][]): (x: number) => number {
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

function linearTable(pts: [number, number, number][], x: number): [number, number] {
  if (x <= pts[0][0]) return [pts[0][1], pts[0][2]];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    if (x <= q[0]) { const t = (x - p[0]) / (q[0] - p[0]); return [p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; }
  }
  const l = pts[pts.length - 1];
  return [l[1], l[2]];
}

/** The recipe as a colour function on sRGB values 0..1. */
export function recipeFn(r: Recipe): (rgb: Vec3, out?: Vec3) => Vec3 {
  const tone = monotoneCurve(r.tone);
  const lab: Vec3 = [0, 0, 0];
  const lin: Vec3 = [0, 0, 0];
  const { scale, knee } = r.chroma;
  return (rgb, out = [0, 0, 0]) => {
    linearToOklab(srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2]), lab);
    let [L, a, b] = lab;
    let C = Math.hypot(a, b);
    let h = Math.atan2(b, a) * (180 / Math.PI);
    let Lshift = 0;
    if (r.hues && C > 1e-5) {
      // Moves fade in with chroma, so near-greys (and the noise in them) stay put.
      const colourful = clamp(C / 0.06, 0, 1);
      let dh = 0, cs = 0, ls = 0, wsum = 0;
      for (const [centre, width, shift, cScale, lShift] of r.hues) {
        const dist = Math.abs((((h - centre) % 360) + 540) % 360 - 180);
        if (dist >= width) continue;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * dist) / width);
        dh += w * shift; cs += w * (cScale - 1); ls += w * lShift; wsum += w;
      }
      if (wsum > 1) { dh /= wsum; cs /= wsum; ls /= wsum; }
      h += dh * colourful;
      C *= 1 + cs * colourful;
      Lshift = ls * colourful;
    }
    C = r.mono ? 0 : scale * knee * Math.tanh(C / knee);
    L = tone(clamp(L + Lshift, 0, 1));
    const [ta, tb] = linearTable(r.tint, L);
    const hr = h * (Math.PI / 180);
    a = C * Math.cos(hr) + ta;
    b = C * Math.sin(hr) + tb;
    oklabToLinear(L, a, b, lin);
    // Out-of-gamut colours: pull chroma in towards grey at the same L until they fit.
    for (let k = 0; k < 8 && (Math.min(lin[0], lin[1], lin[2]) < -1e-4 || Math.max(lin[0], lin[1], lin[2]) > 1 + 1e-4); k++) {
      a = ta + (a - ta) * 0.8; b = tb + (b - tb) * 0.8;
      oklabToLinear(L, a, b, lin);
    }
    out[0] = linearToSrgb(clamp(lin[0], 0, 1));
    out[1] = linearToSrgb(clamp(lin[1], 0, 1));
    out[2] = linearToSrgb(clamp(lin[2], 0, 1));
    return out;
  };
}

/** Bake a recipe into a LUT (red varies fastest, as in .cube). */
export function buildRecipeLut(r: Recipe, size = LUT_SIZE): LutData {
  const f = recipeFn(r);
  const data = new Float32Array(size ** 3 * 3);
  const rgb: Vec3 = [0, 0, 0], o: Vec3 = [0, 0, 0];
  let i = 0;
  for (let bi = 0; bi < size; bi++)
    for (let gi = 0; gi < size; gi++)
      for (let ri = 0; ri < size; ri++) {
        rgb[0] = ri / (size - 1); rgb[1] = gi / (size - 1); rgb[2] = bi / (size - 1);
        f(rgb, o);
        data[i++] = o[0]; data[i++] = o[1]; data[i++] = o[2];
      }
  return { size, data };
}
