import type { Vec3 } from './types';

// sRGB (D65) ⇄ linear ⇄ XYZ ⇄ CIE Lab, plus OKLab. All RGB values are 0..1.

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** 8-bit sRGB → linear lookup table. */
export const SRGB8_TO_LINEAR = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) t[i] = srgbToLinear(i / 255);
  return t;
})();

const XN = 0.95047;
const YN = 1.0;
const ZN = 1.08883;
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

function fLab(t: number): number {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}
function fLabInv(t: number): number {
  const t3 = t * t * t;
  return t3 > EPS ? t3 : (116 * t - 16) / KAPPA;
}

export function linearToLab(r: number, g: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / XN;
  const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / YN;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / ZN;
  const fx = fLab(x);
  const fy = fLab(y);
  const fz = fLab(z);
  out[0] = 116 * fy - 16;
  out[1] = 500 * (fx - fy);
  out[2] = 200 * (fy - fz);
  return out;
}

export function labToLinear(L: number, a: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fLabInv(fx) * XN;
  const y = (L > KAPPA * EPS ? fy * fy * fy : L / KAPPA) * YN;
  const z = fLabInv(fz) * ZN;
  out[0] = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  out[1] = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  out[2] = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return out;
}

export function srgbToLab(r: number, g: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  return linearToLab(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b), out);
}

/** Lab → sRGB 0..1, NOT clamped (values outside 0..1 mean out of gamut). */
export function labToSrgb(L: number, a: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  labToLinear(L, a, b, out);
  out[0] = linearToSrgb(Math.max(0, out[0])) + Math.min(0, out[0]);
  out[1] = linearToSrgb(Math.max(0, out[1])) + Math.min(0, out[1]);
  out[2] = linearToSrgb(Math.max(0, out[2])) + Math.min(0, out[2]);
  return out;
}

function inGamut(c: Vec3, tol = 1e-4): boolean {
  return c[0] >= -tol && c[0] <= 1 + tol && c[1] >= -tol && c[1] <= 1 + tol && c[2] >= -tol && c[2] <= 1 + tol;
}

/**
 * Lab → sRGB, bringing out-of-gamut colours back along the line towards a grey anchor
 * (keeping hue) instead of clipping each channel, which would shift the hue.
 *
 * The anchor's lightness is pulled towards the middle: reducing chroma at *constant* L* is
 * discontinuous near the sRGB cusps (e.g. bright yellow, where the allowed chroma collapses
 * within a few degrees of hue), which shows up as hard steps in a LUT.
 */
export function labToSrgbGamut(L: number, a: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const Lc = Math.min(100, Math.max(0, L));
  labToSrgb(Lc, a, b, out);
  if (!inGamut(out)) {
    const L0 = Math.min(65, Math.max(40, Lc));
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      labToSrgb(L0 + (Lc - L0) * mid, a * mid, b * mid, out);
      if (inGamut(out)) lo = mid;
      else hi = mid;
    }
    labToSrgb(L0 + (Lc - L0) * lo, a * lo, b * lo, out);
  }
  out[0] = Math.min(1, Math.max(0, out[0]));
  out[1] = Math.min(1, Math.max(0, out[1]));
  out[2] = Math.min(1, Math.max(0, out[2]));
  return out;
}

/** RGBA8 pixels → packed Lab Float32Array (3 per pixel), taking every `step`-th pixel. */
export function rgbaToLab(data: ArrayLike<number>, step = 1): Float32Array {
  const n = Math.floor(data.length / 4 / step);
  const out = new Float32Array(n * 3);
  const tmp: Vec3 = [0, 0, 0];
  for (let i = 0, p = 0; i < n; i++, p += 4 * step) {
    linearToLab(SRGB8_TO_LINEAR[data[p]], SRGB8_TO_LINEAR[data[p + 1]], SRGB8_TO_LINEAR[data[p + 2]], tmp);
    out[i * 3] = tmp[0];
    out[i * 3 + 1] = tmp[1];
    out[i * 3 + 2] = tmp[2];
  }
  return out;
}

// --- OKLab (used by the shader's fine-tune split; CPU copy for the reference renderer) ---

export function linearToOklab(r: number, g: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return out;
}

export function oklabToLinear(L: number, a: number, b: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out[0] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[2] = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return out;
}

export function hueDeg(a: number, b: number): number {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
}

/** Wrap an angle difference to -180..180. */
export function wrapDeg(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

/** Hue band index (0..7) from Lab hue. Bands are centred on typical photo hues. */
const BAND_CENTRES = [30, 60, 90, 140, 200, 260, 305, 345];
export function hueBandWeights(h: number, out: Float32Array): Float32Array {
  // Linear interpolation between the two nearest band centres (circular).
  out.fill(0);
  const n = BAND_CENTRES.length;
  for (let i = 0; i < n; i++) {
    const c0 = BAND_CENTRES[i];
    const c1 = BAND_CENTRES[(i + 1) % n] + (i === n - 1 ? 360 : 0);
    let hh = h;
    if (hh < c0) hh += 360;
    if (hh >= c0 && hh < c1) {
      const t = (hh - c0) / (c1 - c0);
      out[i] = 1 - t;
      out[(i + 1) % n] = t;
      return out;
    }
  }
  out[0] = 1;
  return out;
}

/** Seeded PRNG (mulberry32), so analysis and LUT builds are deterministic. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
