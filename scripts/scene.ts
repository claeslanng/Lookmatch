/**
 * Procedural test scenes and reference grades.
 *
 * Used by the unit tests (deterministic inputs with known ground-truth grades) and by
 * `npm run samples` to produce the bundled sample images. Swap the generated samples for
 * real photos any time: drop JPEGs in public/samples and update src/samples.ts.
 */

type RGB = [number, number, number];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(seed: number) {
  const rand = mulberry(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = (x: number, y: number) => perm[(perm[x & 255] + y) & 511] / 255;
  const fade = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const tx = fade(x - xi), ty = fade(y - yi);
    const a = val(xi, yi), b = val(xi + 1, yi), c = val(xi, yi + 1), d = val(xi + 1, yi + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
  return (x: number, y: number, oct = 4) => {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
      s += amp * noise(x * f, y * f);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return s / norm;
  };
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const enc = (c: number) => {
  c = Math.min(1, Math.max(0, c));
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
};
const hex = (h: string): RGB => [lin(parseInt(h.slice(1, 3), 16) / 255), lin(parseInt(h.slice(3, 5), 16) / 255), lin(parseInt(h.slice(5, 7), 16) / 255)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: RGB, s: number): RGB => [a[0] * s, a[1] * s, a[2] * s];
const sstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface SceneOptions {
  seed?: number;
  night?: boolean;
  /** Include a person (skin tones) in the scene. */
  person?: boolean;
}

/** Render a landscape with sky, sun, mountains, lake, grass, flowers, a red house and a person. */
export function renderScene(w: number, h: number, opts: SceneOptions = {}): Uint8ClampedArray {
  const { seed = 1, night = false, person = true } = opts;
  const n = makeNoise(seed);
  const rand = mulberry(seed * 7 + 3);
  const out = new Uint8ClampedArray(w * h * 4);
  const aspect = w / h;
  const sunX = 0.6 + rand() * 0.3, sunY = 0.18 + rand() * 0.12;
  const houseX = 0.12 + rand() * 0.2;
  const personX = 0.45 + rand() * 0.1;
  const horizon = 0.48 + rand() * 0.05;
  const flowers: { x: number; y: number; r: number; c: RGB }[] = [];
  const flowerCols = [hex('#f2c230'), hex('#c23b8a'), hex('#f5f0e8'), hex('#e0452c')];
  for (let i = 0; i < 260; i++) {
    const y = horizon + 0.2 + rand() * (1 - horizon - 0.2);
    flowers.push({ x: rand(), y, r: 0.002 + 0.006 * (y - horizon), c: flowerCols[Math.floor(rand() * flowerCols.length)] });
  }
  const skyTop = night ? hex('#060b1e') : hex('#2f6fc0');
  const skyHor = night ? hex('#1a2238') : hex('#cfe0ef');
  const sunCol = night ? hex('#e8ecf5') : hex('#fff2d0');

  for (let py = 0; py < h; py++) {
    const y = py / h;
    for (let px = 0; px < w; px++) {
      const x = px / w;
      // Sky with clouds and sun
      let c = mix(skyTop, skyHor, sstep(0, horizon, y) ** 1.4);
      const cloud = sstep(0.55, 0.8, n(x * 4 * aspect, y * 9, 5)) * (1 - sstep(horizon - 0.15, horizon, y));
      c = mix(c, night ? hex('#1d2335') : hex('#f4f6f8'), cloud * 0.85);
      const ds = Math.hypot((x - sunX) * aspect, y - sunY);
      const sunR = night ? 0.03 : 0.04;
      c = mix(c, scale(sunCol, night ? 1 : 1.4), sstep(sunR, sunR * 0.8, ds));
      c = [c[0] + (night ? 0.01 : 0.35) * Math.exp(-ds * 7), c[1] + (night ? 0.01 : 0.28) * Math.exp(-ds * 7), c[2] + (night ? 0.012 : 0.15) * Math.exp(-ds * 7)];
      // Mountains
      const mh = horizon - 0.06 - 0.14 * n(x * 3 * aspect + 10, 0.5, 5);
      if (y > mh) {
        const hz = sstep(horizon, mh, y);
        c = mix(night ? hex('#0c1222') : hex('#6c7f99'), night ? hex('#141a2c') : hex('#a9b8c9'), 1 - hz * 0.6 + 0.15 * n(x * 20, y * 20));
      }
      // Lake
      const lakeBottom = horizon + 0.08;
      if (y > horizon && y < lakeBottom) {
        const ry = 2 * horizon - y;
        const ripple = 0.08 * (n(x * 60, y * 200, 2) - 0.5);
        const sky = mix(skyTop, skyHor, sstep(0, horizon, ry + ripple) ** 1.4);
        c = scale(mix(sky, night ? hex('#05070d') : hex('#2b4a5c'), 0.45), 0.85);
      }
      // Grass with texture
      if (y >= lakeBottom) {
        const t = (y - lakeBottom) / (1 - lakeBottom);
        const tex = n(x * 40 * aspect, y * 60, 4);
        c = mix(night ? hex('#0b140b') : hex('#6f9a3a'), night ? hex('#050a05') : hex('#2f5420'), t * 0.8 + (tex - 0.5) * 0.7);
        // Path
        const pathX = 0.62 + 0.25 * (1 - t) * Math.sin(t * 3) - 0.1 * t;
        const pw = 0.02 + 0.12 * t;
        if (Math.abs(x - pathX) < pw) c = mix(c, night ? hex('#1a140e') : hex('#a88b62'), sstep(pw, pw * 0.7, Math.abs(x - pathX)) * (0.8 + 0.3 * (tex - 0.5)));
      }
      // Flowers
      for (const f of flowers) {
        const d = Math.hypot((x - f.x) * aspect, y - f.y);
        if (d < f.r) c = mix(c, scale(f.c, night ? 0.06 : 1), sstep(f.r, f.r * 0.5, d));
      }
      // House
      const hy0 = horizon + 0.02, hy1 = horizon + 0.2, hx0 = houseX, hx1 = houseX + 0.16;
      if (x > hx0 && x < hx1 && y > hy0 + 0.06 && y < hy1) {
        c = night ? hex('#1c0806') : hex('#a8322a');
        const win = (x > hx0 + 0.03 && x < hx0 + 0.06 && y > hy0 + 0.09 && y < hy0 + 0.13) || (x > hx1 - 0.06 && x < hx1 - 0.03 && y > hy0 + 0.09 && y < hy0 + 0.13);
        if (win) c = night ? scale(hex('#ffb347'), 1.6) : hex('#d8e4ee');
      }
      const roofY = hy0 + 0.06 - (0.06 * (1 - Math.abs(x - (hx0 + hx1) / 2) / ((hx1 - hx0) / 2 + 0.01)));
      if (x > hx0 - 0.01 && x < hx1 + 0.01 && y > roofY && y <= hy0 + 0.06) c = night ? hex('#0c0c10') : hex('#3b3a40');
      // Person: hair, face, neck, shirt
      if (person) {
        const fx = personX, fy = horizon + 0.12;
        const dFace = Math.hypot((x - fx) * aspect / 0.75, (y - fy) / 1.0);
        const shirt = y > fy + 0.07 && Math.abs(x - fx) < 0.035 + (y - fy - 0.07) * 0.5;
        if (shirt) c = night ? hex('#090d1a') : hex('#2a4c8a');
        if (Math.abs(x - fx) < 0.012 && y > fy + 0.04 && y < fy + 0.08) c = night ? hex('#2a1810') : hex('#c98c6c');
        if (dFace < 0.075) {
          const shade = 0.85 + 0.3 * ((fx - x) * aspect / 0.06);
          c = scale(night ? hex('#3a2418') : hex('#e0a98a'), Math.max(0.6, Math.min(1.15, shade)));
          if (dFace > 0.06 && y < fy) c = night ? hex('#0a0605') : hex('#4a2e1e');
        }
        if (Math.hypot((x - fx) * aspect / 0.75, (y - fy + 0.025)) < 0.07 && y < fy - 0.035) c = night ? hex('#0a0605') : hex('#4a2e1e');
      }
      if (night) {
        // A couple of street lamps with glow
        for (const lx of [0.3, 0.85]) {
          const d = Math.hypot((x - lx) * aspect, y - (horizon + 0.03));
          c = [c[0] + 0.9 * Math.exp(-d * 45), c[1] + 0.55 * Math.exp(-d * 45), c[2] + 0.2 * Math.exp(-d * 45)];
        }
      }
      // Sensor noise (small)
      const nz = (rand() - 0.5) * 0.008;
      const o = (py * w + px) * 4;
      out[o] = Math.round(enc(c[0] + nz) * 255);
      out[o + 1] = Math.round(enc(c[1] + nz) * 255);
      out[o + 2] = Math.round(enc(c[2] + nz) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

// ---------- Reference grades (operate on gamma-encoded RGBA8) ----------

export type GradeName =
  | 'warm-film' | 'cool-cinematic' | 'faded-pastel' | 'bw-contrast'
  | 'ember' | 'evergreen' | 'teal-night' | 'bright-airy';

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const sCurve = (x: number, k: number) => {
  // Contrast around 0.5 with a smooth logistic shape, normalised to 0..1.
  const f = (v: number) => 1 / (1 + Math.exp(-k * (v - 0.5)));
  return (f(x) - f(0)) / (f(1) - f(0));
};

export function applyGrade(data: Uint8ClampedArray, w: number, h: number, grade: GradeName, seed = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const rand = mulberry(seed + 100);
  const grainField = (amount: number, size: number) => {
    // Gaussian-ish noise blurred to `size` px.
    const gw = Math.ceil(w / size) + 2, gh = Math.ceil(h / size) + 2;
    const g = new Float32Array(gw * gh).map(() => (rand() + rand() + rand() - 1.5) * amount * 1.6);
    return (x: number, y: number) => {
      const fx = x / size, fy = y / size;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const v = (i: number, j: number) => g[j * gw + i];
      return (v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx) * (1 - ty) + (v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx) * ty;
    };
  };
  const grain = grade === 'warm-film' ? grainField(0.045, 1.6) : grade === 'bw-contrast' ? grainField(0.04, 1.2) : grade === 'ember' ? grainField(0.025, 1.4) : null;
  const VIG: Record<GradeName, number> = {
    'warm-film': 0.35, 'cool-cinematic': 0.45, 'faded-pastel': 0.1, 'bw-contrast': 0.3,
    ember: 0.5, evergreen: 0.4, 'teal-night': 0.55, 'bright-airy': 0.05,
  };
  const vig = VIG[grade];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const l = luma(r, g, b);
      switch (grade) {
        case 'warm-film': {
          const sat = 0.85;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          r = r * 1.06 + 0.02; g = g * 1.0 + 0.005; b = b * 0.86;
          // lifted blacks, rolled-off whites
          r = 0.08 + r * 0.86; g = 0.07 + g * 0.85; b = 0.06 + b * 0.82;
          // greenish shadows
          g += 0.02 * (1 - l) ** 2;
          break;
        }
        case 'cool-cinematic': {
          r = sCurve(r, 6); g = sCurve(g, 6); b = sCurve(b, 6);
          const ls = luma(r, g, b);
          const sh = (1 - ls) ** 2, hi = ls ** 2;
          r += -0.07 * sh + 0.08 * hi; g += 0.02 * sh + 0.025 * hi; b += 0.07 * sh - 0.08 * hi;
          // muted greens
          if (g > r && g > b) { const m = (r + b) / 2; g = m + (g - m) * 0.55; }
          break;
        }
        case 'faded-pastel': {
          const sat = 0.55;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          r = 0.24 + r * 0.68; g = 0.24 + g * 0.66; b = 0.25 + b * 0.66;
          const ls = luma(r, g, b);
          g += 0.03 * (1 - ls); r += 0.035 * ls; b += 0.02 * ls;
          break;
        }
        case 'bw-contrast': {
          const v = sCurve(Math.min(1, l * 1.05), 8);
          r = g = b = v;
          break;
        }
        case 'ember': {
          // Dark and warm: everything pulled toward amber and brown, crushed shadows, glowing highlights.
          const sat = 0.6;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          r = sCurve(r * 0.85, 5.5); g = sCurve(g * 0.8, 5.5); b = sCurve(b * 0.72, 5.5);
          const ls = luma(r, g, b);
          const hi = ls ** 1.2, sh = (1 - ls) ** 2;
          r += 0.16 * hi + 0.03 * sh; g += 0.05 * hi; b += -0.12 * hi - 0.02 * sh;
          // greens turn olive
          if (g > r) g = r + (g - r) * 0.35;
          break;
        }
        case 'evergreen': {
          // Lush nature: deep saturated greens, a touch of warmth in the highlights, soft contrast.
          const sat = 1.15;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          if (g > r && g > b) { g = g * 1.04; r = r * 0.9; b = b * 0.95; }
          r = sCurve(r * 0.9, 4.5); g = sCurve(g * 0.92, 4.5); b = sCurve(b * 0.88, 4.5);
          const ls = luma(r, g, b);
          r += 0.04 * ls ** 2; g += 0.025 * (1 - ls) ** 2; b -= 0.02 * ls;
          break;
        }
        case 'teal-night': {
          // Moody: dark teal shadows and midtones, desaturated, warm skin left warm.
          r = sCurve(r * 0.7, 5.5); g = sCurve(g * 0.76, 5.5); b = sCurve(b * 0.8, 5.5);
          const ls = luma(r, g, b);
          const sh = (1 - ls) ** 1.5;
          r += -0.06 * sh; g += 0.03 * sh; b += 0.05 * sh;
          const s2 = r > g && r > b ? 0.9 : 0.55; // keep warm tones, mute everything else
          const l2 = luma(r, g, b);
          r = l2 + (r - l2) * s2; g = l2 + (g - l2) * s2; b = l2 + (b - l2) * s2;
          break;
        }
        case 'bright-airy': {
          // Bright and soft: lifted exposure, gentle contrast, clean warm whites.
          const sat = 0.8;
          r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
          r = 0.12 + Math.pow(r, 0.72) * 0.88; g = 0.12 + Math.pow(g, 0.72) * 0.87; b = 0.12 + Math.pow(b, 0.72) * 0.84;
          break;
        }
      }
      // vignette
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.5) * 2;
      const vf = 1 - vig * Math.min(1, (dx * dx + dy * dy) / 2) ** 1.2 * 1.3;
      r *= vf; g *= vf; b *= vf;
      if (grain) {
        const gv = grain(x, y);
        r += gv; g += gv; b += gv;
      }
      out[i] = Math.round(Math.min(1, Math.max(0, r)) * 255);
      out[i + 1] = Math.round(Math.min(1, Math.max(0, g)) * 255);
      out[i + 2] = Math.round(Math.min(1, Math.max(0, b)) * 255);
      out[i + 3] = 255;
    }
  }
  if (grade === 'faded-pastel' || grade === 'bright-airy') return softBlur(out, w, h);
  return out;
}

function softBlur(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const r = Math.max(1, Math.round(w / 500));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let s = 0, k = 0;
        for (let j = -r; j <= r; j++)
          for (let i = -r; i <= r; i++) {
            const xx = Math.min(w - 1, Math.max(0, x + i)), yy = Math.min(h - 1, Math.max(0, y + j));
            s += src[(yy * w + xx) * 4 + c]; k++;
          }
        out[o + c] = Math.round(0.4 * src[o + c] + 0.6 * (s / k));
      }
      out[o + 3] = 255;
    }
  return out;
}

export const SAMPLE_SEEDS: Record<GradeName, number> = {
  'warm-film': 11,
  'cool-cinematic': 23,
  'faded-pastel': 37,
  'bw-contrast': 41,
  ember: 53,
  evergreen: 67,
  'teal-night': 71,
  'bright-airy': 83,
};

export function makeReference(grade: GradeName, w: number, h: number): Uint8ClampedArray {
  return applyGrade(renderScene(w, h, { seed: SAMPLE_SEEDS[grade] }), w, h, grade, SAMPLE_SEEDS[grade]);
}
